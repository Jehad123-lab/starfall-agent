import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, type DecideRequest } from "../server/decide";

const req: DecideRequest = {
  candidates: ["schedule_action", "do_nothing"],
  state: {
    gazeTarget: null, gazePoint: { x: 0.5, y: 0.5 }, dwellMs: 0, blink: "none",
    mouth: { open: 0, smile: 0, speaking: false },
    voice: { transcript: "remind me at 9pm", isFinal: true, msSinceSpeechEnd: 0 },
    screen: { openApp: "starfall", scrollMode: false, recentActions: [] },
    trigger: "voice_phrase",
  },
};

const mockAnswers = (answers: unknown) => {
  (globalThis as Record<string, unknown>).fetch = async () =>
    new Response(JSON.stringify({ answers }), { status: 200, headers: { "content-type": "application/json" } });
};
const choice = { intended_action: { choice: "schedule_action", confidence: 0.9 } };

test("missing safety answers fail closed, not at the execution threshold", async () => {
  mockAnswers({ ...choice });
  const v = await decide(req, "test-key");
  assert.equal(v.source, "gemini-decision-2");
  // App runs schedule_action at intentNow >= 0.5; cron gates safe < 0.6.
  assert.ok(v.intentNow < 0.5, `intentNow ${v.intentNow} should fail closed`);
  assert.ok(v.safeToProceed < 0.6, `safeToProceed ${v.safeToProceed} should fail closed`);
});

test("invalid noul values are not trusted", async () => {
  mockAnswers({ ...choice,
    intending_to_interact: { noul: 7 },
    safe_to_proceed: { noul: "yes" },
  });
  const v = await decide(req, "test-key");
  assert.ok(v.intentNow >= 0 && v.intentNow < 0.5, `intentNow ${v.intentNow}`);
  assert.ok(v.safeToProceed >= 0 && v.safeToProceed < 0.6, `safeToProceed ${v.safeToProceed}`);
});

test("valid noul values pass through unchanged", async () => {
  mockAnswers({ ...choice,
    intending_to_interact: { noul: 0.9 },
    safe_to_proceed: { noul: 0.8 },
  });
  const v = await decide(req, "test-key");
  assert.equal(v.intentNow, 0.9);
  assert.equal(v.safeToProceed, 0.8);
});
