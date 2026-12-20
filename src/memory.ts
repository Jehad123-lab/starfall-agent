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

/* ---- Memory review: duplicates, conflicts, stale, health ---- */

export type MemoryIssueType = "secret" | "conflict" | "duplicate" | "stale" | "low-confidence";

export interface MemoryIssue {
  type: MemoryIssueType;
  severity: "high" | "medium" | "low";
  recordIds: string[];
  /** Plain words for the person: what looks wrong, never a silent fix. */
  reason: string;
}

const REVIEW_STOP = new Set(["the", "a", "an", "in", "on", "at", "to", "of", "is", "are", "my", "i", "me"]);
const reviewTokens = (text: string): string[] =>
  text.toLowerCase().split(/[^a-z0-9\u0980-\u09FF]+/).filter((w) => w.length > 1 && !REVIEW_STOP.has(w));
const NEGATION = /\b(not|no|never|doesnt|doesn't|dont|don't|dislike|hate)\b/i;

/**
 * A review queue, not an auto-cleaner: memory is the person's, so Starfall
 * surfaces what looks duplicated, contradictory, stale, unsure or
 * secret-looking and lets them decide. Nothing here deletes or edits.
 * Local and deterministic — no model call, works offline, same answer
 * every time for the same records.
 */
export function reviewMemories(all: MemoryRecord[], now = Date.now()): MemoryIssue[] {
  const records = visibleRecords(all);
  const issues: MemoryIssue[] = [];
  for (const r of records) {
    if (looksSecret(r.text)) {
      issues.push({ type: "secret", severity: "high", recordIds: [r.id],
        reason: `"${r.text.slice(0, 60)}" looks like a secret. Secrets should never live in memory — forget it.` });
    } else if (r.confidence < 0.5) {
      issues.push({ type: "low-confidence", severity: "low", recordIds: [r.id],
        reason: `"${r.text.slice(0, 60)}" was saved unsure. Keep it or forget it?` });
    }
    if (r.kind === "episode" && now - r.updatedAt > 180 * 86_400_000) {
      issues.push({ type: "stale", severity: "low", recordIds: [r.id],
        reason: `"${r.text.slice(0, 60)}" is an old episode. Still worth remembering?` });
    }
  }
  for (let i = 0; i < records.length; i++) {
    for (let j = i + 1; j < records.length; j++) {
      const a = records[i], b = records[j];
      if (a.kind !== b.kind) continue;
      const ta = new Set(reviewTokens(a.text)), tb = new Set(reviewTokens(b.text));
      if (!ta.size || !tb.size) continue;
      const shared = [...ta].filter((w) => tb.has(w)).length;
      const jaccard = shared / new Set([...ta, ...tb]).size;
      const negated = NEGATION.test(a.text) !== NEGATION.test(b.text);
      // Same statement, one negated: "likes tea" vs "does not like tea"
      // (like/likes stemmed crudely so the pair still meets).
      const stem = (s: Set<string>) => new Set([...s].map((w) => w.replace(/s$/, "")));
      const sa = stem(ta), sb = stem(tb);
      const stemShared = [...sa].filter((w) => sb.has(w)).length;
      const stemJaccard = stemShared / new Set([...sa, ...sb]).size;
      if (negated && stemJaccard >= 0.4) {
        issues.push({ type: "conflict", severity: "medium", recordIds: [a.id, b.id],
          reason: `"${a.text}" and "${b.text}" seem to disagree. Which is true now?` });
        continue;
      }
      // Same opening, different value: "Lives in Dhaka" / "Lives in Khulna".
      const raw = (t: string) => t.toLowerCase().split(/[^a-z0-9\u0980-\u09FF]+/).filter(Boolean);
      const wa = raw(a.text), wb = raw(b.text);
      if (wa.length >= 2 && wb.length >= 2 && wa[0] === wb[0] && wa[1] === wb[1]
        && a.text.toLowerCase() !== b.text.toLowerCase() && jaccard < 0.8) {
        issues.push({ type: "conflict", severity: "medium", recordIds: [a.id, b.id],
          reason: `"${a.text}" and "${b.text}" seem to disagree. Which is true now?` });
        continue;
      }
      if (jaccard >= 0.75) {
        issues.push({ type: "duplicate", severity: "low", recordIds: [a.id, b.id],
          reason: `"${a.text}" and "${b.text}" say almost the same thing. Keep one?` });
      }
    }
  }
  const rank = { high: 0, medium: 1, low: 2 } as const;
  return issues.sort((x, y) => rank[x.severity] - rank[y.severity]);
}

export interface MemoryHealth {
  total: number;
  byKind: Record<MemoryKind, number>;
  needsReview: number;
  /** 100 = nothing to review; drops with the share of records flagged. */
  score: number;
}

/** Header numbers for the Memory page: how much, of what, how clean. */
export function memoryHealth(all: MemoryRecord[], now = Date.now()): MemoryHealth {
  const records = visibleRecords(all);
  const byKind = Object.fromEntries(MEMORY_KINDS.map((k) => [k.id, 0])) as Record<MemoryKind, number>;
  for (const r of records) byKind[r.kind] += 1;
  const issues = reviewMemories(records, now);
  const flagged = new Set(issues.flatMap((i) => i.recordIds)).size;
  return {
    total: records.length,
    byKind,
    needsReview: issues.length,
    score: records.length ? Math.round(100 * (1 - flagged / records.length)) : 100,
  };
}
