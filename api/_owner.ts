// Owner-quota isolation (Shifat 2026-12-22 01:34 Dhaka: "My vercel
// quota mustn't be used by other accounts").
//
// This deployment runs on ONE person's Vercel project. Sandbox CPU,
// Blob storage/ops, function duration, cron execution and relay
// bandwidth all bill against that owner's free quota — per-account
// budgets would still spend it, so they are not isolation. The only
// truthful $0 isolation: server cloud on this deployment is
// owner-only, and everyone else deploys their own free copy to their
// own Vercel project (one-click Deploy Button, no token ever given to
// Starfall), where they are the owner and spend their own quota. The
// Deploy Button stores parameter provisions their private Blob store
// during deploy, so there is no manual Storage-tab step afterward.
//
// Owner resolution, in order:
//   1. STARFALL_OWNER_GITHUB_ID    (stable numeric id, strongest)
//   2. STARFALL_OWNER_GITHUB_LOGIN (explicit login)
//   3. VERCEL_GIT_REPO_OWNER       (system env: whoever owns the repo
//      this deployment was built from — a one-click deploy clones the
//      repo into the deployer's GitHub, so they become owner with
//      zero setup homework)
//   4. "shifatmasud"               (the hosted instance's owner, so
//      protection holds even if system env vars are disabled)
import type { SessionUser } from "./_auth.js";

export const DEPLOY_OWN_URL =
  "https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fshifatmasud%2Fstarfall-agent&project-name=starfall-agent&repository-name=starfall-agent&stores=%5B%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D&env=GITHUB_CLIENT_ID,GITHUB_CLIENT_SECRET&envDescription=GitHub%20OAuth%20app%20id%2Fsecret%3A%20create%20one%20at%20github.com%2Fsettings%2Fdevelopers%20with%20callback%20https%3A%2F%2FYOUR-DEPLOYMENT.vercel.app%2Fapi%2Fauth%2Fcallback";

export const OWNER_ONLY_MESSAGE =
  "This Starfall runs on its owner's Vercel, so cloud computer, browser, memory and 24/7 jobs are owner-only here — nobody else spends the owner's quota. Deploy your own free copy to your own Vercel and all of it is yours.";

export function ownerLogin(env: NodeJS.ProcessEnv = process.env): string {
  return (env.STARFALL_OWNER_GITHUB_LOGIN
    || env.VERCEL_GIT_REPO_OWNER
    || "shifatmasud").trim().toLowerCase();
}

export function isDeploymentOwner(
  user: Pick<SessionUser, "sub" | "login"> | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!user) return false;
  const ownerId = (env.STARFALL_OWNER_GITHUB_ID ?? "").trim();
  if (ownerId) return String(user.sub) === ownerId;
  return user.login.trim().toLowerCase() === ownerLogin(env);
}

/** Cron profiles carry an owner stamp written at provisioning/sync. */
export function isOwnerProfile(
  profile: { ownerLogin?: string; ownerSub?: string },
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const ownerId = (env.STARFALL_OWNER_GITHUB_ID ?? "").trim();
  if (ownerId) return profile.ownerSub === ownerId;
  return (profile.ownerLogin ?? "").trim().toLowerCase() === ownerLogin(env);
}

export function ownerOnlyResponse(): Response {
  return new Response(JSON.stringify({
    error: OWNER_ONLY_MESSAGE,
    code: "owner-only",
    deployOwn: DEPLOY_OWN_URL,
  }), {
    status: 403,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
