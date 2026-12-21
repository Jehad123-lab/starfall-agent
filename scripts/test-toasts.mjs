// Mock-only calm toast tests. No DOM, network, or timers.
import assert from "node:assert/strict";
import {
  MAX_TOASTS,
  classifyActivityToast,
  classifyStatusToast,
  enqueueToast,
  makeToast,
  toastDurationMs,
} from "../src/toasts.ts";

// The exact status Shifat named becomes one quiet temporary popup.
assert.deepEqual(classifyStatusToast("Connectors connected."), {
  key: "connectors-connected",
  text: "Connectors connected.",
  tone: "success",
});

// Ongoing state is not a notification: it stays in the top status /
// composer context and never pops up repeatedly.
for (const text of [
  "Ready when you are.",
  "Listening — 96 actions ready.",
  "Connecting voice chat…",
  "Still connecting voice chat…",
  "Allow the microphone so Starfall can hear you…",
]) assert.equal(classifyStatusToast(text), null, text);

assert.equal(classifyStatusToast("Could not copy. Select the text to copy it.").tone, "error");
assert.equal(classifyStatusToast("Key saved. Tap the mic to start talking.").key, "ai-key");
assert.equal(classifyStatusToast("Paused. Tap the mic when you are ready.").tone, "neutral");

// Activity history stays complete, but only meaningful outcomes pop up.
// Conversation, planning, raw tool results, and startup noise never toast.
for (const [text, source] of [
  ["You: “hello”", "you"],
  ["Starfall: “hello”", "starfall"],
  ["Heard: “hello”", "starfall"],
  ["Planned: send message.", "starfall"],
  ["Working on: send message", "starfall"],
  ["Memory ready: 2 saved, 1 scheduled.", "memory"],
  ["Memory check: ok.", "memory"],
  ["Matched “hello” to send_message.", "starfall"],
  ["Upsy · send message: {\"ok\":true}", "mcp"],
  ["Voice chat started (96 actions ready).", "live"],
]) assert.equal(classifyActivityToast(text, source), null, text);

assert.equal(
  classifyActivityToast("Upsy connected with 96 actions.", "mcp").key,
  "connectors-connected",
);
assert.equal(
  classifyActivityToast("Upsy reconnected with 96 actions.", "mcp").key,
  "connectors-connected",
);
assert.equal(classifyActivityToast("Upsy disconnected.", "mcp").tone, "neutral");
assert.equal(classifyActivityToast("Schedule set: Tomorrow 7pm", "schedule").tone, "success");
assert.equal(classifyActivityToast("Could not start voice chat: denied", "live").tone, "error");
assert.equal(
  classifyActivityToast("Waiting for your yes: send message on Upsy", "trust-gate").tone,
  "warning",
);

// Stack is capped and newest sits at the bottom (end of render order).
let stack = [];
for (let i = 1; i <= MAX_TOASTS + 2; i++) {
  stack = enqueueToast(stack, makeToast(i, { key: `k${i}`, text: `Notice ${i}`, tone: "neutral" }));
}
assert.equal(stack.length, MAX_TOASTS);
assert.deepEqual(stack.map((t) => t.text), ["Notice 3", "Notice 4", "Notice 5"]);

// Same semantic notice replaces in place instead of stacking duplicates:
// specific connector activity is superseded by the calm generic status.
stack = enqueueToast([], makeToast(1, classifyActivityToast("Upsy connected with 96 actions.", "mcp")));
stack = enqueueToast(stack, makeToast(2, classifyStatusToast("Connectors connected.")));
assert.equal(stack.length, 1);
assert.equal(stack[0].id, 1);
assert.equal(stack[0].text, "Connectors connected.");

// Actionable notices keep their quiet action through replacement.
const retry = () => {};
stack = enqueueToast(stack, makeToast(3, {
  key: "upsy-status", text: "Could not reach Upsy.", tone: "error",
  actionLabel: "Retry", onAction: retry,
}));
assert.equal(stack.at(-1).actionLabel, "Retry");
assert.equal(stack.at(-1).onAction, retry);

// Dwell is temporary, longer only when the words need reading time.
assert.ok(toastDurationMs("Connectors connected.", "success") >= 3200);
assert.ok(toastDurationMs("Connectors connected.", "success") <= 5200);
assert.ok(toastDurationMs("Could not start voice chat. Check your AI key and connection, then try again.", "error") > toastDurationMs("Stopped.", "neutral"));
assert.ok(toastDurationMs("x".repeat(400), "error") <= 9000);

console.log("toast mock tests passed (31)");
