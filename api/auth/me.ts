import { githubConfigured, readSession } from "../_auth.js";
import { ensureAccount } from "../_account.js";

async function handler(req: Request): Promise<Response> {
  const user = await readSession(req);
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
    user: user ? { login: user.login, name: user.name, avatar: user.avatar } : null,
    defaults: { memory: true, scheduling24: true, quietHours: "21:30-06:30" },
    account,
  }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
export const GET = handler;
