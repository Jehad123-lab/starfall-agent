// Mock-only persistent thread tests. No DOM, network, or timers.
import assert from "node:assert/strict";
import {
  MAX_THREAD_MESSAGES,
  clearThreadMarker,
  mergeThreadMessages,
  parseThreadState,
  sanitizeThread,
  serializeThread,
  threadStorageKey,
  visibleThreadMessages,
} from "../src/thread.ts";

const msg = (id, text, at, extra = {}) => ({
  id, role: "user", text, createdAt: at, updatedAt: at, deviceId: "dev_a", ...extra,
});

// Per-account local keys: accounts never share a thread slot.
assert.equal(threadStorageKey("shifatmasud"), "starfall.thread.v1.shifatmasud");
assert.equal(threadStorageKey(""), "starfall.thread.v1.guest");
assert.notEqual(threadStorageKey("alice"), threadStorageKey("bob"));

// Save/restore round-trip, chronological, attachment preview URLs stripped.
const saved = serializeThread([
  msg("m2", "second", 200, { role: "assistant" }),
  msg("m1", "first", 100, {
    attachments: [{ name: "a.png", size: 12, kind: "image", previewUrl: "blob:secret", note: "ok" }],
  }),
]);
assert.ok(!saved.includes("blob:secret"));
const restored = parseThreadState(saved);
assert.deepEqual(restored.map((m) => m.id), ["m1", "m2"]);
assert.deepEqual(restored[0].attachments, [{ name: "a.png", size: 12, kind: "image", note: "ok" }]);
assert.deepEqual(parseThreadState("not json"), []);
assert.deepEqual(parseThreadState(null), []);

// Cross-device merge: union by id, last-write-wins, tombstone wins when newer.
const merged = mergeThreadMessages(
  [msg("m1", "hello", 100), msg("m2", "from phone", 300)],
  [msg("m1", "", 400, { deleted: true }), msg("m3", "from pc", 200, { role: "assistant" })],
);
assert.deepEqual(visibleThreadMessages(merged).map((m) => m.id), ["m3", "m2"]);

// New chat clear marker hides older messages from any device, even ones
// this device had never seen; messages after the clear stay visible.
const cleared = mergeThreadMessages(
  [clearThreadMarker("shifatmasud", 500, "dev_a")],
  [msg("old", "before clear", 100), msg("new", "after clear", 600)],
);
assert.deepEqual(visibleThreadMessages(cleared).map((m) => m.id), ["new"]);

// Secrets are never persisted/synced: they become empty tombstones.
const secret = sanitizeThread([msg("s1", "my api key is AIzaSyD1234567890abcdef", 100)]);
assert.equal(secret[0].deleted, true);
assert.equal(secret[0].text, "");
assert.ok(!serializeThread(secret).includes("AIza"));

// Caps: newest MAX_THREAD_MESSAGES kept, text capped.
const many = Array.from({ length: MAX_THREAD_MESSAGES + 25 }, (_, i) =>
  msg(`m${i}`, "x".repeat(9000), i + 1));
const capped = sanitizeThread(many);
assert.ok(capped.length <= MAX_THREAD_MESSAGES);
assert.equal(capped[capped.length - 1].id, `m${MAX_THREAD_MESSAGES + 24}`);
assert.ok(capped.every((m) => m.text.length <= 4000));

console.log("thread tests passed");
