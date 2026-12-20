// 24/7 automation profile API — opt-in upload from the PWA.
// PUT: schedules + paired MCP servers (+ tokens) + push subscription +
// optional BYOK cloud key vault. Secrets are encrypted at rest server
// side and NEVER returned. GET: redacted summary + run history +
// confirm queue. DELETE: forget cloud automation entirely.
import {
  resolveVault, readProfile, writeProfile, deleteProfile,
  encryptSecret, json, type CloudProfile, type CloudSchedule,
} from "./_cloud.js";
import { sha256Hex } from "./_auth.js";


const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown, cap: number) => String(v ?? "").slice(0, cap);
const numOrNull = (v: unknown) =>
  typeof v === "number" && Number.isFinite(v) ? v : null;

/**
 * Schedules arrive as untrusted JSON but are stored, then iterated
 * unguarded by GET and the shared cron executor. One null/garbage entry
 * used to poison the profile and crash cron for every user. Coerce to
 * the CloudSchedule shape at the boundary, like servers already are.
 */
export function sanitizeSchedules(input: unknown): CloudSchedule[] {
  if (!Array.isArray(input)) return [];
  return input.filter(isRecord).slice(0, 200).map((s) => ({
    id: str(s.id, 80),
    title: str(s.title, 120),
    actionText: str(s.actionText, 500),
    kind: s.kind === "event" ? "event" : "time",
    recurrence: (["once", "daily", "weekdays", "weekly", "monthly"] as const)
      .includes(s.recurrence as CloudSchedule["recurrence"])
      ? s.recurrence as CloudSchedule["recurrence"] : "once",
    time: str(s.time, 5) || "09:00",
    days: Array.isArray(s.days)
      ? s.days.filter((d): d is number =>
          typeof d === "number" && Number.isInteger(d) && d >= 0 && d <= 31)
      : [],
    onceAt: numOrNull(s.onceAt),
    timezone: str(s.timezone, 60) || "Asia/Dhaka",
    enabled: s.enabled === true,
    trusted: s.trusted === true,
    cloud: s.cloud === true,
    nextRunAt: numOrNull(s.nextRunAt),
    lastRunAt: numOrNull(s.lastRunAt),
    eventServerId: str(s.eventServerId, 80),
    eventTool: str(s.eventTool, 120),
    eventCondition: str(s.eventCondition, 300),
    pollMinutes: Math.max(5, numOrNull(s.pollMinutes) ?? 15),
    deleted: s.deleted === true ? true : undefined,
    updatedAt: numOrNull(s.updatedAt) ?? Date.now(),
  }));
}

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return json({ error: "same-origin only" }, 403);
  if (!process.env.BLOB_READ_WRITE_TOKEN) return json({ error: "cloud store not connected" }, 503);
  if (!process.env.AUTH_SECRET) return json({ error: "cloud automation not configured yet (AUTH_SECRET)" }, 503);
  const identity = await resolveVault(req);
  if (!identity) return json({ error: "bad vault or sign in first" }, 401);
  const authHash = await sha256Hex(identity.auth);
  const existing = await readProfile(identity.vault);
  if (existing && existing.authHash !== authHash) return json({ error: "wrong sync code" }, 401);

  if (req.method === "GET") {
    if (!existing) return json({ enabled: false, schedules: 0, history: [], confirmQueue: [] });
    return json({
      enabled: existing.enabled, pauseAll: existing.pauseAll,
      schedules: existing.schedules.filter((s) => !s.deleted).length,
      cloudSchedules: existing.schedules.filter((s) => !s.deleted && s.cloud && s.enabled).length,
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
    const serversIn = (Array.isArray(body.servers) ? body.servers : []).filter(isRecord);
    const servers = await Promise.all(serversIn.slice(0, 20).map(async (s) => ({
      id: String(s.id ?? ""), name: String(s.name ?? "MCP server").slice(0, 80),
      url: String(s.url ?? "").slice(0, 500),
      tokenEnc: s.token ? await encryptSecret(String(s.token)) : undefined,
      headersEnc: s.headers ? await encryptSecret(String(s.headers)) : undefined,
      scopes: Array.isArray(s.scopes) ? s.scopes.map(String) : ["read"],
      paused: Boolean(s.paused),
      tools: (Array.isArray(s.tools) ? s.tools : []).filter(isRecord).slice(0, 200).map((t) => ({
        name: String(t.name ?? ""), description: String(t.description ?? "").slice(0, 300),
        scope: String(t.scope ?? "read"), allowed: t.allowed !== false,
      })),
    })));
    const profile: CloudProfile = {
      authHash,
      enabled: body.enabled !== false,
      pauseAll: Boolean(body.pauseAll),
      timezone: String(body.timezone ?? "Asia/Dhaka").slice(0, 60),
      schedules: sanitizeSchedules(body.schedules),
      servers,
      pushSubscription: body.pushSubscription ?? existing?.pushSubscription ?? null,
      byokEnc: body.byokKey
        ? await encryptSecret(String(body.byokKey))
        : body.clearByok ? null : existing?.byokEnc ?? null,
      history: existing?.history ?? [],
      runs: existing?.runs ?? {},
      confirmQueue: existing?.confirmQueue ?? [],
      updatedAt: Date.now(),
    };
    await writeProfile(identity.vault, profile);
    return json({ ok: true, cloudSchedules: profile.schedules.filter((s) => s.cloud && s.enabled && !s.deleted).length });
  }
  return json({ error: "method not allowed" }, 405);
}
export const GET = handler;
export const PUT = handler;
export const POST = handler;
export const DELETE = handler;
