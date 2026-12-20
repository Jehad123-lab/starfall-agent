// Starfall scheduling — time/day/date + event triggers, humane and honest.
//
// Execution reality (said plainly in UI):
//  - PWA open/installed: local timers run schedules, notifications speak.
//  - PWA closed: browsers cannot run voice actions; Vercel Cron checks
//    the encrypted cloud store daily (Hobby limit) but cannot decrypt or
//    execute schedules — execution waits for the device. No fake background.
// Schedules live in the same encrypted memory state (local cache +
// Vercel cloud ciphertext), so they are portable across devices.
import { deviceId, type ScheduleRecord } from "./memory";

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

export const newScheduleId = () =>
  `sch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

export function deviceTimezone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Dhaka"; }
  catch { return "Asia/Dhaka"; }
}

function atTime(base: Date, hh: number, mm: number): Date {
  const d = new Date(base);
  d.setHours(hh, mm, 0, 0);
  return d;
}

/** Next run for a time schedule, in device local time. */
export function computeNextRun(s: ScheduleRecord, from = new Date()): number | null {
  if (s.kind !== "time" || s.deleted) return null;
  const [hh, mm] = s.time.split(":").map(Number);
  if (Number.isNaN(hh)) return null;
  if (s.recurrence === "once") {
    return s.onceAt && s.onceAt > from.getTime() ? s.onceAt : null;
  }
  for (let add = 0; add < 370; add++) {
    const candidate = atTime(new Date(from.getTime() + add * 86_400_000), hh, mm || 0);
    if (candidate.getTime() <= from.getTime()) continue;
    const day = candidate.getDay();
    if (s.recurrence === "daily") return candidate.getTime();
    if (s.recurrence === "weekdays" && day >= 1 && day <= 5) return candidate.getTime();
    if (s.recurrence === "weekly" && (s.days.length ? s.days : [from.getDay()]).includes(day)) {
      return candidate.getTime();
    }
    if (s.recurrence === "monthly" && candidate.getDate() === (s.days[0] ?? 1)) {
      return candidate.getTime();
    }
  }
  return null;
}

export function describeSchedule(s: ScheduleRecord): string {
  if (s.kind === "event") {
    return `When ${s.eventCondition || "the event happens"} — ${s.actionText}`;
  }
  const [hh, mm] = s.time.split(":").map(Number);
  const hour12 = ((hh + 11) % 12) + 1;
  const ampm = hh >= 12 ? "PM" : "AM";
  const clock = `${hour12}:${String(mm || 0).padStart(2, "0")} ${ampm}`;
  const when =
    s.recurrence === "once" && s.onceAt
      ? new Date(s.onceAt).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
      : s.recurrence === "daily" ? `Every day ${clock}`
      : s.recurrence === "weekdays" ? `Weekdays ${clock}`
      : s.recurrence === "weekly" ? `${s.days.map((d) => DAY_NAMES[d]).join(", ") || "Weekly"} ${clock}`
      : `Monthly on day ${s.days[0] ?? 1}, ${clock}`;
  return `${when} — ${s.actionText}`;
}

export interface ParsedSchedule {
  title: string;
  actionText: string;
  recurrence: ScheduleRecord["recurrence"];
  time: string;
  days: number[];
  onceAt: number | null;
}

/**
 * Parse plain scheduling words. Returns null when no time is found —
 * Starfall then asks one small question instead of guessing.
 */
export function parseScheduleWords(words: string, now = new Date()): ParsedSchedule | null {
  const text = words.trim();
  const lower = text.toLowerCase();
  const timeMatch = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/)
    ?? lower.match(/\bat\s+(\d{1,2}):(\d{2})\b/);
  let hh = 9;
  let mm = 0;
  if (timeMatch) {
    hh = Number(timeMatch[1]);
    mm = Number(timeMatch[2] ?? 0);
    const ampm = timeMatch[3];
    if (ampm === "pm" && hh < 12) hh += 12;
    if (ampm === "am" && hh === 12) hh = 0;
  }
  const time = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;

  // Action: after "remind me to", or the whole phrase minus schedule words.
  let action = text;
  const remind = text.match(/remind me(?: to)?\s+(.+)$/i);
  if (remind) action = remind[1];
  action = action
    .replace(/\b(every|each)\s+(weekday|weekdays|day|morning|evening|night|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi, "")
    .replace(/\b(tomorrow|today|tonight)\b/gi, "")
    .replace(/\bat\s+\d{1,2}(:\d{2})?\s*(am|pm)?\b/gi, "")
    .replace(/\b\d{1,2}(:\d{2})?\s*(am|pm)\b/gi, "")
    .replace(/\bon\s+\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi, "")
    .replace(/^(please\s+)?(schedule|remind me to|remind me)\s*/i, "")
    .replace(/\s+/g, " ").trim().replace(/[.!?]+$/, "");
  if (!action) action = "Reminder";
  const title = action.length > 60 ? `${action.slice(0, 57)}…` : action;

  // Explicit date: "25 Dec", "Dec 25", "2026-12-25"
  const dateA = lower.match(/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
  const dateB = lower.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})\b/);
  const iso = lower.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso || dateA || dateB) {
    let when: Date;
    if (iso) when = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]), hh, mm);
    else if (dateA) when = new Date(now.getFullYear(), MONTHS[dateA[2]], Number(dateA[1]), hh, mm);
    else when = new Date(now.getFullYear(), MONTHS[dateB![1]], Number(dateB![2]), hh, mm);
    if (when.getTime() <= now.getTime() && !iso) when.setFullYear(when.getFullYear() + 1);
    return { title, actionText: action, recurrence: "once", time, days: [], onceAt: when.getTime() };
  }
  if (/\btomorrow\b/.test(lower)) {
    const when = atTime(new Date(now.getTime() + 86_400_000), hh, mm);
    return { title, actionText: action, recurrence: "once", time, days: [], onceAt: when.getTime() };
  }
  if (/\b(weekdays?|every weekday)\b/.test(lower)) {
    return { title, actionText: action, recurrence: "weekdays", time, days: [1, 2, 3, 4, 5], onceAt: null };
  }
  const dayMatch = lower.match(/\bevery\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (dayMatch) {
    const day = DAY_NAMES.findIndex((d) => d.toLowerCase() === dayMatch[1]);
    return { title, actionText: action, recurrence: "weekly", time, days: [day], onceAt: null };
  }
  if (/\bevery\s+(day|morning|evening|night)\b|\bdaily\b/.test(lower)) {
    return { title, actionText: action, recurrence: "daily", time, days: [], onceAt: null };
  }
  if (/\bmonthly\b|\bevery month\b/.test(lower)) {
    const dayOfMonth = Number(lower.match(/\bon (?:the )?(\d{1,2})(?:st|nd|rd|th)?\b/)?.[1] ?? now.getDate());
    return { title, actionText: action, recurrence: "monthly", time, days: [Math.min(28, dayOfMonth)], onceAt: null };
  }
  if (timeMatch || /\b(today|tonight)\b/.test(lower)) {
    let when = atTime(now, hh, mm);
    if (when.getTime() <= now.getTime()) when = new Date(when.getTime() + 86_400_000);
    return { title, actionText: action, recurrence: "once", time, days: [], onceAt: when.getTime() };
  }
  return null;
}

export function makeSchedule(parsed: ParsedSchedule): ScheduleRecord {
  const now = Date.now();
  const base: ScheduleRecord = {
    id: newScheduleId(),
    title: parsed.title,
    actionText: parsed.actionText,
    kind: "time",
    recurrence: parsed.recurrence,
    time: parsed.time,
    days: parsed.days,
    onceAt: parsed.onceAt,
    timezone: deviceTimezone(),
    enabled: true,
    trusted: false,
    nextRunAt: null,
    lastRunAt: null,
    eventServerId: "",
    eventTool: "",
    eventCondition: "",
    pollMinutes: 15,
    createdAt: now,
    updatedAt: now,
    deviceId: deviceId(),
  };
  base.nextRunAt = computeNextRun(base);
  return base;
}

export function makeEventSchedule(input: {
  title: string; actionText: string; serverId: string; tool: string;
  condition: string; pollMinutes: number;
}): ScheduleRecord {
  const now = Date.now();
  return {
    id: newScheduleId(),
    title: input.title || input.actionText,
    actionText: input.actionText,
    kind: "event",
    recurrence: "once",
    time: "09:00",
    days: [],
    onceAt: null,
    timezone: deviceTimezone(),
    enabled: true,
    trusted: false,
    nextRunAt: null,
    lastRunAt: null,
    eventServerId: input.serverId,
    eventTool: input.tool,
    eventCondition: input.condition,
    pollMinutes: Math.max(5, input.pollMinutes || 15),
    createdAt: now,
    updatedAt: now,
    deviceId: deviceId(),
  };
}

/** Quiet hours 21:30–06:30 local: speak later, never wake the house. */
export function inQuietHours(date = new Date()): boolean {
  const mins = date.getHours() * 60 + date.getMinutes();
  return mins >= 21 * 60 + 30 || mins < 6 * 60 + 30;
}

/* ---- Upcoming runs: calendar projection, conflicts, summary ---- */

export interface ProjectedRun {
  scheduleId: string;
  title: string;
  actionText: string;
  at: number;
  recurrence: ScheduleRecord["recurrence"];
  /** Inside 21:30-06:30 quiet hours: speak later, never wake the house. */
  quietHours: boolean;
}

/**
 * Project every enabled time schedule into concrete runs over the next
 * `days` days, sorted. This is what a calendar/agenda view and a spoken
 * "what is coming up?" answer both need; today only the single next run
 * per schedule exists, so neither can be built honestly.
 * Event schedules are excluded (they fire on a condition, not a clock),
 * as are disabled/deleted ones. Capped so a daily routine cannot flood.
 */
export function projectRuns(
  schedules: ScheduleRecord[], from = new Date(), days = 30, cap = 500,
): ProjectedRun[] {
  const horizon = from.getTime() + Math.max(1, days) * 86_400_000;
  const runs: ProjectedRun[] = [];
  for (const s of schedules) {
    if (s.kind !== "time" || s.deleted || !s.enabled) continue;
    let cursor = new Date(from.getTime());
    for (let guard = 0; guard < cap; guard++) {
      const next = computeNextRun(s, cursor);
      if (next === null || next > horizon) break;
      runs.push({
        scheduleId: s.id, title: s.title, actionText: s.actionText, at: next,
        recurrence: s.recurrence, quietHours: inQuietHours(new Date(next)),
      });
      if (s.recurrence === "once") break;
      cursor = new Date(next + 1000);
    }
  }
  return runs.sort((a, b) => a.at - b.at).slice(0, cap);
}

export interface ScheduleConflict {
  /** Start of the crowded window (first run in it). */
  at: number;
  scheduleIds: string[];
  titles: string[];
}

/**
 * Distinct schedules landing within `windowMinutes` of each other will
 * speak over each other. Surface them so the person can spread routines
 * out instead of discovering it at 9am with two voices at once.
 */
export function findScheduleConflicts(runs: ProjectedRun[], windowMinutes = 5): ScheduleConflict[] {
  const windowMs = Math.max(0, windowMinutes) * 60_000;
  const sorted = [...runs].sort((a, b) => a.at - b.at);
  const conflicts: ScheduleConflict[] = [];
  let group: ProjectedRun[] = [];
  const flush = () => {
    const ids = [...new Set(group.map((r) => r.scheduleId))];
    if (ids.length > 1) {
      conflicts.push({
        at: group[0].at, scheduleIds: ids,
        titles: ids.map((id) => group.find((r) => r.scheduleId === id)!.title),
      });
    }
    group = [];
  };
  for (const run of sorted) {
    if (group.length && run.at - group[0].at > windowMs) flush();
    group.push(run);
  }
  flush();
  return conflicts;
}

export interface UpcomingSummary {
  today: number;
  tomorrow: number;
  next: ProjectedRun | null;
  quietHoursNext7Days: number;
}

/** Plain counts for the Talk page / spoken answer. Local calendar days. */
export function summarizeUpcoming(runs: ProjectedRun[], from = new Date()): UpcomingSummary {
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const todayStart = startOfDay(from);
  const tomorrowStart = todayStart + 86_400_000;
  const dayAfter = tomorrowStart + 86_400_000;
  const weekEnd = from.getTime() + 7 * 86_400_000;
  const future = runs.filter((r) => r.at > from.getTime()).sort((a, b) => a.at - b.at);
  return {
    today: future.filter((r) => r.at >= todayStart && r.at < tomorrowStart).length,
    tomorrow: future.filter((r) => r.at >= tomorrowStart && r.at < dayAfter).length,
    next: future[0] ?? null,
    quietHoursNext7Days: future.filter((r) => r.quietHours && r.at <= weekEnd).length,
  };
}
