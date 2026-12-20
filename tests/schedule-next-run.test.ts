// Must be set before any Date is constructed in this process.
process.env.TZ = "America/New_York";
import { test } from "node:test";
import assert from "node:assert/strict";
import { computeNextRun } from "../src/schedule";
import type { ScheduleRecord } from "../src/memory";

const daily = (time: string): ScheduleRecord => ({
  id: "sch_1", title: "Tea", actionText: "drink tea", kind: "time",
  recurrence: "daily", time, days: [], onceAt: null,
  timezone: "America/New_York", enabled: true, trusted: false,
  nextRunAt: null, lastRunAt: null, eventServerId: "", eventTool: "",
  eventCondition: "", pollMinutes: 15, createdAt: 0, updatedAt: 0,
} as ScheduleRecord);

test("daily schedule does not skip the spring-forward day", () => {
  // Sat 7 Mar 2026 23:30 EST; DST springs forward Sun 8 Mar (23-hour day).
  const from = new Date(2026, 2, 7, 23, 30);
  const next = computeNextRun(daily("09:00"), from);
  assert.ok(next);
  const d = new Date(next);
  assert.equal(d.getDate(), 8, `expected Sun 8 Mar, got ${d.toString()}`);
  assert.equal(d.getHours(), 9);
});

test("daily schedule across fall-back still lands next day 9am", () => {
  // Sat 31 Oct 2026 23:30 EDT; clocks fall back Sun 1 Nov (25-hour day).
  const from = new Date(2026, 9, 31, 23, 30);
  const next = computeNextRun(daily("09:00"), from);
  assert.ok(next);
  const d = new Date(next);
  assert.equal(d.getDate(), 1, `expected Sun 1 Nov, got ${d.toString()}`);
  assert.equal(d.getHours(), 9);
});

test("ordinary next-day daily still works", () => {
  const from = new Date(2026, 5, 15, 10, 0);
  const next = computeNextRun(daily("09:00"), from);
  assert.ok(next);
  assert.equal(new Date(next).getDate(), 16);
});

import { parseScheduleWords } from "../src/schedule";
test("'tomorrow' on spring-forward eve means Sunday, not Monday", () => {
  const now = new Date(2026, 2, 7, 23, 30);
  const parsed = parseScheduleWords("remind me to drink tea tomorrow at 9am", now);
  assert.ok(parsed?.onceAt);
  assert.equal(new Date(parsed.onceAt).getDate(), 8);
});
