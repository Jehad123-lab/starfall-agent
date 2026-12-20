import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeSchedules } from "../api/automation";

const valid = {
  id: "sch_1", title: "Tea", actionText: "remind me to drink tea",
  kind: "time", recurrence: "daily", time: "09:00", days: [],
  onceAt: null, timezone: "Asia/Dhaka", enabled: true, trusted: false,
  cloud: true, nextRunAt: 123, lastRunAt: null,
  eventServerId: "", eventTool: "", eventCondition: "",
  pollMinutes: 15, updatedAt: 100,
};

test("null/garbage schedule entries cannot poison the stored profile", () => {
  const out = sanitizeSchedules([null, "x", 42, [], valid]);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, "sch_1");
  // Cron/GET iterate these fields unguarded — they must be safe types.
  assert.equal(out[0].deleted, undefined);
  assert.equal(typeof out[0].actionText, "string");
});

test("fields are coerced to safe types and enums", () => {
  const out = sanitizeSchedules([{
    id: 7, actionText: null, kind: "bogus", recurrence: "hourly",
    time: 900, days: ["1", 2, 99, -1], onceAt: "soon",
    enabled: "yes", cloud: 1, nextRunAt: "later", pollMinutes: -5,
  }]);
  assert.equal(out.length, 1);
  const s = out[0];
  assert.equal(s.kind, "time");
  assert.equal(s.recurrence, "once");
  assert.equal(s.actionText, "");
  assert.deepEqual(s.days, [2]);
  assert.equal(s.onceAt, null);
  assert.equal(s.nextRunAt, null);
  assert.ok(s.pollMinutes >= 5);
});

test("non-array input and cap", () => {
  assert.deepEqual(sanitizeSchedules(null), []);
  assert.deepEqual(sanitizeSchedules("nope"), []);
  assert.equal(sanitizeSchedules(Array.from({ length: 300 }, () => valid)).length, 200);
});
