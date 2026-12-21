// 24/7 automation profile API — ON by default for every GitHub account
// (auto-provisioned, opt-out toggle); sync-code users upload from the PWA.
// PUT: schedules + paired MCP servers (+ tokens) + push subscription +
// optional BYOK cloud key vault. Secrets are encrypted at rest server
// side and NEVER returned. GET: redacted summary + run history +
// confirm queue. DELETE: forget cloud automation entirely.
import {
  resolveVault, readProfile, writeProfile, deleteProfile,
  encryptSecret, json, rateLimited, clientIp, type CloudProfile,
} from "./_cloud.js";
import { ensureAccount } from "./_account.js";
import { sha256Hex } from "./_auth.js";

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return json({ error: "same-origin only" }, 403);
  if (!process.env.BLOB_READ_WRITE_TOKEN) return json({ error: "cloud store not connected" }, 503);
  if (!process.env.AUTH_SECRET) return json({ error: "cloud automation not configured yet (AUTH_SECRET)" }, 503);
  const identity = await resolveVault(req);
  if (!identity) return json({ error: "bad vault or sign in first" }, 401);
  if (rateLimited(`automation:${clientIp(req)}:${identity.vault}`)) {
    return json({ error: "slow down" }, 429);
  }
  const authHash = await sha256Hex(identity.auth);
  let existing = await readProfile(identity.vault);
  // Default-on: a GitHub account with no profile yet gets one now,
  // enabled, instead of an opt-in wall.
  if (!existing && identity.sub) {
    await ensureAccount(identity.sub);
    existing = await readProfile(identity.vault);
  }
  if (existing && existing.authHash !== authHash) return json({ error: "wrong sync code" }, 401);

  if (req.method === "GET") {
    if (!existing) return json({ enabled: true, defaultOn: true, schedules: 0, history: [], confirmQueue: [] });
    return json({
      enabled: existing.enabled, pauseAll: existing.pauseAll,
      schedules: existing.schedules.filter((s) => !s.deleted).length,
      cloudSchedules: existing.schedules.filter((s) => !s.deleted && s.cloud !== false && s.enabled).length,
      hasPush: Boolean(existing.pushSubscription),
      hasCloudKey: Boolean(existing.byokEnc),
      history: existing.history.slice(-20),
      confirmQueue: existing.confirmQueue,
      updatedAt: existing.updatedAt,
    });
  }
  if (req.method === "DELETE") {
    if (existing) await deleteProfile(identity.vault);
    return json({ ok: true, deleted: Boolean(existing) });
  }
  if (req.method === "PUT" || req.method === "POST") {
    const raw = await req.text();
    if (raw.length > 512 * 1024) return json({ error: "profile too large" }, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw) as Record<string, unknown>; } catch {
      return json({ error: "bad json" }, 400);
    }
    const serversIn = Array.isArray(body.servers) ? body.servers as Record<string, unknown>[] : [];
    const servers = await Promise.all(serversIn.slice(0, 20).map(async (s) => ({
      id: String(s.id ?? ""), name: String(s.name ?? "MCP server").slice(0, 80),
      url: String(s.url ?? "").slice(0, 500),
      tokenEnc: s.token ? await encryptSecret(String(s.token)) : undefined,
      headersEnc: s.headers ? await encryptSecret(String(s.headers)) : undefined,
      scopes: Array.isArray(s.scopes) ? s.scopes.map(String) : ["read"],
      paused: Boolean(s.paused),
      tools: (Array.isArray(s.tools) ? s.tools as Record<string, unknown>[] : []).slice(0, 200).map((t) => ({
        name: String(t.name ?? ""), description: String(t.description ?? "").slice(0, 300),
        scope: String(t.scope ?? "read"), allowed: t.allowed !== false,
      })),
    })));
    const profile: CloudProfile = {
      authHash,
      enabled: body.enabled !== false,
      pauseAll: Boolean(body.pauseAll),
      timezone: String(body.timezone ?? "Asia/Dhaka").slice(0, 60),
      schedules: (Array.isArray(body.schedules) ? body.schedules : []).slice(0, 200)
        .map((s) => ({ ...(s as object), cloud: (s as { cloud?: boolean }).cloud !== false })) as CloudProfile["schedules"],
      servers: [
        ...servers.filter((s) => s.id !== "upsy-cloud"),
        ...(existing?.servers.filter((s) => s.id === "upsy-cloud") ?? []),
      ],
      pushSubscription: body.pushSubscription ?? existing?.pushSubscription ?? null,
      byokEnc: body.byokKey
        ? await encryptSecret(String(body.byokKey))
        : body.clearByok ? null : existing?.byokEnc ?? null,
      // The cloud's own Upsy grant + server entry survive client uploads.
      upsyCloud: existing?.upsyCloud,
      history: existing?.history ?? [],
      runs: existing?.runs ?? {},
      confirmQueue: existing?.confirmQueue ?? [],
      updatedAt: Date.now(),
    };
    await writeProfile(identity.vault, profile);
    return json({ ok: true, cloudSchedules: profile.schedules.filter((s) => s.cloud !== false && s.enabled && !s.deleted).length });
  }
  return json({ error: "method not allowed" }, 405);
}
export const GET = handler;
export const PUT = handler;
export const POST = handler;
export const DELETE = handler;
