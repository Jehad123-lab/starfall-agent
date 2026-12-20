// Starfall scheduler cron — honest skeleton.
//
// Vercel Hobby cron runs at most daily, and cloud memory is encrypted
// with the user's sync secret, so this endpoint cannot decrypt or
// execute schedules. It only verifies the cloud store is reachable and
// counts vaults. Real execution happens on the device: local timers +
// notifications while the PWA is open/installed, event polling through
// paired MCP hands. The shape is upgrade-ready: on a paid plan the same
// endpoint can run more often, and a future opt-in unencrypted schedule
// metadata index could let cron send push wake-ups — never plain memory.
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
      const result = await list({ prefix: "memory/", limit: 1000 });
      vaults = result.blobs.length;
      storeOk = true;
    }
  } catch {
    storeOk = false;
  }
  return new Response(JSON.stringify({
    ok: true,
    storeOk,
    vaults,
    note: "Cloud memory is encrypted; schedules execute on the device. Cron only checks store health on Hobby (daily).",
    at: new Date().toISOString(),
  }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
}

export const GET = handler;

