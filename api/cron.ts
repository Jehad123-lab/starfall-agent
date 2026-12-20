// Starfall store-health cron (daily Vercel backup).
//
// Real 24/7 execution is /api/cron/run every ~5 minutes via GitHub
// Actions OIDC: persistent memory + 24/7 scheduling are ON by default
// for every GitHub account (auto-provisioned, opt-out toggles). This
// endpoint only verifies the cloud store is reachable and counts
// account/memory/automation vaults — no plain data is read or logged.
import { list } from "@vercel/blob";

async function handler(req: Request): Promise<Response> {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret && req.headers.get("authorization") !== `Bearer ${cronSecret}`) {
    return new Response(JSON.stringify({ error: "unauthorized" }), {
      status: 401, headers: { "Content-Type": "application/json" },
    });
  }
  let vaults: number | null = null;
  let storeOk = false;
  try {
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      const [memory, accounts, automation] = await Promise.all([
        list({ prefix: "memory/", limit: 1000 }),
        list({ prefix: "accounts/", limit: 1000 }),
        list({ prefix: "automation/", limit: 1000 }),
      ]);
      vaults = memory.blobs.length + accounts.blobs.length + automation.blobs.length;
      storeOk = true;
    }
  } catch {
    storeOk = false;
  }
  return new Response(JSON.stringify({
    ok: true,
    storeOk,
    vaults,
    note: "Memory + 24/7 scheduling default-on per GitHub account; executor is /api/cron/run (~5 min). This daily cron only checks store health.",
    at: new Date().toISOString(),
  }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

export const GET = handler;

