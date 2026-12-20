import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, type DecideRequest } from "../server/decide";

const req = (transcript: string): DecideRequest => ({
  candidates: ["internal_forget", "internal_forget_everything", "internal_confirm", "internal_cancel", "do_nothing"],
  candidateDescriptions: {
    internal_forget: "Forget a remembered fact (forget that)",
    internal_forget_everything: "Forget ALL memories (destructive, needs spoken confirm)",
    internal_confirm: "Confirm the pending action (yes)",
    internal_cancel: "Cancel the pending action (stop)",
    do_nothing: "None of the other actions match",
  },
  state: {
    gazeTarget: null, gazePoint: { x: 0.5, y: 0.5 }, dwellMs: 0, blink: "none",
    mouth: { open: 0, smile: 0, speaking: false },
    voice: { transcript, isFinal: true, msSinceSpeechEnd: 0 },
    screen: { openApp: "starfall", scrollMode: false, recentActions: [] },
    trigger: "voice_phrase",
  },
} as DecideRequest);

test("forget everything routes to the confirm-gated action", async () => {
  assert.equal((await decide(req("forget everything"), undefined)).action, "internal_forget_everything");
  assert.equal((await decide(req("forget all memories"), undefined)).action, "internal_forget_everything");
});

test("plain forget that still routes to single forget", async () => {
  assert.equal((await decide(req("forget that"), undefined)).action, "internal_forget");
});
