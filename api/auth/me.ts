import { githubConfigured, readSession } from "../_auth.js";

async function handler(req: Request): Promise<Response> {
  const user = await readSession(req);
  return new Response(JSON.stringify({
    configured: githubConfigured(),
    user: user ? { login: user.login, name: user.name, avatar: user.avatar } : null,
  }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}
export const GET = handler;

