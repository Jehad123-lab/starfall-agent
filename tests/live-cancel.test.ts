import { test } from "node:test";
import assert from "node:assert/strict";
import { LiveSession } from "../src/live";

const tick = () => new Promise((r) => setTimeout(r, 0));

class FakeWebSocket {
  static OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  sent: string[] = [];
  constructor(public url: string) { FakeWebSocket.instances.push(this); }
  send(data: string) { this.sent.push(data); }
  close() { this.readyState = 3; this.onclose?.({ code: 1000 }); }
  open() { this.readyState = 1; this.onopen?.(); }
  setupComplete() { this.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) }); }
}

const callbacks = {
  onStatus: () => {}, onInputTranscript: () => {}, onOutputTranscript: () => {},
  onTurnComplete: () => {}, onInterrupted: () => {},
  onToolCall: async () => ({}), onToolCallCancelled: () => {},
  onUsage: () => {}, onClose: () => {},
};

test("close() during connect does not resurrect via fallback route", async () => {
  FakeWebSocket.instances = [];
  (globalThis as Record<string, unknown>).window = globalThis;
  (globalThis as Record<string, unknown>).WebSocket = FakeWebSocket;
  (globalThis as Record<string, unknown>).fetch = async () =>
    new Response(JSON.stringify({ name: "auth_tokens/test" }), { status: 200 });

  const session = new LiveSession(callbacks);
  const connecting = session.connect("test-key", { voice: "Kore", thinking: "MINIMAL", declarations: [] });
  const settled = connecting.then(() => "resolved", () => "rejected");
  for (let i = 0; i < 20 && !FakeWebSocket.instances.length; i++) await tick();
  assert.equal(FakeWebSocket.instances.length, 1, "ephemeral attempt started");

  session.close(); // user taps stop while connecting
  for (let i = 0; i < 20; i++) await tick();

  assert.equal(FakeWebSocket.instances.length, 1,
    "fallback direct-key attempt must not start after close()");
  assert.equal(await settled, "rejected");
  assert.equal(session.isOpen, false);
});

test("normal connect still resolves on setupComplete", async () => {
  FakeWebSocket.instances = [];
  const session = new LiveSession(callbacks);
  const connecting = session.connect("test-key", { voice: "Kore", thinking: "MINIMAL", declarations: [] });
  for (let i = 0; i < 20 && !FakeWebSocket.instances.length; i++) await tick();
  const ws = FakeWebSocket.instances[0];
  ws.open(); ws.setupComplete();
  await connecting;
  assert.equal(session.isOpen, true);
  session.close();
});
