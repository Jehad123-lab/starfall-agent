// Upsy for cloud — Starfall's own Upsy grant so the agent runs on
// Vercel even when the person's machine is off (Shifat 2026-12-21).
//
// Why a separate grant: the device Upsy OAuth access token lasts
// 15 minutes and its refresh token is single-use rotating; sharing it
// with the cloud would break the device sign-in. Here the cloud gets
// its own OAuth client + refresh token (30 days, rotating), stored
// AES-GCM encrypted in the account's automation profile, refreshed by
// the cron executor (api/cron/run.ts) before each run. Tokens are
// never returned by any API.
//
// GET  ?action=status      -> { connected }        (GitHub session)
// GET  ?action=start       -> 302 to Upsy authorize (GitHub session)
// GET  ?code&state         -> callback, stores grant, 302 back to app
// POST ?action=disconnect  -> clears grant + cloud server entry
import {
  readProfile, writeProfile, encryptSecret, decryptSecret, json,
  rateLimited, clientIp, type CloudProfile,
} from "./_cloud.js";
import { readSession, sha256Hex } from "./_auth.js";
import { ensureAccount } from "./_account.js";

const UPSY_CONNECT_URL = "https://upsy.ai/connect";
const AUTHORIZE = "https://upsy.ai/oauth/authorize";
const TOKEN = "https://upsy.ai/api/oauth/token";
const REGISTER = "https://upsy.ai/api/oauth/register";
export const UPSY_CLOUD_SERVER_ID = "upsy-cloud";

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

async function identity(req: Request) {
  const user = await readSession(req);
  if (!user) return null;
  return {
    vault: (await sha256Hex(`starfall-vault:github:${user.sub}`)).slice(0, 40),
    authHash: await sha256Hex(await sha256Hex(`starfall-auth:github:${user.sub}`)),
    sub: user.sub,
  };
}

async function profileFor(req: Request): Promise<{ vault: string; profile: CloudProfile } | null> {
  const id = await identity(req);
  if (!id) return null;
  let profile = await readProfile(id.vault);
  if (!profile) {
    await ensureAccount(id.sub);
    profile = await readProfile(id.vault);
  }
  if (!profile || profile.authHash !== id.authHash) return null;
  return { vault: id.vault, profile };
}

function inferScope(toolName: string): string {
  const n = toolName.toLowerCase();
  if (/delete|remove|uninstall|wipe|erase|drop|kill/.test(n)) return "delete";
  if (/send|post|publish|submit|pay|buy|transfer|share/.test(n)) return "send";
  if (/type|write|input|fill|paste|set_|edit|create|save/.test(n)) return "type";
  if (/click|tap|press|scroll|swipe|open|launch|navigate|back|home/.test(n)) return "click";
  return "read";
}

/** Fetch Upsy tool list server-side so the cron executor has candidates. */
async function fetchTools(accessToken: string) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${accessToken}`,
  };
  const rpc = async (payload: unknown, session?: string) => {
    const res = await fetch(UPSY_CONNECT_URL, {
      method: "POST",
      headers: { ...headers, ...(session ? { "Mcp-Session-Id": session } : {}) },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    const line = text.split("\n").find((l) => l.startsWith("data:"));
    return {
      parsed: JSON.parse(line ? line.slice(5) : text || "{}") as {
        result?: { tools?: { name: string; description?: string }[] };
      },
      session: res.headers.get("mcp-session-id") ?? session,
    };
  };
  const init = await rpc({
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "starfall-cloud", version: "1.0" } },
  });
  await rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, init.session).catch(() => undefined);
  const { parsed } = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, init.session);
  return (parsed.result?.tools ?? []).slice(0, 200).map((t) => ({
    name: t.name,
    description: String(t.description ?? "").slice(0, 300),
    scope: inferScope(t.name),
    allowed: true,
  }));
}

async function storeGrant(
  vault: string, profile: CloudProfile,
  grant: { clientId: string; access: string; refresh?: string; expiresIn?: number },
): Promise<void> {
  profile.upsyCloud = {
    clientId: grant.clientId,
    accessEnc: await encryptSecret(grant.access),
    refreshEnc: grant.refresh
      ? await encryptSecret(grant.refresh)
      : profile.upsyCloud?.refreshEnc,
    expiresAt: Date.now() + (grant.expiresIn ?? 900) * 1000,
  };
  const tools = await fetchTools(grant.access).catch(() => []);
  const server = {
    id: UPSY_CLOUD_SERVER_ID, name: "Upsy (cloud)", url: UPSY_CONNECT_URL,
    tokenEnc: profile.upsyCloud.accessEnc,
    scopes: ["read", "click", "type", "send", "delete"], paused: false,
    tools: tools.length ? tools
      : profile.servers.find((s) => s.id === UPSY_CLOUD_SERVER_ID)?.tools ?? [],
  };
  profile.servers = [...profile.servers.filter((s) => s.id !== UPSY_CLOUD_SERVER_ID), server];
  await writeProfile(vault, profile);
}

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (!process.env.BLOB_READ_WRITE_TOKEN || !process.env.AUTH_SECRET) {
    return json({ error: "cloud not configured" }, 503);
  }
  if (rateLimited(`upsy-cloud:${clientIp(req)}`, 60)) return json({ error: "slow down" }, 429);
  const back = (result: string) => new Response(null, {
    status: 302,
    headers: { Location: `/#/settings/connectors?upsy-cloud=${result}` },
  });

  // OAuth callback (session cookie rides along on the top-level redirect).
  const code = url.searchParams.get("code");
  if (code) {
    const ctx = await profileFor(req);
    if (!ctx?.profile.upsyCloud?.pendingEnc) return back("failed");
    try {
      const pending = JSON.parse(await decryptSecret(ctx.profile.upsyCloud.pendingEnc)) as
        { verifier: string; state: string; exp: number };
      if (pending.state !== url.searchParams.get("state") || pending.exp < Date.now()) {
        return back("failed");
      }
      const redirectUri = `${url.origin}/api/upsy-cloud`;
      const res = await fetch(TOKEN, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "authorization_code", code,
          redirect_uri: redirectUri,
          client_id: ctx.profile.upsyCloud.clientId,
          code_verifier: pending.verifier,
          resource: UPSY_CONNECT_URL,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const data = await res.json().catch(() => null) as
        { access_token?: string; refresh_token?: string; expires_in?: number } | null;
      if (!res.ok || !data?.access_token) return back("failed");
      await storeGrant(ctx.vault, ctx.profile, {
        clientId: ctx.profile.upsyCloud.clientId,
        access: data.access_token, refresh: data.refresh_token,
        expiresIn: data.expires_in,
      });
      return back("connected");
    } catch { return back("failed"); }
  }

  const action = url.searchParams.get("action");
  const ctx = await profileFor(req);
  if (!ctx) return json({ error: "sign in with GitHub first" }, 401);

  if (action === "status") {
    return json({ connected: Boolean(ctx.profile.upsyCloud?.refreshEnc) });
  }
  if (req.method === "POST" && action === "disconnect") {
    ctx.profile.upsyCloud = undefined;
    ctx.profile.servers = ctx.profile.servers.filter((s) => s.id !== UPSY_CLOUD_SERVER_ID);
    await writeProfile(ctx.vault, ctx.profile);
    return json({ ok: true, connected: false });
  }
  if (action === "start") {
    const redirectUri = `${url.origin}/api/upsy-cloud`;
    let clientId = ctx.profile.upsyCloud?.clientId ?? "";
    if (!clientId) {
      const reg = await fetch(REGISTER, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_name: "Starfall Agent (cloud)",
          redirect_uris: [redirectUri],
          grant_types: ["authorization_code", "refresh_token"],
          response_types: ["code"],
          token_endpoint_auth_method: "none",
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const data = await reg.json().catch(() => null) as { client_id?: string } | null;
      if (!reg.ok || !data?.client_id) return back("failed");
      clientId = data.client_id;
    }
    const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = b64url(new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
    const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
    ctx.profile.upsyCloud = {
      ...ctx.profile.upsyCloud, clientId,
      pendingEnc: await encryptSecret(JSON.stringify(
        { verifier, state, exp: Date.now() + 10 * 60_000 })),
    };
    await writeProfile(ctx.vault, ctx.profile);
    const authorize = new URL(AUTHORIZE);
    authorize.search = new URLSearchParams({
      response_type: "code", client_id: clientId, redirect_uri: redirectUri,
      code_challenge: challenge, code_challenge_method: "S256",
      state, resource: UPSY_CONNECT_URL,
    }).toString();
    return new Response(null, { status: 302, headers: { Location: authorize.toString() } });
  }
  return json({ error: "unknown action" }, 400);
}
export const GET = handler;
export const POST = handler;
