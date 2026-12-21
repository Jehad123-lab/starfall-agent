// OAuth refresh-token lifecycle. Upsy access tokens last 15 minutes and
// refresh tokens 30 days (rotating, single-use). Discarding the refresh
// token meant Starfall connected once, then said "Not connected" forever.
// Pure core with injected vault/fetch so mock tests prove rotation,
// invalid_grant cleanup, offline retention, and single-flight.

export interface OAuthMeta {
  clientId: string;
  tokenEndpoint: string;
  resource: string;
  expiresAt: number | null;
}

export interface OAuthVaultDeps {
  load: (name: string) => Promise<string | null>;
  save: (name: string, value: string) => Promise<void>;
  remove: (name: string) => Promise<void>;
  fetchFn?: typeof fetch;
  now?: () => number;
}

export const oauthRefreshKey = (serverId: string) => `oauth-refresh:${serverId}`;
export const oauthMetaKey = (serverId: string) => `oauth-meta:${serverId}`;

export function oauthExpiryMs(
  expiresInSec: number | undefined,
  nowMs: number,
): number | null {
  return typeof expiresInSec === "number" && expiresInSec > 0
    ? nowMs + expiresInSec * 1000
    : null;
}

/** Refresh a minute before expiry so a call never dies mid-flight. */
export function shouldRefreshOAuth(expiresAt: number | null, nowMs: number): boolean {
  return expiresAt !== null && nowMs >= expiresAt - 60_000;
}

export async function saveOAuthRefresh(
  serverId: string,
  refreshToken: string | undefined,
  meta: OAuthMeta,
  deps: Pick<OAuthVaultDeps, "save">,
): Promise<void> {
  if (refreshToken) await deps.save(oauthRefreshKey(serverId), refreshToken);
  await deps.save(oauthMetaKey(serverId), JSON.stringify(meta));
}

export async function loadOAuthMeta(
  serverId: string,
  deps: Pick<OAuthVaultDeps, "load">,
): Promise<OAuthMeta | null> {
  try {
    const raw = await deps.load(oauthMetaKey(serverId));
    if (!raw) return null;
    const meta = JSON.parse(raw) as OAuthMeta;
    return meta.clientId && meta.tokenEndpoint ? meta : null;
  } catch {
    return null;
  }
}

export async function clearOAuthRefresh(
  serverId: string,
  deps: Pick<OAuthVaultDeps, "remove">,
): Promise<void> {
  await deps.remove(oauthRefreshKey(serverId));
  await deps.remove(oauthMetaKey(serverId));
}

const refreshInFlight = new Map<string, Promise<string | null>>();

/**
 * Exchange the stored refresh token for a fresh access token, saving the
 * rotated refresh token. Returns null (plain sign-in-again state) when no
 * refresh token exists, it was revoked/expired, or the network failed —
 * a network failure keeps the refresh token for the next try.
 * Concurrent callers share one attempt: rotating tokens must not race.
 */
export function refreshOAuthToken(
  serverId: string,
  deps: OAuthVaultDeps,
): Promise<string | null> {
  const existing = refreshInFlight.get(serverId);
  if (existing) return existing;
  const promise = refreshOnce(serverId, deps).finally(() => {
    if (refreshInFlight.get(serverId) === promise) refreshInFlight.delete(serverId);
  });
  refreshInFlight.set(serverId, promise);
  return promise;
}

async function refreshOnce(
  serverId: string,
  deps: OAuthVaultDeps,
): Promise<string | null> {
  const [refreshToken, meta] = await Promise.all([
    deps.load(oauthRefreshKey(serverId)),
    loadOAuthMeta(serverId, deps),
  ]);
  if (!refreshToken || !meta) return null;
  const fetchFn = deps.fetchFn ?? fetch;
  const now = deps.now ?? Date.now;
  let res: Response;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      res = await fetchFn(meta.tokenEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
          client_id: meta.clientId,
          resource: meta.resource,
        }),
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null; // offline/timeout: keep the refresh token, retry later
  }
  if (!res.ok) {
    // invalid_grant = refresh expired/revoked/reused: it will never work
    // again, so clear it and let the UI ask for one fresh sign-in.
    let error = "";
    try { error = String(((await res.json()) as { error?: unknown }).error ?? ""); }
    catch { /* non-JSON error body */ }
    if (error === "invalid_grant" || res.status === 400 || res.status === 401) {
      await clearOAuthRefresh(serverId, deps).catch(() => undefined);
    }
    return null;
  }
  const data = (await res.json().catch(() => null)) as {
    access_token?: string; refresh_token?: string; expires_in?: number;
  } | null;
  if (!data?.access_token) return null;
  await saveOAuthRefresh(serverId, data.refresh_token, {
    ...meta,
    expiresAt: oauthExpiryMs(data.expires_in, now()),
  }, deps);
  return data.access_token;
}
