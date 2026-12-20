import { test } from "node:test";
import assert from "node:assert/strict";
import { parseScheduleWords } from "../src/schedule";

const now = new Date(2026, 11, 21, 8, 0); // Mon 21 Dec 2026, 08:00 local

test("impossible clock times ask instead of rolling over", () => {
  assert.equal(parseScheduleWords("remind me to call mom at 25:99", now), null);
  assert.equal(parseScheduleWords("remind me to call mom at 13pm", now), null);
  assert.equal(parseScheduleWords("remind me to call mom at 9:60am", now), null);
  assert.equal(parseScheduleWords("remind me to call mom at 0pm", now), null);
});

test("impossible dates ask instead of rolling over", () => {
  assert.equal(parseScheduleWords("remind me to pay rent on 31 Feb at 9am", now), null);
  assert.equal(parseScheduleWords("remind me to pay rent on 2026-13-40 at 9am", now), null);
  assert.equal(parseScheduleWords("remind me to pay rent on Feb 30 at 9am", now), null);
});

test("valid times and dates still parse", () => {
  assert.equal(parseScheduleWords("remind me to call mom at 9pm", now)?.time, "21:00");
  assert.equal(parseScheduleWords("remind me to call mom at 12am", now)?.time, "00:00");
  assert.equal(parseScheduleWords("remind me to call mom at 12pm", now)?.time, "12:00");
  assert.equal(parseScheduleWords("remind me to call mom at 23:30", now)?.time, "23:30");
  const dated = parseScheduleWords("remind me to pay rent on 25 Dec at 9am", now);
  assert.equal(dated?.recurrence, "once");
  assert.equal(new Date(dated!.onceAt!).getDate(), 25);
  assert.equal(new Date(dated!.onceAt!).getMonth(), 11);
});
