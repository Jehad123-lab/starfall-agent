import { test } from "node:test";
import assert from "node:assert/strict";
import { findScheduleConflicts, projectRuns, summarizeUpcoming } from "../src/schedule";
import type { ScheduleRecord } from "../src/memory";

const sch = (over: Partial<ScheduleRecord>): ScheduleRecord => ({
  id: "s1", title: "Tea", actionText: "make tea", kind: "time", recurrence: "daily",
  time: "09:00", days: [], onceAt: null, timezone: "Asia/Dhaka", enabled: true,
  trusted: false, nextRunAt: null, lastRunAt: null, eventServerId: "", eventTool: "",
  eventCondition: "", pollMinutes: 15, createdAt: 1, updatedAt: 1, ...over,
});
const from = new Date(2026, 11, 21, 8, 0); // Mon 21 Dec 2026 08:00 local

test("projects a month of runs across recurrences, sorted, disabled/event/deleted excluded", () => {
  const runs = projectRuns([
    sch({ id: "daily" }),
    sch({ id: "weekdays", time: "10:00", recurrence: "weekdays" }),
    sch({ id: "once", time: "12:00", recurrence: "once", onceAt: new Date(2026, 11, 25, 12, 0).getTime() }),
    sch({ id: "off", enabled: false }),
    sch({ id: "ev", kind: "event", eventCondition: "mail" }),
    sch({ id: "gone", deleted: true }),
  ], from, 7);
  assert.ok(runs.length > 10);
  assert.ok(runs.every((r, i) => i === 0 || runs[i - 1].at <= r.at));
  assert.ok(!runs.some((r) => ["off", "ev", "gone"].includes(r.scheduleId)));
  assert.equal(runs.filter((r) => r.scheduleId === "once").length, 1);
  assert.ok(runs.every((r) => r.at > from.getTime() && r.at <= from.getTime() + 7 * 86400000));
  // Sat 26 + Sun 27 Dec: no weekday runs
  assert.ok(!runs.some((r) => r.scheduleId === "weekdays" && [0, 6].includes(new Date(r.at).getDay())));
});

test("quiet-hours runs are flagged, not dropped", () => {
  const runs = projectRuns([sch({ id: "night", time: "23:30" }), sch({ id: "day", time: "09:00" })], from, 2);
  assert.ok(runs.filter((r) => r.scheduleId === "night").every((r) => r.quietHours));
  assert.ok(runs.filter((r) => r.scheduleId === "day").every((r) => !r.quietHours));
});

test("conflicts group distinct schedules landing in the same window", () => {
  const runs = projectRuns([
    sch({ id: "a", time: "09:00" }), sch({ id: "b", time: "09:03" }), sch({ id: "c", time: "18:00" }),
  ], from, 3);
  const conflicts = findScheduleConflicts(runs, 5);
  assert.equal(conflicts.length, 3); // one per day
  assert.deepEqual(conflicts[0].scheduleIds.sort(), ["a", "b"]);
  assert.equal(findScheduleConflicts(runs, 1).length, 0);
});

test("summary answers today/tomorrow/next for the Talk page", () => {
  const runs = projectRuns([sch({ id: "a", time: "09:00" }), sch({ id: "b", time: "23:30" })], from, 7);
  const s = summarizeUpcoming(runs, from);
  assert.equal(s.today, 2);
  assert.equal(s.tomorrow, 2);
  assert.equal(s.next?.scheduleId, "a");
  assert.equal(s.quietHoursNext7Days, 7);
  assert.deepEqual(summarizeUpcoming([], from), { today: 0, tomorrow: 0, next: null, quietHoursNext7Days: 0 });
});
