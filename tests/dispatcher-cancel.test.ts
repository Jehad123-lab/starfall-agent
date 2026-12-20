import { test } from "node:test";
import assert from "node:assert/strict";
import { Dispatcher, type DispatchCandidate, type DispatchIntent } from "../src/dispatcher";

const tick = () => new Promise((r) => setTimeout(r, 0));

test("cancelAll() stops a destructive tool still queued in the write chain", async () => {
  const calls: string[] = [];
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((r) => { releaseFirst = r; });

  const candidate: DispatchCandidate = {
    serverId: "hand-1", serverName: "Phone", tool: "send_message",
    description: "Send a message to a friend", inputSchema: {}, destructive: true,
  };
  const dispatcher = new Dispatcher({
    apiKey: () => undefined, // local fallback; source "demo" is the labelled exception
    candidates: () => [candidate],
    contextText: () => "",
    executeTool: async (_c, _args, why) => {
      calls.push(why);
      if (calls.length === 1) await firstGate; // first send blocks the chain
      return { result: "sent" };
    },
    executeInternal: async () => ({ result: "ok" }),
    onEvent: () => {},
    onCycles: () => {},
  });
  const intent = (text: string): DispatchIntent =>
    ({ text, source: "demo", heardAt: Date.now() });

  const p1 = dispatcher.run(intent("send message to friend first"));
  for (let i = 0; i < 50 && calls.length < 1; i++) await tick();
  assert.deepEqual(calls, ["send message to friend first"]);

  // Second destructive intent, same server -> serialized behind the first.
  const p2 = dispatcher.run(intent("send message to friend second"));
  for (let i = 0; i < 10; i++) await tick(); // let it reach the write chain

  dispatcher.cancelAll(); // user says stop: "nothing else will run"
  releaseFirst();
  const [, r2] = await Promise.all([p1, p2]);

  // The queued send must never execute after cancel.
  assert.deepEqual(calls, ["send message to friend first"],
    `queued destructive tool executed after cancelAll(); its result was ${JSON.stringify(r2)}`);

  // And the chain must not be wedged: a fresh intent after cancel still runs.
  await dispatcher.run(intent("send message to friend third"));
  assert.deepEqual(calls, ["send message to friend first", "send message to friend third"]);
});
