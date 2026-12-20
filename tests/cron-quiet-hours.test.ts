import { test } from "node:test";
import assert from "node:assert/strict";
import { inQuietHours } from "../api/cron/run";

// Promised quiet hours: 21:30-06:30 in the profile timezone.
// Asia/Dhaka is UTC+6 year-round, so UTC = local - 6h.
const dhaka = (h: number, m: number) => new Date(Date.UTC(2026, 11, 21, h - 6, m));

test("quiet hours are 21:30-06:30, minute-accurate", () => {
  assert.equal(inQuietHours("Asia/Dhaka", dhaka(21, 29)), false);
  assert.equal(inQuietHours("Asia/Dhaka", dhaka(21, 30)), true);
  assert.equal(inQuietHours("Asia/Dhaka", dhaka(21, 45)), true);
  assert.equal(inQuietHours("Asia/Dhaka", dhaka(23, 59)), true);
  assert.equal(inQuietHours("Asia/Dhaka", dhaka(0, 30)), true);
  assert.equal(inQuietHours("Asia/Dhaka", dhaka(6, 29)), true);
  assert.equal(inQuietHours("Asia/Dhaka", dhaka(6, 30)), false);
  assert.equal(inQuietHours("Asia/Dhaka", dhaka(6, 45)), false);
  assert.equal(inQuietHours("Asia/Dhaka", dhaka(12, 0)), false);
});
