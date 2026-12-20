// Starfall memory — portable & persistent, local-first.
//
// Default home is this device only: records are encrypted at rest in
// IndexedDB with the same WebCrypto vault as the BYOK key (AES-GCM,
// non-extractable wrapping key). No Starfall server ever stores memory.
// Portable two ways, both user-controlled:
//   1. Export / import one JSON file (download / upload in the UI).
//   2. Optional sync through the user's own MCP memory server (any MCP with memory tools) — paired like other hands,
//      read/write scopes separate, pause/revoke in the Hands card.
// Secrets are refused at the door: keys, tokens, passwords, codes and
// card-like numbers are never saved as memories. Session transcripts are
// not stored; only durable facts and approved summaries are.
import { loadSecret, saveSecret, removeSecret } from "./byok";
import type { McpServerConfig, McpToolInfo } from "./mcp";

export type MemoryKind =
  | "profile" | "preference" | "routine" | "person" | "place" | "episode" | "correction";

export const MEMORY_KINDS: { id: MemoryKind; label: string }[] = [
  { id: "profile", label: "About me" },
  { id: "preference", label: "Preference" },
  { id: "routine", label: "Routine" },
  { id: "person", label: "Person" },
  { id: "place", label: "Place" },
  { id: "episode", label: "What happened" },
  { id: "correction", label: "Correction" },
];

export interface MemoryRecord {
  id: string;
  kind: MemoryKind;
  text: string;
  createdAt: number;
  updatedAt: number;
  source: "you said" | "starfall" | "imported" | "synced";
  confidence: number; // 0..1
  /** Tombstone: forgotten here, so cloud sync forgets it everywhere. */
  deleted?: boolean;
  deviceId?: string;
  /** Run in 24/7 cloud even when phone/PWA closed. */
  cloud?: boolean;
}

export interface MemorySettings {
  enabled: boolean;
  autoSave: boolean;
  /** Vercel cloud memory (encrypted ciphertext in his Vercel Blob). */
  cloudEnabled: boolean;
  pendingSync: boolean;
  schedulesPaused: boolean;
  /** Optional MCP memory server sync (separate from Vercel cloud). */
  syncServerId: string; // "" = no sync server chosen
  syncRead: boolean;
  syncWrite: boolean;
  lastSyncAt: number | null;
  /** 24/7 cloud automation opt-in (Vercel executor + push). */
  cloud24: boolean;
  /** Opt-in: BYOK key encrypted in cloud vault for Decision 2 server dispatch. */
  cloudKeyVault: boolean;
}

export const DEFAULT_MEMORY_SETTINGS: MemorySettings = {
  enabled: true,
  autoSave: true,
  cloudEnabled: false,
  pendingSync: false,
  schedulesPaused: false,
  syncServerId: "",
  syncRead: false,
  syncWrite: false,
  lastSyncAt: null,
  cloud24: false,
  cloudKeyVault: false,
};

export function deviceId(): string {
  try {
    let id = localStorage.getItem("starfall-device-id");
    if (!id) {
      id = `dev_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem("starfall-device-id", id);
    }
    return id;
  } catch {
    return "dev_unknown";
  }
}

/** Records the person can see/use — tombstones stay hidden. */
export const visibleRecords = (records: MemoryRecord[]): MemoryRecord[] =>
  records.filter((r) => !r.deleted);

const STORE_NAME = "starfall-memory-v1";
const MAX_RECORDS = 500;
const MAX_TEXT = 500;
/** Compact summary budget injected into a Live session (~300 tokens). */
export const SUMMARY_CHAR_CAP = 1200;

const newId = () =>
  `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/** Refuse secrets at the door — memory must never hold credentials. */
export function looksSecret(text: string): boolean {
  const t = text.toLowerCase();
  if (/\b(api[_ -]?key|password|passwd|secret|token|otp|one[- ]time code|verification code|pin code|private key|seed phrase|recovery code)\b/.test(t)) return true;
  if (/\b(sk-|AIza|ghp_|github_pat_|xox[bap]-|AKIA)[A-Za-z0-9_-]{8,}/.test(text)) return true;
  if (/\b(?:\d[ -]?){13,19}\b/.test(text)) return true; // card-like number runs
  if (/\bbearer\s+[A-Za-z0-9._-]{12,}/i.test(text)) return true;
  return false;
}

export function cleanMemoryText(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
}

export interface ScheduleRecord {
  id: string;
  title: string;
  actionText: string;
  kind: "time" | "event";
  recurrence: "once" | "daily" | "weekdays" | "weekly" | "monthly";
  time: string; // "HH:MM" local
  days: number[]; // 0=Sun..6=Sat for weekly
  onceAt: number | null;
  timezone: string;
  enabled: boolean;
  /** Trusted routine: may run send/delete without asking each time. */
  trusted: boolean;
  nextRunAt: number | null;
  lastRunAt: number | null;
  eventServerId: string;
  eventTool: string;
  eventCondition: string;
  pollMinutes: number;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
  deviceId?: string;
  /** Run in 24/7 cloud even when phone/PWA closed. */
  cloud?: boolean;
}

export interface PendingMessage { id: string; text: string; createdAt: number }

export interface MemoryState {
  records: MemoryRecord[];
  schedules: ScheduleRecord[];
  /** Speak/confirm requests queued by other agents via Starfall MCP server. */
  messages: PendingMessage[];
  settings: MemorySettings;
}

let cache: MemoryState | null = null;

/** Load once, then serve from memory — recall stays well under 50ms. */
export async function loadMemory(): Promise<MemoryState> {
  if (cache) return cache;
  let state: MemoryState = { records: [], schedules: [], messages: [], settings: { ...DEFAULT_MEMORY_SETTINGS } };
  try {
    const raw = await loadSecret(STORE_NAME);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MemoryState>;
      if (Array.isArray(parsed.records)) {
        state.records = parsed.records.filter(isRecord).slice(0, MAX_RECORDS);
      }
      if (Array.isArray((parsed as { messages?: unknown[] }).messages)) {
        state.messages = ((parsed as { messages: PendingMessage[] }).messages)
          .filter((m) => m && typeof m.text === "string").slice(0, 50);
      }
      if (Array.isArray((parsed as { schedules?: unknown[] }).schedules)) {
        state.schedules = ((parsed as { schedules: unknown[] }).schedules)
          .filter(isSchedule).slice(0, 200);
      }
      if (parsed.settings && typeof parsed.settings === "object") {
        state.settings = { ...DEFAULT_MEMORY_SETTINGS, ...parsed.settings };
      }
    }
  } catch { /* corrupted memory starts fresh, never crashes the voice loop */ }
  cache = state;
  return state;
}

export function isSchedule(x: unknown): x is ScheduleRecord {
  if (!x || typeof x !== "object") return false;
  const r = x as Record<string, unknown>;
  return typeof r.id === "string" && typeof r.title === "string"
    && (r.kind === "time" || r.kind === "event");
}

function isRecord(x: unknown): x is MemoryRecord {
  if (!x || typeof x !== "object") return false;
  const r = x as Record<string, unknown>;
  return typeof r.id === "string" && typeof r.text === "string"
    && MEMORY_KINDS.some((k) => k.id === r.kind);
}

async function persist(state: MemoryState): Promise<void> {
  cache = state;
  await saveSecret(STORE_NAME, JSON.stringify(state));
  try { await navigator.storage?.persist?.(); } catch { /* best effort */ }
}

export async function saveMemorySettings(settings: MemorySettings): Promise<MemoryState> {
  const state = await loadMemory();
  const next = { ...state, settings };
  await persist(next);
  return next;
}

export interface AddResult { state: MemoryState; record: MemoryRecord | null; reason?: string }

export async function addMemory(
  kind: MemoryKind, text: string,
  source: MemoryRecord["source"] = "you said", confidence = 0.9,
): Promise<AddResult> {
  const state = await loadMemory();
  const clean = cleanMemoryText(text);
  if (!clean) return { state, record: null, reason: "Nothing to remember there." };
  if (looksSecret(clean)) {
    return { state, record: null, reason: "That looks like a secret, so I will not save it. Secrets never go in memory." };
  }
  const dupe = state.records.find(
    (r) => !r.deleted && r.kind === kind && r.text.toLowerCase() === clean.toLowerCase(),
  );
  if (dupe) return { state, record: dupe, reason: "I already remember that." };
  const record: MemoryRecord = {
    id: newId(), kind, text: clean,
    createdAt: Date.now(), updatedAt: Date.now(), source,
    confidence: Math.min(1, Math.max(0, confidence)),
    deviceId: deviceId(),
  };
  const next = { ...state, records: [record, ...state.records].slice(0, MAX_RECORDS) };
  await persist(next);
  return { state: next, record };
}

export async function updateMemory(id: string, text: string): Promise<MemoryState> {
  const state = await loadMemory();
  const clean = cleanMemoryText(text);
  if (!clean || looksSecret(clean)) return state;
  const next = {
    ...state,
    records: state.records.map((r) =>
      r.id === id ? { ...r, text: clean, updatedAt: Date.now(), deviceId: deviceId() } : r),
  };
  await persist(next);
  return next;
}

export async function deleteMemory(id: string): Promise<MemoryState> {
  const state = await loadMemory();
  const now = Date.now();
  const next = {
    ...state,
    records: state.records.map((r) =>
      r.id === id ? { ...r, deleted: true, text: "", updatedAt: now, deviceId: deviceId() } : r),
  };
  await persist(next);
  return next;
}

export async function forgetEverything(): Promise<MemoryState> {
  const state = await loadMemory();
  const now = Date.now();
  const next = {
    ...state,
    records: state.records.map((r) =>
      r.deleted ? r : { ...r, deleted: true, text: "", updatedAt: now, deviceId: deviceId() }),
  };
  await persist(next);
  return next;
}

/** Last-write-wins merge per memory item; newer tombstone beats older text. */
export function mergeRecords(local: MemoryRecord[], remote: MemoryRecord[]): MemoryRecord[] {
  const byId = new Map<string, MemoryRecord>();
  for (const r of [...local, ...remote]) {
    const existing = byId.get(r.id);
    if (!existing || r.updatedAt >= existing.updatedAt) byId.set(r.id, r);
  }
  return [...byId.values()]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_RECORDS);
}

/** Keyword recall — local, instant, no model call needed. */
export function recallMemories(all: MemoryRecord[], query: string, limit = 6): MemoryRecord[] {
  const records = visibleRecords(all);
  const words = query.toLowerCase().split(/[^a-z0-9\u0980-\u09FF]+/).filter((w) => w.length > 2);
  if (!words.length) return records.slice(0, limit);
  const scored = records.map((r) => {
    const hay = `${r.kind} ${r.text}`.toLowerCase();
    let score = words.filter((w) => hay.includes(w)).length;
    if (r.kind === "profile" || r.kind === "preference") score += 0.25;
    return { r, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.r);
}

/**
 * Compact summary for the Live system instruction — never a raw dump.
 * Profile/preferences first, then routines/people/places, recent episodes
 * last, hard-capped so the voice loop stays lite.
 */
export function memorySummary(all: MemoryRecord[]): string {
  const records = visibleRecords(all);
  if (!records.length) return "";
  const order: MemoryKind[] = ["profile", "preference", "routine", "person", "place", "correction", "episode"];
  const lines: string[] = [];
  let used = 0;
  for (const kind of order) {
    for (const r of records.filter((x) => x.kind === kind)) {
      const line = `- (${kind}) ${r.text}`;
      if (used + line.length > SUMMARY_CHAR_CAP) break;
      lines.push(line);
      used += line.length + 1;
    }
  }
  return lines.join("\n");
}

/** Portable export — one JSON file the user owns. */
export function exportMemory(state: MemoryState): string {
  return JSON.stringify({
    app: "starfall-memory",
    version: 1,
    exportedAt: new Date().toISOString(),
    records: visibleRecords(state.records),
  }, null, 2);
}

export async function importMemory(json: string): Promise<{ state: MemoryState; added: number; skipped: number }> {
  const parsed = JSON.parse(json) as { app?: string; records?: unknown[] };
  if (!parsed || !Array.isArray(parsed.records)) {
    throw new Error("That file does not look like a Starfall memory export.");
  }
  const state = await loadMemory();
  const seen = new Set(visibleRecords(state.records).map((r) => `${r.kind}:${r.text.toLowerCase()}`));
  let added = 0;
  let skipped = 0;
  const incoming: MemoryRecord[] = [];
  for (const raw of parsed.records.slice(0, MAX_RECORDS)) {
    if (!isRecord(raw)) { skipped++; continue; }
    const text = cleanMemoryText(raw.text);
    const key = `${raw.kind}:${text.toLowerCase()}`;
    if (!text || looksSecret(text) || seen.has(key)) { skipped++; continue; }
    seen.add(key);
    incoming.push({
      ...raw, text, id: newId(), source: "imported",
      createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
      updatedAt: Date.now(),
      confidence: typeof raw.confidence === "number" ? raw.confidence : 0.8,
    });
    added++;
  }
  const next = { ...state, records: [...incoming, ...state.records].slice(0, MAX_RECORDS) };
  await persist(next);
  return { state: next, added, skipped };
}

/* ---- Full backup / restore (memory + schedules + safe settings) ---- */

export interface BackupPreview {
  records: MemoryRecord[];
  schedules: ScheduleRecord[];
  /** Only settings safe to move between devices. Cloud/sync/key flags never travel. */
  settings: Partial<Pick<MemorySettings, "enabled" | "autoSave" | "schedulesPaused">>;
  skippedRecords: number;
  skippedSchedules: number;
  warnings: string[];
}

const SAFE_SETTING_KEYS = ["enabled", "autoSave", "schedulesPaused"] as const;
const RECURRENCES = ["once", "daily", "weekdays", "weekly", "monthly"] as const;

/**
 * One file the person owns that can rebuild Starfall on a new device:
 * visible memories, live schedules, and the three device-safe settings.
 * Deliberately excluded: queued messages, cloud/sync opt-ins, server ids,
 * and anything key-shaped — a backup must never become a credential leak
 * or silently re-enable cloud execution on another device.
 */
export function exportBackup(state: MemoryState, now = new Date()): string {
  const records = visibleRecords(state.records);
  const schedules = state.schedules.filter((s) => !s.deleted);
  return JSON.stringify({
    app: "starfall-backup",
    version: 2,
    exportedAt: now.toISOString(),
    counts: { records: records.length, schedules: schedules.length },
    records,
    schedules,
    settings: {
      enabled: state.settings.enabled,
      autoSave: state.settings.autoSave,
      schedulesPaused: state.settings.schedulesPaused,
    },
  }, null, 2);
}

function sanitizeBackupSchedule(raw: unknown): ScheduleRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === "string" ? cleanMemoryText(r.title) : "";
  const actionText = typeof r.actionText === "string" ? cleanMemoryText(r.actionText) : "";
  const kind = r.kind === "event" ? "event" : r.kind === "time" ? "time" : null;
  const recurrence = RECURRENCES.find((x) => x === r.recurrence);
  const time = typeof r.time === "string" ? r.time : "";
  const timeOk = /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
  if (!title || !actionText || !kind || !recurrence || (kind === "time" && !timeOk)) return null;
  if (looksSecret(title) || looksSecret(actionText)) return null;
  const days = Array.isArray(r.days)
    ? [...new Set(r.days.filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 31))]
    : [];
  const now = Date.now();
  return {
    id: `sch_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
    title, actionText, kind, recurrence,
    time: timeOk ? time : "09:00",
    days,
    onceAt: typeof r.onceAt === "number" && Number.isFinite(r.onceAt) ? r.onceAt : null,
    timezone: typeof r.timezone === "string" && r.timezone ? r.timezone.slice(0, 64) : "UTC",
    // Event schedules point at a paired server on the old device: import
    // paused so the person re-pairs deliberately instead of polling air.
    enabled: kind === "event" ? false : r.enabled !== false,
    // Trust and cloud execution are per-device decisions, never imported.
    trusted: false,
    nextRunAt: null,
    lastRunAt: null,
    eventServerId: "",
    eventTool: typeof r.eventTool === "string" ? r.eventTool.slice(0, 120) : "",
    eventCondition: typeof r.eventCondition === "string" ? cleanMemoryText(r.eventCondition) : "",
    pollMinutes: Math.min(1440, Math.max(5, typeof r.pollMinutes === "number" ? r.pollMinutes : 15)),
    createdAt: typeof r.createdAt === "number" ? r.createdAt : now,
    updatedAt: now,
    deviceId: deviceId(),
  };
}

/**
 * Parse + sanitize a backup without touching stored state, so the UI can
 * show "12 memories, 3 reminders, 2 skipped" and ask before merging.
 * Accepts the older v1 memory-only export for migration.
 */
export function previewBackup(json: string): BackupPreview {
  let parsed: { app?: string; version?: number; records?: unknown[]; schedules?: unknown[]; settings?: Record<string, unknown> };
  try { parsed = JSON.parse(json); } catch { throw new Error("That file does not look like a Starfall backup."); }
  const isBackup = parsed?.app === "starfall-backup";
  const isV1 = parsed?.app === "starfall-memory";
  if (!parsed || (!isBackup && !isV1) || !Array.isArray(parsed.records)) {
    throw new Error("That file does not look like a Starfall backup.");
  }
  if (isBackup && typeof parsed.version === "number" && parsed.version > 2) {
    throw new Error("That backup was made by a newer Starfall. Update Starfall first, then import it.");
  }
  const warnings: string[] = [];
  const records: MemoryRecord[] = [];
  let skippedRecords = 0;
  for (const raw of parsed.records.slice(0, MAX_RECORDS)) {
    if (!isRecord(raw) || raw.deleted) { skippedRecords++; continue; }
    const text = cleanMemoryText(raw.text);
    if (!text || looksSecret(text)) { skippedRecords++; continue; }
    records.push({
      ...raw, text, id: newId(), source: "imported",
      createdAt: typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
      updatedAt: Date.now(),
      confidence: Math.min(1, Math.max(0, typeof raw.confidence === "number" ? raw.confidence : 0.8)),
      deleted: false, deviceId: deviceId(),
    });
  }
  const schedules: ScheduleRecord[] = [];
  let skippedSchedules = 0;
  for (const raw of (Array.isArray(parsed.schedules) ? parsed.schedules : []).slice(0, 200)) {
    const clean = sanitizeBackupSchedule(raw);
    if (!clean) { skippedSchedules++; continue; }
    if (clean.kind === "event") warnings.push(`Event reminder "${clean.title}" imported paused — pair its server again to resume it.`);
    schedules.push(clean);
  }
  const settings: BackupPreview["settings"] = {};
  if (parsed.settings && typeof parsed.settings === "object") {
    for (const key of SAFE_SETTING_KEYS) {
      if (typeof parsed.settings[key] === "boolean") settings[key] = parsed.settings[key] as boolean;
    }
    const ignored = Object.keys(parsed.settings).filter((k) => !(SAFE_SETTING_KEYS as readonly string[]).includes(k));
    if (ignored.length) warnings.push("Cloud/sync settings in the backup were ignored — turn those on again on this device if you want them.");
  }
  if (skippedRecords) warnings.push(`${skippedRecords} memor${skippedRecords === 1 ? "y was" : "ies were"} skipped (invalid or secret-looking).`);
  if (skippedSchedules) warnings.push(`${skippedSchedules} reminder${skippedSchedules === 1 ? " was" : "s were"} skipped (invalid time or shape).`);
  return { records, schedules, settings, skippedRecords, skippedSchedules, warnings };
}

const scheduleKey = (s: ScheduleRecord) =>
  [s.kind, s.title.toLowerCase(), s.actionText.toLowerCase(), s.recurrence, s.time, s.onceAt ?? "", s.eventCondition.toLowerCase()].join("|");

/** Pure merge: dedupe against current state, never drop current messages. */
export function mergeBackupState(
  current: MemoryState, preview: BackupPreview,
): { state: MemoryState; addedRecords: number; addedSchedules: number } {
  const seenRecords = new Set(visibleRecords(current.records).map((r) => `${r.kind}:${r.text.toLowerCase()}`));
  const newRecords = preview.records.filter((r) => {
    const key = `${r.kind}:${r.text.toLowerCase()}`;
    if (seenRecords.has(key)) return false;
    seenRecords.add(key);
    return true;
  });
  const seenSchedules = new Set(current.schedules.filter((s) => !s.deleted).map(scheduleKey));
  const newSchedules = preview.schedules.filter((s) => {
    const key = scheduleKey(s);
    if (seenSchedules.has(key)) return false;
    seenSchedules.add(key);
    return true;
  });
  return {
    state: {
      ...current,
      records: [...newRecords, ...current.records].slice(0, MAX_RECORDS),
      schedules: [...newSchedules, ...current.schedules].slice(0, 200),
      settings: { ...current.settings, ...preview.settings },
    },
    addedRecords: newRecords.length,
    addedSchedules: newSchedules.length,
  };
}

/** Preview, merge and persist a backup file in one call. */
export async function importBackup(json: string): Promise<{
  state: MemoryState; addedRecords: number; addedSchedules: number; preview: BackupPreview;
}> {
  const preview = previewBackup(json);
  const merged = mergeBackupState(await loadMemory(), preview);
  await persist(merged.state);
  return { ...merged, preview };
}

/**
 * Clear durable statements worth auto-saving. Deliberately narrow:
 * explicit "remember…", name/language/voice preferences, routines.
 * Everything else needs the person (or Live, with their approval) to ask.
 */
export function extractDurableFact(transcript: string): { kind: MemoryKind; text: string } | null {
  const t = transcript.trim().replace(/[.!?]+$/, "");
  if (!t || looksSecret(t)) return null;
  const remember = t.match(/\bremember(?: that| this)?[:,]?\s+(.+)$/i);
  if (remember?.[1] && remember[1].length > 3) {
    return { kind: "preference", text: cleanMemoryText(remember[1]) };
  }
  const name = t.match(/\bmy name is\s+([A-Za-z][A-Za-z' -]{1,40})$/i);
  if (name) return { kind: "profile", text: `Name: ${cleanMemoryText(name[1])}` };
  const callMe = t.match(/\bcall me\s+([A-Za-z][A-Za-z' -]{1,40})$/i);
  if (callMe) return { kind: "profile", text: `Call them: ${cleanMemoryText(callMe[1])}` };
  const prefer = t.match(/\bi (?:prefer|like|love)\s+(.{3,120})$/i);
  if (prefer) return { kind: "preference", text: `Prefers ${cleanMemoryText(prefer[1])}` };
  const routine = t.match(/\bevery (morning|evening|night|day)\b(.{3,120})$/i);
  if (routine) return { kind: "routine", text: cleanMemoryText(t) };
  const liveIn = t.match(/\bi live in\s+(.{2,80})$/i);
  if (liveIn) return { kind: "place", text: `Lives in ${cleanMemoryText(liveIn[1])}` };
  return null;
}

export function isForgetRequest(transcript: string): boolean {
  return /\bforget (that|this|everything|all)\b/i.test(transcript);
}

/* ---- Optional sync through the user's own MCP memory server ---- */

export interface MemoryTools {
  read?: McpToolInfo;
  write?: McpToolInfo;
  remove?: McpToolInfo;
}

/** Discover memory tools on a paired server from its tools/list. */
export function findMemoryTools(server: McpServerConfig): MemoryTools {
  const tools = server.tools.filter((t) => t.allowed);
  const pick = (patterns: RegExp[]) =>
    tools.find((t) => patterns.some((p) => p.test(t.name.toLowerCase())));
  return {
    read: pick([/memory.*(read|search|recall|get|list)/, /(read|search|recall).*memory/, /^memory_read$/]),
    write: pick([/memory.*(write|save|add|store|create|update|suggest)/, /(write|save|add|store).*memory/, /^memory_write$/]),
    remove: pick([/memory.*(delete|forget|remove)/, /(delete|forget|remove).*memory/]),
  };
}

export function hasMemoryTools(server: McpServerConfig): boolean {
  const found = findMemoryTools(server);
  return Boolean(found.read || found.write);
}

/** Fill a memory tool's arguments from its own schema — generic, no server code. */
export function memoryToolArgs(tool: McpToolInfo, payload: string): Record<string, unknown> {
  const props = ((tool.inputSchema?.properties ?? {}) as Record<string, { type?: string }>);
  const keys = Object.keys(props);
  const args: Record<string, unknown> = {};
  const textKeys = ["content", "text", "memory", "value", "query", "input", "note", "observation"];
  let placed = false;
  for (const key of keys) {
    const lower = key.toLowerCase();
    if (!placed && textKeys.some((k) => lower.includes(k))) {
      args[key] = props[key]?.type === "array" ? [payload] : payload;
      placed = true;
    } else if (/name|title|key/.test(lower)) {
      args[key] = "Starfall memory";
    } else if (/type|kind|category/.test(lower)) {
      args[key] = "starfall";
    }
  }
  if (!placed) args.content = payload;
  return args;
}

/** Parse synced memory text back into records (JSON export shape or plain lines). */
export function parseSyncedMemory(text: string): { kind: MemoryKind; text: string }[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed) as { records?: unknown[] };
    if (Array.isArray(parsed.records)) {
      return parsed.records.filter(isRecord)
        .map((r) => ({ kind: r.kind, text: cleanMemoryText(r.text) }))
        .filter((r) => r.text && !looksSecret(r.text));
    }
  } catch { /* plain text below */ }
  return trimmed.split("\n")
    .map((line) => line.replace(/^[-*•]\s*/, "").trim())
    .filter((line) => line.length > 3 && line.length <= MAX_TEXT && !looksSecret(line))
    .slice(0, 100)
    .map((line) => ({ kind: "preference" as MemoryKind, text: line }));
}

/* ---- Vercel cloud memory (ciphertext only) ----
 * Memory lives in your Vercel cloud, encrypted. Only your devices can
 * read it. The sync code derives both the vault address and the
 * encryption key on-device; the server stores ciphertext + an auth hash.
 * Same code on another device = same memory, portable everywhere.
 */

const SYNC_SECRET_NAME = "starfall-sync-secret";

export function generateSyncCode(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  const groups = [0, 5, 10, 15].map((i) => chars.slice(i, i + 5).join(""));
  return `starfall-${groups.join("-")}`;
}

export const normalizeSyncCode = (code: string) =>
  code.trim().toLowerCase().replace(/\s+/g, "");

export async function saveSyncSecret(code: string): Promise<void> {
  await saveSecret(SYNC_SECRET_NAME, normalizeSyncCode(code));
}
export async function loadSyncSecret(): Promise<string | null> {
  return loadSecret(SYNC_SECRET_NAME);
}
export async function removeSyncSecret(): Promise<void> {
  await removeSecret(SYNC_SECRET_NAME);
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function cloudKeys(secret: string): Promise<{ vault: string; auth: string; key: CryptoKey }> {
  const vault = (await sha256Hex(`starfall-vault:${secret}`)).slice(0, 40);
  const auth = await sha256Hex(`starfall-auth:${secret}`);
  const material = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: new TextEncoder().encode(vault), iterations: 210_000, hash: "SHA-256" },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
  return { vault, auth, key };
}

export interface CloudSyncResult {
  state: MemoryState;
  pulled: number;
  pushed: boolean;
  message: string;
}

/**
 * One sync round: pull cloud ciphertext → decrypt → last-write-wins merge
 * with local (tombstones included) → encrypt merged → push. Offline or
 * server failure keeps local memory and marks pendingSync for retry.
 */
export async function syncCloudMemory(
  secret: string, opts: { github?: boolean } = {},
): Promise<CloudSyncResult> {
  const state = await loadMemory();
  const { vault, auth, key } = await cloudKeys(normalizeSyncCode(secret));
  const headers = { "x-starfall-auth": auth };
  // GitHub mode: server derives the vault from the signed-in account;
  // the sync code remains the encryption key only your devices hold.
  const endpoint = opts.github ? "/api/memory?mode=github" : `/api/memory?vault=${vault}`;
  let remote: MemoryRecord[] = [];
  let remoteSchedules: ScheduleRecord[] = [];
  let remoteMessages: PendingMessage[] = [];
  const getRes = await fetch(endpoint, { headers, credentials: "same-origin" });
  if (getRes.ok) {
    const data = (await getRes.json()) as { iv: string; ciphertext: string };
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unb64(data.iv) }, key, unb64(data.ciphertext),
    );
    const parsed = JSON.parse(new TextDecoder().decode(plain)) as { records?: unknown[]; schedules?: unknown[]; messages?: PendingMessage[] };
    remoteMessages = (parsed.messages ?? []).filter((m) => m && typeof m.text === "string");
    remote = (parsed.records ?? []).filter(isRecord);
    remoteSchedules = (parsed.schedules ?? []).filter(isSchedule);
  } else if (getRes.status === 401) {
    throw new Error("That sync code does not match this cloud memory. Check the code and try again.");
  } else if (getRes.status !== 404) {
    throw new Error(`Cloud memory answered HTTP ${getRes.status}. Your local memory is safe.`);
  }
  const merged = mergeRecords(state.records, remote);
  const mergedSchedules = mergeSchedules(state.schedules, remoteSchedules);
  const mergedMessages = [...state.messages, ...remoteMessages]
    .filter((m, i, all) => all.findIndex((x) => x.id === m.id) === i)
    .sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, key,
    new TextEncoder().encode(JSON.stringify({ records: merged, schedules: mergedSchedules, messages: mergedMessages })),
  );
  const putRes = await fetch(endpoint, {
    method: "PUT", credentials: "same-origin",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ iv: b64(iv), ciphertext: b64(new Uint8Array(cipher)) }),
  });
  if (!putRes.ok) throw new Error(`Cloud save answered HTTP ${putRes.status}. Your local memory is safe.`);
  const next: MemoryState = {
    records: merged,
    schedules: mergedSchedules,
    messages: mergedMessages,
    settings: {
      ...state.settings, cloudEnabled: true, pendingSync: false, lastSyncAt: Date.now(),
    },
  };
  await persist(next);
  return {
    state: next,
    pulled: remote.filter((r) => !r.deleted).length,
    pushed: true,
    message: "Memory synced with your Vercel cloud, encrypted.",
  };
}

/** Delete the cloud copy (local memory stays). Used by forget-cloud + tests. */
export async function deleteCloudMemory(secret: string, opts: { github?: boolean } = {}): Promise<void> {
  const { vault, auth } = await cloudKeys(normalizeSyncCode(secret));
  const endpoint = opts.github ? "/api/memory?mode=github" : `/api/memory?vault=${vault}`;
  const res = await fetch(endpoint, {
    method: "DELETE", headers: { "x-starfall-auth": auth }, credentials: "same-origin",
  });
  if (!res.ok && res.status !== 404) throw new Error(`Cloud delete answered HTTP ${res.status}.`);
}

export function mergeSchedules(local: ScheduleRecord[], remote: ScheduleRecord[]): ScheduleRecord[] {
  const byId = new Map<string, ScheduleRecord>();
  for (const r of [...local, ...remote]) {
    const existing = byId.get(r.id);
    if (!existing || r.updatedAt >= existing.updatedAt) byId.set(r.id, r);
  }
  return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 200);
}

export async function saveSchedules(schedules: ScheduleRecord[]): Promise<MemoryState> {
  const state = await loadMemory();
  const next = { ...state, schedules };
  await persist(next);
  return next;
}

/** Vault + auth for the 24/7 automation profile (same sync-code identity). */
export async function automationIdentity(
  secret: string, github: boolean,
): Promise<{ endpoint: string; headers: Record<string, string> }> {
  const { vault, auth } = await cloudKeys(normalizeSyncCode(secret));
  return {
    endpoint: github ? "/api/automation?mode=github" : `/api/automation?vault=${vault}`,
    headers: { "x-starfall-auth": auth },
  };
}
