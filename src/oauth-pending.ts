// Pending OAuth sign-in state (PKCE verifier + state) that must survive the
// redirect to the authorization server and back.
//
// Why not sessionStorage alone: on a phone the return often lands in a
// different tab/context than the one that started sign-in — installed PWA
// hands off to the browser, an in-app browser (WhatsApp etc.) hands off to
// Chrome, Android may kill the original tab under memory pressure. Per-tab
// sessionStorage is empty in all of those, so the verifier was "not found"
// and sign-in could never finish on his browser, while desktop (same tab)
// worked. localStorage is shared across tabs of the same origin, so the
// pending record lives there (mirrored to sessionStorage), with a short TTL
// and the usual state check before the code is exchanged. The verifier is
// useless without the matching single-use code + state, and it is cleared
// the moment sign-in succeeds or definitively fails.

export interface PendingOAuth {
  serverId: string;
  verifier: string;
  state: string;
  tokenEndpoint: string;
  clientId: string;
  issuer: string;
  resource: string;
  redirectUri: string;
  createdAt: number;
}

export interface KeyValueStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export interface PendingStorages {
  local: KeyValueStorage;
  session: KeyValueStorage;
}

export const PENDING_OAUTH_KEY = "starfall-oauth";
/** Authorization codes are short-lived; a pending record older than this is dead. */
export const PENDING_OAUTH_TTL_MS = 15 * 60_000;

const safe = (run: () => void) => { try { run(); } catch { /* blocked storage */ } };

export function browserStorages(): PendingStorages {
  return { local: window.localStorage, session: window.sessionStorage };
}

export function savePendingOAuth(pending: PendingOAuth, storages: PendingStorages): void {
  const raw = JSON.stringify(pending);
  safe(() => storages.local.setItem(PENDING_OAUTH_KEY, raw));
  safe(() => storages.session.setItem(PENDING_OAUTH_KEY, raw));
}

export function clearPendingOAuth(storages: PendingStorages): void {
  safe(() => storages.local.removeItem(PENDING_OAUTH_KEY));
  safe(() => storages.session.removeItem(PENDING_OAUTH_KEY));
}

export function loadPendingOAuth(
  storages: PendingStorages,
  nowMs: number,
): PendingOAuth | null {
  for (const storage of [storages.local, storages.session]) {
    let raw: string | null = null;
    try { raw = storage.getItem(PENDING_OAUTH_KEY); } catch { raw = null; }
    if (!raw) continue;
    try {
      const pending = JSON.parse(raw) as PendingOAuth;
      if (!pending.verifier || !pending.state || !pending.serverId) {
        clearPendingOAuth(storages);
        return null;
      }
      // Records saved before createdAt existed get one TTL from first read.
      const createdAt = typeof pending.createdAt === "number" ? pending.createdAt : nowMs;
      if (nowMs - createdAt > PENDING_OAUTH_TTL_MS) {
        clearPendingOAuth(storages);
        return null;
      }
      return { ...pending, createdAt };
    } catch {
      clearPendingOAuth(storages);
      return null;
    }
  }
  return null;
}

/** True when this URL is an OAuth redirect back into Starfall. */
export function isOAuthReturnUrl(search: string): boolean {
  const params = new URLSearchParams(search);
  return Boolean((params.get("code") && params.get("state")) || params.get("error"));
}

/**
 * A service-worker update must never reload the page mid sign-in: the
 * authorization code is single-use and the exchange may be in flight.
 * Navigation is network-first, so the next open gets the new bundle anyway.
 */
export function shouldDeferSwReload(search: string, hasPendingOAuth: boolean): boolean {
  return isOAuthReturnUrl(search) || hasPendingOAuth;
}
