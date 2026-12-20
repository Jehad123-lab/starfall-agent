// Starfall intent core — pure, testable safety + argument logic.
//
// One place decides, for every MCP tool on every lane (client dispatcher,
// cloud cron, demo): what scope a tool is, whether it may auto-run, and
// whether its arguments are actually filled and valid. Rules Jehad set:
// everything intentional, nothing guessed.
//   - Only clearly read-only tools auto-run. Unknown or mutating tools
//     (execute/run/shell/write/click/send/delete/…) need a spoken yes.
//   - Required arguments are filled only from values the person actually
//     gave (Live args_json, quoted text, explicit numbers/enums) or schema
//     defaults. Missing/invalid required args ask — never execute as {}.
//   - Broad forget never bulk-deletes: one clear match deletes one,
//     anything else confirms first with the list.
export type McpScope = "read" | "click" | "type" | "send" | "delete" | "execute";

export interface ToolAnnotations {
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface ToolClass {
  scope: McpScope;
  readOnly: boolean;
  requiresConfirm: boolean;
}

/** Cloud lane already gated safeToProceed < 0.6; client now matches. */
export const SAFE_TO_PROCEED_MIN = 0.6;
/** Below this Decision confidence, ask instead of acting (Gemini lane). */
export const CONFIDENCE_MIN = 0.4;
/** A parked confirm/clarification dies after this long. */
export const PENDING_TTL_MS = 120_000;

const tokens = (name: string): string[] =>
  name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase()
    .split(/[^a-z0-9]+/).filter(Boolean);

const READ_VERBS = new Set([
  "get", "list", "read", "search", "fetch", "view", "check", "show",
  "describe", "find", "lookup", "query", "inspect", "status", "count",
  "recall", "peek", "observe", "screenshot", "capture", "see", "look",
]);
const DELETE_VERBS = new Set([
  "delete", "remove", "wipe", "erase", "drop", "kill", "uninstall",
  "purge", "destroy", "format", "clear", "forget", "revoke",
]);
const SEND_VERBS = new Set([
  "send", "post", "publish", "submit", "pay", "buy", "transfer", "share",
  "upload", "invite", "email", "reply", "forward", "order", "book",
]);
const EXECUTE_VERBS = new Set([
  "execute", "exec", "run", "shell", "eval", "command", "script",
  "terminal", "spawn", "invoke", "launch_process",
]);
const TYPE_VERBS = new Set([
  "type", "write", "input", "fill", "paste", "edit", "create", "save",
  "set", "add", "update", "move", "rename", "copy", "insert", "append",
  "store", "remember", "schedule",
]);
const CLICK_VERBS = new Set([
  "click", "tap", "press", "scroll", "swipe", "open", "launch",
  "navigate", "back", "home", "drag", "select", "toggle", "focus",
  "call", "play", "pause", "stop", "start", "close", "switch",
]);

/**
 * Classify a tool by MCP annotations first, then by name verbs.
 * Default is confirm-required: an unrecognised name is treated as
 * execute-scope (the user must enable that scope AND say yes).
 */
export function classifyTool(name: string, annotations?: ToolAnnotations): ToolClass {
  const t = tokens(name);
  const has = (set: Set<string>) => t.some((x) => set.has(x));
  let scope: McpScope;
  if (has(DELETE_VERBS)) scope = "delete";
  else if (has(EXECUTE_VERBS) || t.includes("shell") || t.includes("command")) scope = "execute";
  else if (has(SEND_VERBS)) scope = "send";
  // A leading read verb wins over click nouns (get_call_log), never over
  // delete/execute/send above or a write verb (read_and_write).
  else if (t.length && READ_VERBS.has(t[0]) && !has(TYPE_VERBS)) scope = "read";
  else if (has(TYPE_VERBS)) scope = "type";
  else if (has(CLICK_VERBS)) scope = "click";
  else if (has(READ_VERBS)) scope = "read"; // memory_read, battery_status_check
  else scope = "execute"; // unknown: safest bucket, scope-gated + confirm

  if (annotations?.destructiveHint) {
    return { scope: scope === "read" ? "delete" : scope, readOnly: false, requiresConfirm: true };
  }
  // readOnlyHint wins over an unknown/click/type name, never over a name
  // that plainly says delete/send/execute (hints are untrusted).
  if (annotations?.readOnlyHint && !has(DELETE_VERBS) && !has(SEND_VERBS) && !has(EXECUTE_VERBS)) {
    return { scope: "read", readOnly: true, requiresConfirm: false };
  }
  const readOnly = scope === "read";
  return { scope, readOnly, requiresConfirm: !readOnly };
}

/* ---------------- argument filling + validation ---------------- */

type JsonSchema = Record<string, unknown>;
const propsOf = (schema: JsonSchema): Record<string, JsonSchema> =>
  (schema?.properties && typeof schema.properties === "object")
    ? schema.properties as Record<string, JsonSchema> : {};
const requiredOf = (schema: JsonSchema): string[] =>
  Array.isArray(schema?.required) ? schema.required.filter((x): x is string => typeof x === "string") : [];

export interface ArgsResult {
  ok: boolean;
  args: Record<string, unknown>;
  missing: string[];
  errors: string[];
}

function coerce(value: unknown, prop: JsonSchema): { ok: boolean; value: unknown } {
  const type = typeof prop.type === "string" ? prop.type : undefined;
  if (Array.isArray(prop.enum)) {
    return prop.enum.includes(value) ? { ok: true, value } : { ok: false, value };
  }
  switch (type) {
    case "string":
      return typeof value === "string" && value.length > 0
        ? { ok: true, value } : { ok: false, value };
    case "integer": {
      const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
      return typeof n === "number" && Number.isInteger(n) ? { ok: true, value: n } : { ok: false, value };
    }
    case "number": {
      const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
      return typeof n === "number" && Number.isFinite(n) ? { ok: true, value: n } : { ok: false, value };
    }
    case "boolean":
      if (typeof value === "boolean") return { ok: true, value };
      if (value === "true") return { ok: true, value: true };
      if (value === "false") return { ok: true, value: false };
      return { ok: false, value };
    case "array":
      return Array.isArray(value) ? { ok: true, value } : { ok: false, value };
    case "object":
      return value && typeof value === "object" && !Array.isArray(value)
        ? { ok: true, value } : { ok: false, value };
    default:
      return { ok: value !== undefined && value !== null, value };
  }
}

/** Validate (and safely coerce) args against the tool's inputSchema. */
export function validateToolArgs(
  schema: JsonSchema, input: Record<string, unknown>,
): ArgsResult {
  const props = propsOf(schema ?? {});
  const required = requiredOf(schema ?? {});
  const args: Record<string, unknown> = {};
  const errors: string[] = [];
  for (const [key, value] of Object.entries(input ?? {})) {
    if (value === undefined || value === null || value === "") continue;
    const prop = props[key];
    if (!prop) {
      if (schema?.additionalProperties === false) errors.push(`unknown argument: ${key}`);
      else args[key] = value;
      continue;
    }
    const r = coerce(value, prop);
    if (r.ok) args[key] = r.value;
    else errors.push(`invalid ${key}: expected ${String(prop.type ?? "valid value")}`);
  }
  const missing = required.filter((k) => !(k in args) && !errors.some((e) => e.includes(k)));
  return { ok: missing.length === 0 && errors.length === 0, args, missing, errors };
}

const STRING_KEYS = ["text", "message", "query", "content", "input", "note", "value", "name", "title", "search"];
const APP_KEYS = ["app", "app_name", "appname", "package", "package_name", "application"];

/**
 * Fill args from what the person actually said. Conservative on purpose:
 * quoted text, explicit coordinates/numbers, an enum word they used,
 * "open <App>", schema defaults. Anything else stays missing and the
 * caller asks — a guessed argument is worse than a question.
 */
export function fillToolArgs(
  schema: JsonSchema,
  provided: Record<string, unknown>,
  intentText: string,
): ArgsResult {
  const props = propsOf(schema ?? {});
  const required = requiredOf(schema ?? {});
  const args: Record<string, unknown> = { ...(provided ?? {}) };
  const text = intentText ?? "";

  for (const key of required) {
    if (args[key] !== undefined && args[key] !== "") continue;
    const prop = props[key] ?? {};
    if (prop.default !== undefined) { args[key] = prop.default; continue; }
    const lower = key.toLowerCase();
    // enum: only a value the person actually said
    if (Array.isArray(prop.enum)) {
      const hit = prop.enum.find((v) =>
        typeof v === "string" && new RegExp(`\\b${v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text));
      if (hit !== undefined) args[key] = hit;
      continue;
    }
    if (prop.type === "string") {
      const quoted = text.match(/["“]([^"”]{1,500})["”]/)?.[1]
        ?? text.match(/'([^']{1,500})'/)?.[1];
      if (quoted && STRING_KEYS.some((k) => lower.includes(k))) { args[key] = quoted; continue; }
      if (APP_KEYS.includes(lower)) {
        const app = text.match(/\bopen\s+([A-Za-z][A-Za-z0-9 .+-]{0,40}?)(?:\s+on\s+(?:my\s+)?(?:phone|device))?[.!?]*$/i)?.[1]?.trim();
        if (app) { args[key] = app; continue; }
      }
      if (quoted && required.filter((k) => props[k]?.type === "string").length === 1) {
        args[key] = quoted;
      }
      continue;
    }
    if (prop.type === "integer" || prop.type === "number") {
      // named: x=120 / x 120 ; coordinates: "tap 120 340" fills x then y
      const named = text.match(new RegExp(`\\b${lower}\\s*[:=]?\\s*(-?\\d+(?:\\.\\d+)?)`, "i"))?.[1];
      if (named !== undefined) { args[key] = Number(named); continue; }
      const nums = [...text.matchAll(/-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
      const numericRequired = required.filter((k) =>
        props[k]?.type === "integer" || props[k]?.type === "number");
      const idx = numericRequired.indexOf(key);
      if (nums.length >= numericRequired.length && idx >= 0) args[key] = nums[idx];
      continue;
    }
    if (prop.type === "boolean") {
      if (/\b(turn on|enable|yes|true)\b/i.test(text) && !/\b(turn off|disable|no|false)\b/i.test(text)) args[key] = true;
      else if (/\b(turn off|disable|false)\b/i.test(text)) args[key] = false;
    }
  }
  return validateToolArgs(schema ?? {}, args);
}

/** Compact "x*:integer, y*:integer, mode:enum(silent|loud)" for prompts. */
export function schemaSummary(schema: JsonSchema): string {
  const props = propsOf(schema ?? {});
  const required = new Set(requiredOf(schema ?? {}));
  const parts = Object.entries(props).slice(0, 12).map(([key, prop]) => {
    const type = Array.isArray(prop.enum)
      ? `enum(${prop.enum.slice(0, 6).join("|")})`
      : String(prop.type ?? "any");
    return `${key}${required.has(key) ? "*" : ""}:${type}`;
  });
  return parts.length ? `args {${parts.join(", ")}} (* = required)` : "no args";
}

/* ---------------- forget planning ---------------- */

export interface ForgetTarget { id: string; text: string }
export interface ForgetPlan {
  action: "none" | "delete" | "confirm";
  targets: ForgetTarget[];
  reason: string;
}

const FORGET_FILLER = new Set([
  "forget", "that", "this", "it", "please", "memory", "memories",
  "remember", "the", "a", "an", "about", "of", "my",
]);

/**
 * Decide a forget safely. Broad words ("forget that") or several matches
 * always confirm with the list first; only one match that the person's
 * own words actually point at deletes immediately (exactly one).
 */
export function planForget(query: string, matches: ForgetTarget[]): ForgetPlan {
  const targets = matches.slice(0, 20);
  if (!targets.length) return { action: "none", targets: [], reason: "nothing matched" };
  const content = (query ?? "").toLowerCase()
    .split(/[^a-z0-9\u0980-\u09FF]+/)
    .filter((w) => w.length > 2 && !FORGET_FILLER.has(w));
  if (!content.length) {
    return { action: "confirm", targets, reason: "broad forget — confirm which memories" };
  }
  if (targets.length > 1) {
    return { action: "confirm", targets, reason: `${targets.length} memories match — confirm first` };
  }
  const hit = content.some((w) => targets[0].text.toLowerCase().includes(w));
  return hit
    ? { action: "delete", targets, reason: "one clear match" }
    : { action: "confirm", targets, reason: "match is not clearly what was meant" };
}

/**
 * "Forget that" with no keyword match still means something: the last
 * thing saved. Offer exactly that one for confirm — never delete it
 * silently, never pretend nothing matched.
 */
export function planForgetWithRecent(
  query: string, matches: ForgetTarget[], recent: ForgetTarget | null,
): ForgetPlan {
  const plan = planForget(query, matches);
  if (plan.action !== "none" || !recent) return plan;
  const content = (query ?? "").toLowerCase()
    .split(/[^a-z0-9\u0980-\u09FF]+/)
    .filter((w) => w.length > 2 && !FORGET_FILLER.has(w));
  if (content.length) return plan; // specific words, no match: honest none
  return { action: "confirm", targets: [recent], reason: "broad forget — confirm the most recent memory" };
}
