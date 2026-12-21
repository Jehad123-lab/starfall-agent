import { githubConfigured, readSession } from "../_auth.js";
import { ensureAccount } from "../_account.js";

async function handler(req: Request): Promise<Response> {
  const user = await readSession(req);
  // Older sessions stored name=login when the GitHub profile name was
  // missing at sign-in. Refetch the public profile name so the greeting
  // can show the real first name, never the username.
  let displayName = user?.name?.trim() ?? "";
  if (user && (!displayName || displayName.toLowerCase() === user.login.toLowerCase())) {
    try {
      const res = await fetch(`https://api.github.com/users/${encodeURIComponent(user.login)}`, {
        headers: { Accept: "application/vnd.github+json", "User-Agent": "starfall-pwa" },
        signal: AbortSignal.timeout(3000),
      });
      if (res.ok) {
        const profile = (await res.json()) as { name?: string | null };
        displayName = profile.name?.trim() ?? "";
      } else displayName = "";
    } catch { displayName = ""; }
  }
  let account: unknown = null;
  if (user && process.env.BLOB_READ_WRITE_TOKEN && process.env.AUTH_SECRET) {
    try {
      const { account: data, created } = await ensureAccount(user.sub);
      account = {
        provisioned: true, created,
        defaults: { memory: true, scheduling24: true, quietHours: "21:30-06:30" },
        settings: data.settings,
      };
    } catch { account = { provisioned: false }; }
  }
  return new Response(JSON.stringify({
    configured: githubConfigured(),
    user: user ? { login: user.login, name: displayName, avatar: user.avatar } : null,
    defaults: { memory: true, scheduling24: true, quietHours: "21:30-06:30" },
    account,
  }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
export const GET = handler;
