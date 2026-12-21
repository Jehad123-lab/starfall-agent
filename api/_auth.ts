// GitHub OAuth session helpers — httpOnly signed cookie, no token storage.
// The GitHub access token is used once in the callback to read the user,
// then discarded. Session payload: GitHub id/login/name/avatar + expiry,
// HMAC-signed with AUTH_SECRET (or the OAuth client secret as fallback).
export interface SessionUser { sub: string; login: string; name: string; avatar: string; exp: number }

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const unb64url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** Server secret: explicit AUTH_SECRET, else derived from the
 * project's own Blob token / GitHub client secret so a one-click
 * deploy needs no invented secret. All live only in that project's
 * env; rotating them rotates sessions/vault keys (documented). */
export function serverSecret(): string | null {
  return process.env.AUTH_SECRET || process.env.BLOB_READ_WRITE_TOKEN
    || process.env.GITHUB_CLIENT_SECRET || null;
}
function secret(): string | null { return serverSecret(); }

export function githubConfigured(): boolean {
  return Boolean(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET);
}

async function sign(payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret() ?? ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return b64url(new Uint8Array(sig));
}

export async function sessionCookie(user: Omit<SessionUser, "exp">): Promise<string> {
  const payload: SessionUser = { ...user, exp: Date.now() + 30 * 86_400_000 };
  const body = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const value = `${body}.${await sign(body)}`;
  return `starfall_session=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${30 * 86400}`;
}

export const clearSessionCookie =
  "starfall_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0";

export async function readSession(req: Request): Promise<SessionUser | null> {
  if (!secret()) return null;
  const cookie = req.headers.get("cookie") ?? "";
  const match = cookie.match(/starfall_session=([^;]+)/);
  if (!match) return null;
  const [body, sig] = match[1].split(".");
  if (!body || !sig || (await sign(body)) !== sig) return null;
  try {
    const user = JSON.parse(new TextDecoder().decode(unb64url(body))) as SessionUser;
    return user.exp > Date.now() ? user : null;
  } catch { return null; }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
