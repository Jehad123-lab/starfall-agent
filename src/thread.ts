// Starfall persistent chat thread — per account, Vercel-backed.
//
// The thread lives in the signed-in GitHub account's Vercel vault
// (api/_account.ts, AES-GCM encrypted at rest, same payload as memory/
// schedules/connectors) and auto-syncs through the existing auto-sync
// engine — nobody taps Sync. This device keeps a local cache keyed by
// account login so reload paints the thread instantly and accounts
// never see each other's chats; guests get their own local slot that
// is adopted into the account at sign-in.
//
// Merge is last-write-wins per message id with tombstones, so New chat
// (a clear marker) empties the thread on every device, including
// messages this device had never seen. Secret-looking text is refused
// at the door: it becomes an empty tombstone, never stored or synced.
// Attachment file contents/preview URLs never persist — meta only.
import type { AttachmentKind } from "./attachments";

/** Deterministic last-write-wins (same rule as auto-sync winsOver). */
function winsOver(
  a: { updatedAt: number; deviceId?: string },
  b: { updatedAt: number; deviceId?: string },
): boolean {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt;
  return (a.deviceId ?? "") >= (b.deviceId ?? "");
}

export interface ThreadAttachment {
  name: string;
  size: number;
  kind: AttachmentKind;
  note?: string;
}

export interface ThreadMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  createdAt: number;
  updatedAt: number;
  deviceId?: string;
  /** Tombstone: cleared here, so sync clears it everywhere. */
  deleted?: boolean;
  attachments?: ThreadAttachment[];
}

export const MAX_THREAD_MESSAGES = 200;
export const MAX_THREAD_TEXT = 4000;
/** Whole-thread char budget so the account payload stays well under caps. */
export const MAX_THREAD_CHARS = 120_000;
export const CLEAR_MARKER_PREFIX = "thread-clear:";

const SECRET_RE = /\b(api[_ -]?key|password|passwd|secret|token|otp|one[- ]time code|verification code|pin code|private key|seed phrase|recovery code)\b|\b(sk-|AIza|ghp_|github_pat_|xox[bap]-|AKIA)[A-Za-z0-9_-]{8,}|\bbearer\s+[A-Za-z0-9._-]{12,}/i;

/** Local cache slot per account — accounts never share a thread. */
export function threadStorageKey(accountKey: string): string {
  const clean = (accountKey || "guest").toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 64);
  return `starfall.thread.v1.${clean || "guest"}`;
}

export function newThreadMessageId(): string {
  return `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/** New-chat marker: hides every message created at/before `now`. */
export function clearThreadMarker(
  accountKey: string, now = Date.now(), deviceId = "",
): ThreadMessage {
  return {
    id: `${CLEAR_MARKER_PREFIX}${accountKey || "guest"}`,
    role: "assistant", text: "", createdAt: now, updatedAt: now,
    deviceId, deleted: true,
  };
}

function sanitizeAttachment(raw: unknown): ThreadAttachment | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  const kind = a.kind;
  if (kind !== "image" && kind !== "text" && kind !== "audio" && kind !== "doc") return null;
  return {
    name: String(a.name ?? "file").slice(0, 200),
    size: Math.max(0, Number(a.size ?? 0) || 0),
    kind,
    ...(typeof a.note === "string" && a.note ? { note: a.note.slice(0, 300) } : {}),
  };
}

export function sanitizeThreadMessage(raw: unknown): ThreadMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  const id = typeof m.id === "string" ? m.id.slice(0, 100) : "";
  if (!id) return null;
  const createdAt = Number(m.createdAt ?? 0) || 0;
  const updatedAt = Number(m.updatedAt ?? createdAt) || createdAt;
  const rawText = typeof m.text === "string" ? m.text : "";
  // Secrets never persist: the message becomes an empty tombstone so a
  // synced copy can never resurrect it either.
  const deleted = Boolean(m.deleted) || SECRET_RE.test(rawText);
  const attachments = deleted || !Array.isArray(m.attachments)
    ? undefined
    : m.attachments.map(sanitizeAttachment).filter((a): a is ThreadAttachment => Boolean(a)).slice(0, 5);
  return {
    id,
    role: m.role === "assistant" ? "assistant" : "user",
    text: deleted ? "" : rawText.slice(0, MAX_THREAD_TEXT),
    createdAt, updatedAt,
    ...(typeof m.deviceId === "string" && m.deviceId ? { deviceId: m.deviceId.slice(0, 80) } : {}),
    ...(deleted ? { deleted: true } : {}),
    ...(attachments && attachments.length ? { attachments } : {}),
  };
}

/** Dedupe by id (last-write-wins), cap count + chars, chronological. */
export function sanitizeThread(list: unknown): ThreadMessage[] {
  const byId = new Map<string, ThreadMessage>();
  for (const raw of Array.isArray(list) ? list : []) {
    const m = sanitizeThreadMessage(raw);
    if (!m) continue;
    const existing = byId.get(m.id);
    if (!existing || winsOver(m, existing)) byId.set(m.id, m);
  }
  const sorted = [...byId.values()].sort(
    (a, b) => a.createdAt - b.createdAt || a.updatedAt - b.updatedAt,
  );
  // Keep the newest within budget; clear markers always survive so a
  // cleared thread can never resurrect from an old device copy.
  const kept: ThreadMessage[] = [];
  let chars = 0;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const m = sorted[i];
    const isMarker = m.id.startsWith(CLEAR_MARKER_PREFIX);
    if (!isMarker && (kept.length >= MAX_THREAD_MESSAGES || chars + m.text.length > MAX_THREAD_CHARS)) {
      continue;
    }
    kept.push(m);
    chars += m.text.length;
  }
  return kept.reverse();
}

/** Cross-device merge: union by id, last-write-wins, tombstones in. */
export function mergeThreadMessages(
  local: ThreadMessage[], remote: ThreadMessage[],
): ThreadMessage[] {
  return sanitizeThread([...local, ...remote]);
}

/** What the person sees: live messages after the latest clear marker. */
export function visibleThreadMessages(all: ThreadMessage[]): ThreadMessage[] {
  const clearedAt = all
    .filter((m) => m.id.startsWith(CLEAR_MARKER_PREFIX))
    .reduce((max, m) => Math.max(max, m.updatedAt), 0);
  return all.filter(
    (m) => !m.deleted && !m.id.startsWith(CLEAR_MARKER_PREFIX) && m.createdAt > clearedAt,
  );
}

export function serializeThread(messages: ThreadMessage[]): string {
  return JSON.stringify({ version: 1, messages: sanitizeThread(messages) });
}

export function parseThreadState(raw: string | null): ThreadMessage[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { messages?: unknown };
    return sanitizeThread(Array.isArray(parsed) ? parsed : parsed.messages);
  } catch { return []; }
}

/** Stable signature for change detection (sync loop guard). */
export function threadSignature(messages: ThreadMessage[]): string {
  return sanitizeThread(messages)
    .map((m) => `${m.id}:${m.updatedAt}:${m.deleted ? 1 : 0}:${m.text.length}`)
    .join("|");
}
