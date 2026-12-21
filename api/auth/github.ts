// Start GitHub OAuth (state + PKCE, minimal scope read:user).
// Setup needed once: create a GitHub OAuth App with callback
// https://starfall-agent.vercel.app/api/auth/callback (keep old starfall-voice callback too if alias stays) and set
// GITHUB_CLIENT_ID + GITHUB_CLIENT_SECRET (+ AUTH_SECRET) in Vercel env.
import { githubConfigured } from "../_auth.js";

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (!githubConfigured()) {
    return new Response(JSON.stringify({
      error: "GitHub sign-in is not set up yet. Create a GitHub OAuth App, set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in Vercel, then try again. Sync code still works.",
      callback: `${url.origin}/api/auth/callback`,
    }), { status: 503, headers: { "Content-Type": "application/json" } });
  }
  const state = b64url(crypto.getRandomValues(new Uint8Array(24)));
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
  ));
  const auth = new URL("https://github.com/login/oauth/authorize");
  auth.searchParams.set("client_id", process.env.GITHUB_CLIENT_ID!);
  auth.searchParams.set("redirect_uri", `${url.origin}/api/auth/callback`);
  auth.searchParams.set("scope", "read:user");
  auth.searchParams.set("state", state);
  auth.searchParams.set("code_challenge", challenge);
  auth.searchParams.set("code_challenge_method", "S256");
  const cookieOpts = "HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=600";
  const headers: [string, string][] = [
    ["Location", auth.toString()],
    ["Set-Cookie", `starfall_oauth_state=${state}; ${cookieOpts}`],
    ["Set-Cookie", `starfall_oauth_verifier=${verifier}; ${cookieOpts}`],
  ];
  // Allowlisted continuation only: Connect Upsy chains GitHub -> Upsy
  // server OAuth in one tap (api/upsy.ts). No open redirects.
  if (url.searchParams.get("next") === "upsy") {
    headers.push(["Set-Cookie", `starfall_auth_next=upsy; ${cookieOpts}`]);
  }
  return new Response(null, { status: 302, headers: headers as unknown as HeadersInit });
}
export const GET = handler;

