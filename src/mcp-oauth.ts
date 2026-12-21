// OAuth for remote MCP servers: discovery + PKCE authorization code flow.
// Tokens are stored encrypted on-device (byok vault), never logged.
import { saveSecret, loadSecret } from "./byok";

export interface OAuthDiscovery {
  authorizationEndpoint: string;
  tokenEndpoint: string;
  registrationEndpoint?: string;
  issuer: string;
}

async function fetchJson(url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch { return null; }
}

/** MCP OAuth discovery: protected-resource metadata, then auth-server metadata. */
export async function discoverOAuth(serverUrl: string): Promise<OAuthDiscovery | null> {
  const origin = new URL(serverUrl).origin;
  const resource = await fetchJson(`${origin}/.well-known/oauth-protected-resource`);
  const authServers = (resource?.authorization_servers as string[] | undefined) ?? [origin];
  for (const issuer of authServers) {
    const meta = await fetchJson(`${issuer.replace(/\/$/, "")}/.well-known/oauth-authorization-server`)
      ?? await fetchJson(`${issuer.replace(/\/$/, "")}/.well-known/openid-configuration`);
    if (meta?.authorization_endpoint && meta?.token_endpoint) {
      return {
        authorizationEndpoint: String(meta.authorization_endpoint),
        tokenEndpoint: String(meta.token_endpoint),
        registrationEndpoint: meta.registration_endpoint ? String(meta.registration_endpoint) : undefined,
        issuer,
      };
    }
  }
  return null;
}

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Start PKCE sign-in. Tries dynamic client registration; honest error if unsupported. */
export async function startOAuth(serverId: string, serverUrl: string): Promise<void> {
  const discovery = await discoverOAuth(serverUrl);
  if (!discovery) {
    throw new Error("This connector does not support browser sign-in. Use an access code in More options instead.");
  }
  let clientId = await loadSecret(`oauth-client:${serverId}`);
  if (!clientId) {
    if (!discovery.registrationEndpoint) {
      throw new Error("This connector needs an access code from its app settings instead of browser sign-in.");
    }
    const res = await fetch(discovery.registrationEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_name: "Starfall PWA",
        redirect_uris: [window.location.origin + window.location.pathname],
        grant_types: ["authorization_code"],
        response_types: ["code"],
        token_endpoint_auth_method: "none",
      }),
    });
    if (!res.ok) throw new Error(`Sign-in could not start (HTTP ${res.status}). Use an access code instead.`);
    const data = (await res.json()) as { client_id?: string };
    if (!data.client_id) throw new Error("Sign-in did not return an app ID. Use an access code instead.");
    clientId = data.client_id;
    await saveSecret(`oauth-client:${serverId}`, clientId);
  }
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
  ));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.setItem("starfall-oauth", JSON.stringify({
    serverId, verifier, state, tokenEndpoint: discovery.tokenEndpoint, clientId,
  }));
  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: window.location.origin + window.location.pathname,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    resource: serverUrl,
  });
  window.location.href = `${discovery.authorizationEndpoint}?${params}`;
}

/** On app load: if returning from OAuth, exchange code and return token. */
export async function completeOAuthIfReturning(): Promise<{ serverId: string; token: string } | null> {
  const params = new URLSearchParams(window.location.search);
  const code = params.get("code");
  const state = params.get("state");
  const savedRaw = sessionStorage.getItem("starfall-oauth");
  if (!code || !savedRaw) return null;
  sessionStorage.removeItem("starfall-oauth");
  const saved = JSON.parse(savedRaw) as {
    serverId: string; verifier: string; state: string; tokenEndpoint: string; clientId: string;
  };
  history.replaceState(null, "", window.location.pathname);
  if (state !== saved.state) throw new Error("Sign-in check did not match, so it was cancelled for safety.");
  const res = await fetch(saved.tokenEndpoint, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: window.location.origin + window.location.pathname,
      client_id: saved.clientId,
      code_verifier: saved.verifier,
    }),
  });
  if (!res.ok) throw new Error(`Sign-in could not finish (HTTP ${res.status}).`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("Sign-in did not finish. Try again.");
  return { serverId: saved.serverId, token: data.access_token };
}
