// Starfall per-account cloud vault — GitHub OAuth identity, default-on.
//
// Every GitHub account gets, automatically on first login:
//   - persistent cloud memory (ON by default, opt-out toggle)
//   - 24/7 scheduling/automation profile (ON by default, opt-out toggle)
// No sync code is required for OAuth users. The account payload is
// AES-GCM encrypted at rest in the private Vercel Blob store with a key
// derived from AUTH_SECRET. Honest trade-off, said plainly in the UI:
// this is server-side encryption, NOT end-to-end — the Starfall server
// can decrypt it to sync devices and run 24/7 schedules. The optional
// sync code remains an extra end-to-end encrypted copy only the user's
// devices can read. Nothing plain is logged; accounts are isolated by
// GitHub account id (vault name is a hash of it, never the raw id).
import { del, get, put } from "@vercel/blob";
import { sha256Hex } from "./_auth.js";
import {
  decryptSecret, encryptSecret, readProfile, writeProfile,
  type CloudProfile, type CloudSchedule,
} from "./_cloud.js";

export interface AccountSettings {
  memoryEnabled: boolean;
  scheduling24Enabled: boolean;
  schedulesPaused: boolean;
  timezone: string;
  quietStart: string; // "21:30"
  quietEnd: string; // "06:30"
}

export interface AccountData {
  version: 1;
  provisionedAt: number;
  updatedAt: number;
  settings: AccountSettings;
  records: Record<string, unknown>[];
  schedules: Record<string, unknown>[];
  messages: { id: string; text: string; createdAt: number }[];
}

export const ACCOUNT_DEFAULTS: AccountSettings = {
  memoryEnabled: true,
  scheduling24Enabled: true,
  schedulesPaused: false,
  timezone: "Asia/Dhaka",
  quietStart: "21:30",
  quietEnd: "06:30",
};

export async function accountVault(sub: string): Promise<string> {
  return (await sha256Hex(`starfall-account:github:${sub}`)).slice(0, 40);
}
/** Automation profile vault for a GitHub account (same derivation as resolveVault). */
export async function automationVault(sub: string): Promise<{ vault: string; authHash: string }> {
  return {
    vault: (await sha256Hex(`starfall-vault:github:${sub}`)).slice(0, 40),
    authHash: await sha256Hex(await sha256Hex(`starfall-auth:github:${sub}`)),
  };
}

export function defaultAccount(now = Date.now()): AccountData {
  return {
    version: 1, provisionedAt: now, updatedAt: now,
    settings: { ...ACCOUNT_DEFAULTS }, records: [], schedules: [], messages: [],
  };
}

export async function readAccount(sub: string): Promise<AccountData | null> {
  try {
    const vault = await accountVault(sub);
    const result = await get(`accounts/${vault}.json`, { access: "private" });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    const stored = JSON.parse(await new Response(result.stream).text()) as { enc?: string };
    if (!stored.enc) return null;
    const plain = await decryptSecret(stored.enc);
    if (!plain) return null;
    const parsed = JSON.parse(plain) as AccountData;
    return {
      ...defaultAccount(parsed.provisionedAt ?? Date.now()),
      ...parsed,
      settings: { ...ACCOUNT_DEFAULTS, ...(parsed.settings ?? {}) },
      records: Array.isArray(parsed.records) ? parsed.records : [],
      schedules: Array.isArray(parsed.schedules) ? parsed.schedules : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
    };
  } catch { return null; }
}

export async function writeAccount(sub: string, data: AccountData): Promise<AccountData> {
  data.updatedAt = Date.now();
  data.records = data.records.slice(0, 500);
  data.schedules = data.schedules.slice(0, 200);
  data.messages = data.messages.slice(0, 50);
  const vault = await accountVault(sub);
  const enc = await encryptSecret(JSON.stringify(data));
  await put(`accounts/${vault}.json`, JSON.stringify({ enc, updatedAt: data.updatedAt, version: 1 }), {
    access: "private", allowOverwrite: true, addRandomSuffix: false,
    contentType: "application/json", cacheControlMaxAge: 0,
  });
  return data;
}

export async function deleteAccount(sub: string): Promise<void> {
  const vault = await accountVault(sub);
  await del(`accounts/${vault}.json`).catch(() => undefined);
  const auto = await automationVault(sub);
  await del(`automation/${auto.vault}.json`).catch(() => undefined);
}

/** Schedules are 24/7-cloud by default; only an explicit cloud:false opts out. */
export function asCloudSchedules(schedules: Record<string, unknown>[]): CloudSchedule[] {
  return schedules.slice(0, 200).map((s) => ({
    ...(s as unknown as CloudSchedule),
    cloud: (s as { cloud?: boolean }).cloud !== false,
  }));
}

/**
 * Keep the 24/7 executor profile in step with the account vault, so the
 * cron runs this account's schedules/events even if the PWA never opens
 * again. Preserves paired servers, push, key vault, history and queue.
 */
export async function syncAutomationFromAccount(sub: string, account: AccountData): Promise<CloudProfile> {
  const { vault, authHash } = await automationVault(sub);
  const existing = await readProfile(vault);
  const profile: CloudProfile = {
    authHash,
    enabled: account.settings.scheduling24Enabled,
    pauseAll: account.settings.schedulesPaused,
    timezone: account.settings.timezone || "Asia/Dhaka",
    schedules: asCloudSchedules(account.schedules),
    servers: existing?.servers ?? [],
    pushSubscription: existing?.pushSubscription ?? null,
    byokEnc: existing?.byokEnc ?? null,
    history: existing?.history ?? [],
    runs: existing?.runs ?? {},
    confirmQueue: existing?.confirmQueue ?? [],
    updatedAt: Date.now(),
  };
  await writeProfile(vault, profile);
  return profile;
}

/** Auto-provision on login: memory + 24/7 scheduling ON by default. */
export async function ensureAccount(sub: string): Promise<{ account: AccountData; created: boolean }> {
  const existing = await readAccount(sub);
  if (existing) {
    // Executor profile may predate the account vault; keep it in step,
    // but never override an explicit scheduling opt-out stored here.
    const { vault } = await automationVault(sub);
    if (!(await readProfile(vault))) await syncAutomationFromAccount(sub, existing);
    return { account: existing, created: false };
  }
  const account = await writeAccount(sub, defaultAccount());
  await syncAutomationFromAccount(sub, account);
  return { account, created: true };
}

const SECRET_RE = /\b(api[_ -]?key|password|passwd|secret|token|otp|one[- ]time code|verification code|pin code|private key|seed phrase|recovery code)\b|\b(sk-|AIza|ghp_|github_pat_|xox[bap]-|AKIA)[A-Za-z0-9_-]{8,}|\bbearer\s+[A-Za-z0-9._-]{12,}/i;

/** Validate + cap an account payload from the client. Secrets refused. */
export function sanitizeAccountInput(
  body: Record<string, unknown>, base: AccountData,
): AccountData {
  const settingsIn = (body.settings ?? {}) as Record<string, unknown>;
  const settings: AccountSettings = {
    memoryEnabled: typeof settingsIn.memoryEnabled === "boolean"
      ? settingsIn.memoryEnabled : base.settings.memoryEnabled,
    scheduling24Enabled: typeof settingsIn.scheduling24Enabled === "boolean"
      ? settingsIn.scheduling24Enabled : base.settings.scheduling24Enabled,
    schedulesPaused: typeof settingsIn.schedulesPaused === "boolean"
      ? settingsIn.schedulesPaused : base.settings.schedulesPaused,
    timezone: String(settingsIn.timezone ?? base.settings.timezone).slice(0, 60) || "Asia/Dhaka",
    quietStart: /^\d{2}:\d{2}$/.test(String(settingsIn.quietStart ?? ""))
      ? String(settingsIn.quietStart) : base.settings.quietStart,
    quietEnd: /^\d{2}:\d{2}$/.test(String(settingsIn.quietEnd ?? ""))
      ? String(settingsIn.quietEnd) : base.settings.quietEnd,
  };
  const records = (Array.isArray(body.records) ? body.records : base.records)
    .filter((r): r is Record<string, unknown> => Boolean(r) && typeof r === "object"
      && typeof (r as Record<string, unknown>).id === "string"
      && typeof (r as Record<string, unknown>).text === "string"
      && !SECRET_RE.test(String((r as Record<string, unknown>).text)))
    .map((r) => ({ ...r, text: String(r.text).slice(0, 500) }))
    .slice(0, 500);
  const schedules = (Array.isArray(body.schedules) ? body.schedules : base.schedules)
    .filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === "object"
      && typeof (s as Record<string, unknown>).id === "string"
      && typeof (s as Record<string, unknown>).title === "string")
    .map((s) => ({ ...s, cloud: (s as { cloud?: boolean }).cloud !== false }))
    .slice(0, 200);
  const messages = (Array.isArray(body.messages) ? body.messages : base.messages)
    .filter((m): m is AccountData["messages"][number] => Boolean(m)
      && typeof (m as { text?: unknown }).text === "string")
    .map((m) => ({ id: String(m.id ?? ""), text: String(m.text).slice(0, 500), createdAt: Number(m.createdAt ?? Date.now()) }))
    .slice(0, 50);
  return { ...base, settings, records, schedules, messages };
}
