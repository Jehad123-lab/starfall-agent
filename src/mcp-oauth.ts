// OAuth 2.1 for remote MCP servers (including Upsy: https://upsy.ai/connect):
// RFC 9728 protected-resource metadata + RFC 8414 auth-server metadata +
// RFC 7591 dynamic client registration + PKCE (S256) + RFC 8707 resource +
// RFC 9207 issuer verification.
// Tokens and client IDs are stored encrypted on-device via src/byok.ts.
import { saveSecret, loadSecret, removeSecret } from "./byok";
import {
  clearOAuthRefresh, loadOAuthMeta, oauthExpiryMs,
  refreshOAuthToken as refreshWithVault, saveOAuthRefresh,
} from "./oauth-refresh";

export { shouldRefreshOAuth } from "./oauth-refresh";

const vaultDeps = { load: loadSecret, save: saveSecret, remove: removeSecret };

/** Fresh access token from the stored refresh token, or null = sign in again. */
export const refreshOAuthToken = (serverId: string) =>
  refreshWithVault(serverId, vaultDeps);

/** Forget refresh state on disconnect (client registration is kept). */
export const clearOAuthTokens = (serverId: string) =>
  clearOAuthRefresh(serverId, vaultDeps);

/** When the current access token expires, if known. */
export const oauthExpiresAt = async (serverId: string) =>
  (await loadOAuthMeta(serverId, vaultDeps))?.expiresAt ?? null;

export const UPSY_CONNECT_URL = "https://upsy.ai/connect";
export const UPSY_ISSUER = "https://upsy.ai";
export const UPSY_AUTHORIZATION_ENDPOINT = "https://upsy.ai/oauth/authorize";
export const UPSY_TOKEN_ENDPOINT = "https://upsy.ai/api/oauth/token";
export const UPSY_REGISTRATION_ENDPOINT = "https://upsy.ai/api/oauth/register";

export interface OAuthDiscovery {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint?: string;
  issuer: string;
  resource: string;
  scopesSupported?: string[];
}

async function fetchJson(url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * MCP OAuth discovery per https://upsy.ai/guides/mcp-oauth:
 * 1) Try /.well-known/oauth-protected-resource/<path>, then root.
 * 2) Try /.well-known/oauth-authorization-server, then /.well-known/openid-configuration.
 * 3) Verify issuer matches and PKCE S256 is supported.
 */
export async function discoverOAuth(serverUrl: string): Promise<OAuthDiscovery | null> {
  const parsed = new URL(serverUrl);
  const origin = parsed.origin;
  const path = parsed.pathname.replace(/^\/+/, "");

  const resourceMeta =
    (path ? await fetchJson(`${origin}/.well-known/oauth-protected-resource/${path}`) : null) ??
    (await fetchJson(`${origin}/.well-known/oauth-protected-resource`));

  const canonicalResource =
    typeof resourceMeta?.resource === "string" ? resourceMeta.resource : serverUrl;
  const authServers = (resourceMeta?.authorization_servers as string[] | undefined) ?? [origin];

  for (const rawIssuer of authServers) {
    const issuer = rawIssuer.replace(/\/$/, "");
    const meta =
      (await fetchJson(`${issuer}/.well-known/oauth-authorization-server`)) ??
      (await fetchJson(`${issuer}/.well-known/openid-configuration`));

    if (meta?.authorization_endpoint && meta?.token_endpoint) {
      const methods = meta.code_challenge_methods_supported as string[] | undefined;
      if (methods && !methods.includes("S256")) {
        throw new Error("Authorization server does not advertise PKCE S256 support.");
      }
      if (typeof meta.issuer === "string" && meta.issuer.replace(/\/$/, "") !== issuer) {
        throw new Error("Authorization server metadata issuer mismatch.");
      }
      return {
        authorizationEndpoint: String(meta.authorization_endpoint),
        tokenEndpoint: String(meta.token_endpoint),
        registrationEndpoint: meta.registration_endpoint
          ? String(meta.registration_endpoint)
          : undefined,
        issuer,
        resource: canonicalResource,
        scopesSupported: Array.isArray(resourceMeta?.scopes_supported)
          ? (resourceMeta.scopes_supported as string[])
          : undefined,
      };
    }
  }

  // Fallback to documented public Upsy OAuth 2.1 endpoints if CORS blocks metadata discovery
  if (serverUrl.replace(/\/$/, "") === UPSY_CONNECT_URL) {
    return {
      authorizationEndpoint: UPSY_AUTHORIZATION_ENDPOINT,
      tokenEndpoint: UPSY_TOKEN_ENDPOINT,
      registrationEndpoint: UPSY_REGISTRATION_ENDPOINT,
      issuer: UPSY_ISSUER,
      resource: UPSY_CONNECT_URL,
    };
  }

  return null;
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

/** Start OAuth 2.1 + PKCE (S256) with RFC 7591 dynamic client registration. */
export async function startOAuth(serverId: string, serverUrl: string): Promise<void> {
  const discovery = await discoverOAuth(serverUrl);
  if (!discovery) {
    throw new Error(
      "This connector does not support browser sign-in. Use an API key in More options instead.",
    );
  }

  const redirectUri = `${window.location.origin}${window.location.pathname}`;
  let clientId = await loadSecret(`oauth-client:${serverId}`);

  if (!clientId) {
    if (!discovery.registrationEndpoint) {
      throw new Error(
        "This connector does not expose dynamic client registration. Use an API key instead.",
      );
    }
    const res = await fetch(discovery.registrationEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Starfall PWA",
        client_uri: window.location.origin,
        redirect_uris: [redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
    });
    if (res.status === 429) {
      throw new Error(
        "Dynamic registration rate limit reached (30/hour per IP on Upsy). Please wait and try again.",
      );
    }
    if (!res.ok) {
      throw new Error(`Sign-in could not start (HTTP ${res.status}). Use an API key instead.`);
    }
    const data = (await res.json()) as { client_id?: string };
    if (!data.client_id) {
      throw new Error("Sign-in did not return a client_id. Use an API key instead.");
    }
    clientId = data.client_id;
    await saveSecret(`oauth-client:${serverId}`, clientId);
  }

  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));

  sessionStorage.setItem(
    "starfall-oauth",
    JSON.stringify({
      serverId,
      verifier,
      state,
      tokenEndpoint: discovery.tokenEndpoint,
      clientId,
      issuer: discovery.issuer,
      resource: discovery.resource,
      redirectUri,
    }),
  );

  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    resource: discovery.resource,
  });

  window.location.href = `${discovery.authorizationEndpoint}?${params}`;
}

export interface CompletedOAuthResult {
  serverId: string;
  token: string;
  refreshToken?: string;
}

/** On app load: verify state + RFC 9207 iss, then exchange authorization code with PKCE + resource. */
export async function completeOAuthIfReturning(): Promise<CompletedOAuthResult | null> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const state = params.get("state");
  const iss = params.get("iss");
  const oauthError = params.get("error");
  const oauthErrorDesc = params.get("error_description");
  const savedRaw = sessionStorage.getItem("starfall-oauth");

  if (!code && !oauthError) return null;
  sessionStorage.removeItem("starfall-oauth");
  history.replaceState(null, "", window.location.pathname + window.location.hash);

  if (oauthError) {
    throw new Error(oauthErrorDesc || `Sign-in failed (${oauthError}).`);
  }
  if (!savedRaw) {
    throw new Error(
      "PKCE verifier was not found for this browser tab. Start Sign in with Upsy again.",
    );
  }

  const saved = JSON.parse(savedRaw) as {
    serverId: string;
    verifier: string;
    state: string;
    tokenEndpoint: string;
    clientId: string;
    issuer: string;
    resource: string;
    redirectUri: string;
  };

  if (state !== saved.state) {
    throw new Error("Sign-in state mismatch. Cancelled for safety.");
  }
  if (iss && iss.replace(/\/$/, "") !== saved.issuer.replace(/\/$/, "")) {
    throw new Error("Sign-in issuer mismatch (RFC 9207). Cancelled for safety.");
  }

  const res = await fetch(saved.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: code ?? "",
      redirect_uri: saved.redirectUri,
      client_id: saved.clientId,
      code_verifier: saved.verifier,
      resource: saved.resource,
    }),
  });

  if (!res.ok) {
    throw new Error(`Sign-in could not finish (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as {
    access_token?: string; refresh_token?: string; expires_in?: number;
  };
  if (!data.access_token) {
    throw new Error("Sign-in did not return an access token. Try again.");
  }
  // Access tokens are short-lived (Upsy: 15 minutes). Keeping the rotating
  // refresh token is what lets Starfall reconnect by itself for 30 days.
  await saveOAuthRefresh(saved.serverId, data.refresh_token, {
    clientId: saved.clientId,
    tokenEndpoint: saved.tokenEndpoint,
    resource: saved.resource,
    expiresAt: oauthExpiryMs(data.expires_in, Date.now()),
  }, vaultDeps);

  return {
    serverId: saved.serverId,
    token: data.access_token,
    refreshToken: data.refresh_token,
  };
}
