import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSearchIndex, searchStarfall } from "../src/search";
import type { MemoryRecord, ScheduleRecord } from "../src/memory";
import type { McpServerConfig } from "../src/mcp";

const rec = (over: Partial<MemoryRecord>): MemoryRecord => ({
  id: "m1", kind: "preference", text: "Likes strong tea", createdAt: 1, updatedAt: 1,
  source: "you said", confidence: 0.9, ...over,
});
const sch = (over: Partial<ScheduleRecord>): ScheduleRecord => ({
  id: "s1", title: "Call maa", actionText: "call maa", kind: "time", recurrence: "daily",
  time: "21:00", days: [], onceAt: null, timezone: "Asia/Dhaka", enabled: true,
  trusted: false, nextRunAt: null, lastRunAt: null, eventServerId: "", eventTool: "",
  eventCondition: "", pollMinutes: 15, createdAt: 1, updatedAt: 1, ...over,
});
const server = {
  id: "srv1", name: "Phone", url: "https://example.invalid", enabled: true,
  tools: [
    { name: "send_message", description: "Send a message", allowed: true, scope: "send" },
    { name: "secret_tool", description: "Hidden", allowed: false, scope: "read" },
  ],
} as unknown as McpServerConfig;

const index = buildSearchIndex({
  records: [rec({}), rec({ id: "m2", kind: "place", text: "Lives in Dhaka", deleted: true })],
  schedules: [sch({}), sch({ id: "s2", title: "Tea reminder", actionText: "make tea" })],
  servers: [server],
});

test("one search finds memory, reminders, tools and pages together", () => {
  assert.ok(searchStarfall(index, "tea").some((r) => r.type === "memory"));
  assert.ok(searchStarfall(index, "call maa").some((r) => r.type === "schedule"));
  assert.ok(searchStarfall(index, "send message").some((r) => r.type === "tool"));
  assert.ok(searchStarfall(index, "memory").some((r) => r.type === "page"));
});

test("deleted memories and disallowed tools never appear", () => {
  assert.ok(!searchStarfall(index, "Dhaka").length);
  assert.ok(!searchStarfall(index, "secret").some((r) => r.title.includes("secret_tool")));
});

test("ranking: exact/prefix beats fuzzy, empty query gives pages first", () => {
  const results = searchStarfall(index, "tea");
  assert.ok(results[0].score > results[results.length - 1].score);
  const home = searchStarfall(index, "");
  assert.ok(home.length > 0 && home.every((r) => r.type === "page"));
  assert.ok(searchStarfall(index, "cll maa").some((r) => r.id === "schedule:s1")); // typo-tolerant subsequence
});
