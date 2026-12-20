import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../api/decide";

const post = (body: unknown) => handler(new Request("https://starfall.example/api/decide", {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
}));
const validState = {
  gazeTarget: null, gazePoint: { x: 0.5, y: 0.5 }, dwellMs: 0, blink: "none",
  mouth: { open: 0, smile: 0, speaking: false },
  voice: { transcript: "open notes", isFinal: true, msSinceSpeechEnd: 0 },
  screen: { openApp: "starfall", scrollMode: false, recentActions: [] },
  trigger: "voice_phrase",
};

test("missing/malformed state is a 400, not an unhandled crash", async () => {
  for (const body of [
    { candidates: ["do_nothing"] },
    { candidates: ["do_nothing"], state: null },
    { candidates: ["do_nothing"], state: { voice: null } },
    { candidates: ["do_nothing"], state: { ...validState, mouth: undefined } },
  ]) {
    const res = await post(body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
});

test("valid request still answers", async () => {
  delete process.env.GEMINI_API_KEY;
  const res = await post({ candidates: ["open_notes", "do_nothing"], state: validState });
  assert.equal(res.status, 200);
  const data = await res.json() as { action: string };
  assert.ok(data.action);
});
