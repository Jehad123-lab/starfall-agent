import { test } from "node:test";
import assert from "node:assert/strict";
import { advance } from "../api/cron/run";
import type { CloudSchedule } from "../api/_cloud";

const sched = (recurrence: CloudSchedule["recurrence"], nextRunAt: number): CloudSchedule => ({
  id: "sch_test", title: "t", actionText: "remind me", kind: "time",
  recurrence, time: "09:00", days: [], onceAt: null, timezone: "UTC",
  enabled: true, trusted: false, cloud: true,
  nextRunAt, lastRunAt: null, eventServerId: "", eventTool: "",
  eventCondition: "", pollMinutes: 15, updatedAt: 0,
});

// Fri 18 Dec 2026 09:00 UTC; Sat 19, Sun 20, Mon 21.
const fri = Date.UTC(2026, 11, 18, 9, 0);

test("weekdays advance skips the weekend", () => {
  const next = advance(sched("weekdays", fri), fri);
  assert.equal(new Date(next!).toISOString(), "2026-12-21T09:00:00.000Z"); // Monday
});

test("monthly advance keeps the day of month", () => {
  const jan15 = Date.UTC(2027, 0, 15, 9, 0);
  const next = advance(sched("monthly", jan15), jan15);
  assert.equal(new Date(next!).toISOString(), "2027-02-15T09:00:00.000Z");
});

test("daily and weekly advance by their step, once does not repeat", () => {
  assert.equal(advance(sched("daily", fri), fri), fri + 86_400_000);
  assert.equal(advance(sched("weekly", fri), fri), fri + 7 * 86_400_000);
  assert.equal(advance(sched("once", fri), fri), null);
});

test("advance catches up past missed runs", () => {
  const next = advance(sched("daily", fri), fri + 3 * 86_400_000);
  assert.equal(next, fri + 4 * 86_400_000);
});
