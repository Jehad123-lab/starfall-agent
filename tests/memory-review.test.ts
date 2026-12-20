import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryHealth, reviewMemories, type MemoryRecord } from "../src/memory";

const now = new Date(2026, 11, 21).getTime();
const rec = (over: Partial<MemoryRecord>): MemoryRecord => ({
  id: "m1", kind: "preference", text: "Likes tea", createdAt: now, updatedAt: now,
  source: "you said", confidence: 0.9, ...over,
});

test("near-duplicates are grouped for review, never auto-deleted", () => {
  const issues = reviewMemories([
    rec({ id: "a", text: "Likes strong tea in the morning" }),
    rec({ id: "b", text: "Likes strong tea in morning" }),
    rec({ id: "c", text: "Plays football on Friday", kind: "routine" }),
  ], now);
  const dup = issues.find((i) => i.type === "duplicate");
  assert.deepEqual(dup?.recordIds.sort(), ["a", "b"]);
});

test("negation and changed-value conflicts surface with both records", () => {
  const issues = reviewMemories([
    rec({ id: "a", text: "Likes tea" }),
    rec({ id: "b", text: "Does not like tea" }),
    rec({ id: "c", kind: "place", text: "Lives in Dhaka" }),
    rec({ id: "d", kind: "place", text: "Lives in Khulna" }),
  ], now);
  const conflicts = issues.filter((i) => i.type === "conflict");
  assert.equal(conflicts.length, 2);
});

test("stale episodes, low confidence and secret-looking records are flagged by severity", () => {
  const issues = reviewMemories([
    rec({ id: "old", kind: "episode", text: "Went to the fair", updatedAt: now - 200 * 86400000 }),
    rec({ id: "unsure", text: "Maybe likes coffee", confidence: 0.3 }),
    rec({ id: "bad", kind: "profile", text: "password is hunter2" }),
    rec({ id: "gone", text: "password is hunter2", deleted: true }),
  ], now);
  assert.equal(issues.find((i) => i.recordIds.includes("old"))?.type, "stale");
  assert.equal(issues.find((i) => i.recordIds.includes("unsure"))?.type, "low-confidence");
  const secret = issues.find((i) => i.recordIds.includes("bad"));
  assert.equal(secret?.type, "secret");
  assert.equal(secret?.severity, "high");
  assert.ok(!issues.some((i) => i.recordIds.includes("gone")));
  assert.equal(issues[0].type, "secret"); // high severity first
});

test("health summary counts what a Memory page header needs", () => {
  const records = [
    rec({ id: "a", text: "Likes strong tea in the morning" }),
    rec({ id: "b", text: "Likes strong tea in morning" }),
    rec({ id: "c", kind: "profile", text: "Name: Jehad" }),
  ];
  const health = memoryHealth(records, now);
  assert.equal(health.total, 3);
  assert.equal(health.byKind.preference, 2);
  assert.equal(health.byKind.profile, 1);
  assert.equal(health.needsReview, 1);
  assert.equal(health.score, 33);
  assert.equal(memoryHealth([], now).score, 100);
});
