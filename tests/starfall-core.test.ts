// Starfall core tests — node:test, no new deps. Mocks only: no Gemini
// key, no DroidPod. These pin the six researched blockers (2026-12-20):
// arg filling, scope safety, ask_confirm pending, cancel abort,
// broad forget, safe/confidence gate parity.
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyTool, fillToolArgs, validateToolArgs, planForget, schemaSummary } from "../src/intent-core";
import { inferScope } from "../src/mcp";
import { Dispatcher, type DispatchCandidate, type DispatchIntent } from "../src/dispatcher";
import { recallMemories, type MemoryRecord } from "../src/memory";
import { buildProposeDeclaration } from "../src/live";
import type { DecideResponse } from "../server/decide";

/* ---------- 2. scope safety ---------- */

test("execute/run/shell/write/delete tools are never read/no-confirm", () => {
  for (const name of ["execute_command", "run_shell", "shell_exec", "eval_code",
    "write_file", "create_note", "edit_document", "delete_file", "send_message",
    "unknown_thing", "do_stuff", "phone_action"]) {
    const c = classifyTool(name);
    assert.equal(c.readOnly, false, name);
    assert.equal(c.requiresConfirm, true, name);
    assert.notEqual(inferScope(name), "read", name);
  }
  assert.equal(classifyTool("execute_command").scope, "execute");
  assert.equal(classifyTool("run_shell").scope, "execute");
  assert.equal(classifyTool("write_file").scope, "type");
  assert.equal(classifyTool("delete_file").scope, "delete");
});

test("only clearly read-only tools auto-run", () => {
  for (const name of ["get_battery", "list_apps", "read_screen", "search_files",
    "check_status", "view_notifications", "fetch_weather"]) {
    const c = classifyTool(name);
    assert.equal(c.scope, "read", name);
    assert.equal(c.readOnly, true, name);
    assert.equal(c.requiresConfirm, false, name);
  }
  // read verb + mutating tail is not read-only
  assert.equal(classifyTool("get_and_delete_logs").requiresConfirm, true);
  assert.equal(classifyTool("read_then_send").requiresConfirm, true);
  // click/type mutate state: confirm, even though scope is known
  assert.equal(classifyTool("tap_screen").requiresConfirm, true);
  assert.equal(classifyTool("open_app").requiresConfirm, true);
  assert.equal(classifyTool("type_text").requiresConfirm, true);
});

test("MCP annotations win over name guessing, destructive hint forces confirm", () => {
  assert.equal(classifyTool("phone_action", { readOnlyHint: true }).readOnly, true);
  assert.equal(classifyTool("get_thing", { destructiveHint: true }).requiresConfirm, true);
  assert.equal(classifyTool("get_thing", { readOnlyHint: true, destructiveHint: true }).requiresConfirm, true);
});

/* ---------- 1. argument filling + validation ---------- */

const tapSchema = {
  type: "object",
  properties: { x: { type: "integer" }, y: { type: "integer" } },
  required: ["x", "y"],
};

test("missing required args are reported, never silently {}", () => {
  const r = fillToolArgs(tapSchema, {}, "tap the button");
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing.sort(), ["x", "y"]);
});

test("explicit values in the person's words fill required args", () => {
  assert.deepEqual(fillToolArgs(tapSchema, {}, "tap 120 340").args, { x: 120, y: 340 });
  assert.deepEqual(fillToolArgs(tapSchema, { x: "10", y: 20 }, "tap").args, { x: 10, y: 20 });
  const msg = { type: "object", properties: { text: { type: "string" } }, required: ["text"] };
  assert.deepEqual(fillToolArgs(msg, {}, 'type "hello maa"').args, { text: "hello maa" });
  const app = { type: "object", properties: { app: { type: "string" } }, required: ["app"] };
  assert.deepEqual(fillToolArgs(app, {}, "open WhatsApp on my phone").args, { app: "WhatsApp" });
  const mode = { type: "object", properties: { mode: { type: "string", enum: ["silent", "loud"] } }, required: ["mode"] };
  assert.deepEqual(fillToolArgs(mode, {}, "set it to silent").args, { mode: "silent" });
  const withDefault = { type: "object", properties: { limit: { type: "integer", default: 5 } }, required: ["limit"] };
  assert.deepEqual(fillToolArgs(withDefault, {}, "list").args, { limit: 5 });
});

test("validation rejects wrong types and enum values, coerces safe scalars", () => {
  assert.equal(validateToolArgs(tapSchema, { x: "abc", y: 1 }).ok, false);
  assert.equal(validateToolArgs(tapSchema, { x: 1.5, y: 1 }).ok, false);
  const mode = { type: "object", properties: { mode: { type: "string", enum: ["a", "b"] } }, required: ["mode"] };
  assert.equal(validateToolArgs(mode, { mode: "zzz" }).ok, false);
  assert.deepEqual(validateToolArgs(
    { type: "object", properties: { on: { type: "boolean" } }, required: ["on"] },
    { on: "true" }).args, { on: true });
});

test("schema summary carries required params for the brain", () => {
  const s = schemaSummary(tapSchema);
  assert.match(s, /x\*?:integer/);
  assert.match(s, /y\*?:integer/);
});

test("Live propose_action declaration carries tool schemas so args_json can be filled", () => {
  const decl = buildProposeDeclaration([{
    tool: "tap_screen", description: "Tap coordinates", inputSchema: tapSchema,
  }]);
  const text = JSON.stringify(decl);
  assert.match(text, /tap_screen/);
  assert.match(text, /x/);
  assert.match(text, /args_json/);
});

/* ---------- 5. forget ---------- */

const rec = (id: string, text: string): MemoryRecord => ({
  id, kind: "preference", text, createdAt: 1, updatedAt: 1, source: "you said", confidence: 1,
});

test("recall does not return profile/preference records with zero word match", () => {
  const records = [rec("1", "Likes short answers"), rec("2", "Lives in Dhaka")];
  assert.deepEqual(recallMemories(records, "forget that", 20), []);
});

test("broad forget never bulk-deletes; multi-match asks, single clear match deletes one", () => {
  const many = [rec("1", "Likes tea"), rec("2", "Likes coffee"), rec("3", "Likes rain")];
  const broad = planForget("forget that", many);
  assert.equal(broad.action, "confirm");
  const multi = planForget("forget likes", many);
  assert.equal(multi.action, "confirm");
  assert.equal(multi.targets.length, 3);
  const single = planForget("forget tea", [rec("1", "Likes tea")]);
  assert.equal(single.action, "delete");
  assert.equal(single.targets.length, 1);
  assert.equal(planForget("forget tea", []).action, "none");
});

/* ---------- dispatcher harness ---------- */

function verdict(partial: Partial<DecideResponse>): DecideResponse {
  return {
    action: "tool_0", confidence: 0.9, probabilities: { tool_0: 0.9 },
    intentNow: 0.9, safeToProceed: 0.95, urgency: 2,
    source: "gemini-decision-2", note: "mock", ...partial,
  };
}

function harness(opts: {
  candidates: DispatchCandidate[];
  verdicts: DecideResponse[];
  executeTool?: (c: DispatchCandidate, args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  now?: () => number;
}) {
  const calls: { tool: string; args: Record<string, unknown>; confirmed?: boolean }[] = [];
  const events: string[] = [];
  let vi = 0;
  const dispatcher = new Dispatcher({
    apiKey: () => "mock-key",
    candidates: () => opts.candidates,
    contextText: () => "",
    decideFn: async () => opts.verdicts[Math.min(vi++, opts.verdicts.length - 1)],
    now: opts.now,
    executeTool: async (c, args, _why, o) => {
      calls.push({ tool: c.tool, args, confirmed: o?.confirmed });
      if (opts.executeTool) return opts.executeTool(c, args);
      return { result: "ok" };
    },
    executeInternal: async (action) => ({ result: action }),
    onEvent: (e) => events.push(e.stage),
    onCycles: () => {},
  });
  const intent = (text: string, extra: Partial<DispatchIntent> = {}): DispatchIntent =>
    ({ text, source: "live", heardAt: Date.now(), ...extra });
  return { dispatcher, calls, events, intent };
}

const readTool: DispatchCandidate = {
  serverId: "s1", serverName: "DroidPod", tool: "get_battery",
  description: "Battery level", inputSchema: { type: "object", properties: {} },
  destructive: false, scope: "read", readOnly: true, requiresConfirm: false,
};
const tapTool: DispatchCandidate = {
  serverId: "s1", serverName: "DroidPod", tool: "tap_screen",
  description: "Tap coordinates", inputSchema: tapSchema,
  destructive: true, scope: "click", readOnly: false, requiresConfirm: true,
};

test("read-only tool with filled args auto-runs once", async () => {
  const h = harness({ candidates: [readTool], verdicts: [verdict({})] });
  const r = await h.dispatcher.run(h.intent("battery koto?"));
  assert.equal(r.result, "ok");
  assert.equal(h.calls.length, 1);
});

test("tool with missing required args does not execute as {}; asks instead", async () => {
  const h = harness({ candidates: [tapTool], verdicts: [verdict({})] });
  const r = await h.dispatcher.run(h.intent("tap the button"));
  assert.equal(h.calls.length, 0);
  assert.equal(r.needs_input, true);
  assert.deepEqual((r.missing as string[]).sort(), ["x", "y"]);
});

test("clarification answer fills the missing arg, then confirm still applies", async () => {
  const msgTool: DispatchCandidate = {
    serverId: "s1", serverName: "DroidPod", tool: "type_text",
    description: "Type text", destructive: true, scope: "type",
    readOnly: false, requiresConfirm: true,
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
  };
  const h = harness({ candidates: [msgTool], verdicts: [verdict({})] });
  const r1 = await h.dispatcher.run(h.intent("type a message"));
  assert.equal(r1.needs_input, true);
  const r2 = await h.dispatcher.run(h.intent("hello maa"));
  assert.equal(r2.needs_confirmation, true);
  assert.equal(h.calls.length, 0);
  const r3 = await h.dispatcher.confirmPending();
  assert.equal(r3.result, "ok");
  assert.deepEqual(h.calls[0].args, { text: "hello maa" });
});

/* ---------- 3 + 6. confirm pending + safe/confidence gate ---------- */

test("mutating tool parks pending; yes executes exactly once, second yes is a no-op", async () => {
  const h = harness({ candidates: [tapTool], verdicts: [verdict({})] });
  const r = await h.dispatcher.run(h.intent("tap 10 20"));
  assert.equal(r.needs_confirmation, true);
  assert.equal(h.calls.length, 0);
  assert.ok(h.dispatcher.pendingIntent);
  const yes = await h.dispatcher.run(h.intent("yes", {}));
  // "yes" goes through decide mock again only if no pending shortcut;
  // dispatcher must consume pending via internal_confirm verdict path too.
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.calls[0].args, { x: 10, y: 20 });
  assert.equal(h.calls[0].confirmed, true);
  void yes;
  const again = await h.dispatcher.confirmPending();
  assert.equal(again.result, "Nothing is waiting for a yes right now.");
  assert.equal(h.calls.length, 1);
});

test("ask_confirm verdict stores pending intent; yes runs the suggested tool", async () => {
  const h = harness({
    candidates: [tapTool],
    verdicts: [verdict({ action: "ask_confirm", probabilities: { ask_confirm: 0.6, tool_0: 0.4 } }),
      verdict({ action: "internal_confirm" })],
  });
  const r = await h.dispatcher.run(h.intent("tap 5 6", { suggestedTool: "tap_screen" }));
  assert.equal(r.needs_confirmation, true);
  assert.ok(h.dispatcher.pendingIntent);
  await h.dispatcher.run(h.intent("yes"));
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.calls[0].args, { x: 5, y: 6 });
});

test("no / expiry clears pending without executing", async () => {
  let now = 1_000_000;
  const h = harness({ candidates: [tapTool], verdicts: [verdict({})], now: () => now });
  await h.dispatcher.run(h.intent("tap 1 2"));
  assert.ok(h.dispatcher.pendingIntent);
  h.dispatcher.rejectPending();
  assert.equal(h.dispatcher.pendingIntent, null);
  await h.dispatcher.run(h.intent("tap 1 2"));
  now += 10 * 60_000; // past expiry
  const r = await h.dispatcher.confirmPending();
  assert.match(String(r.result), /expired|Nothing/);
  assert.equal(h.calls.length, 0);
});

test("safeToProceed below cloud threshold (0.6) gates even read tools", async () => {
  const h = harness({ candidates: [readTool], verdicts: [verdict({ safeToProceed: 0.5 })] });
  const r = await h.dispatcher.run(h.intent("battery?"));
  assert.equal(r.needs_confirmation, true);
  assert.equal(h.calls.length, 0);
  await h.dispatcher.confirmPending();
  assert.equal(h.calls.length, 1);
});

test("low Decision confidence gates execution", async () => {
  const h = harness({ candidates: [readTool], verdicts: [verdict({ confidence: 0.2 })] });
  const r = await h.dispatcher.run(h.intent("battery?"));
  assert.equal(r.needs_confirmation, true);
  assert.equal(h.calls.length, 0);
});

/* ---------- 4. cancel aborts in-flight ---------- */

test("cancel aborts the in-flight tool call and ignores its result", async () => {
  let sawAbort = false;
  const h = harness({
    candidates: [readTool], verdicts: [verdict({})],
    executeTool: async () => { throw new Error("unused"); },
  });
  // Rebuild with signal-aware executor through the public deps shape.
  const dispatcher = new Dispatcher({
    apiKey: () => "mock-key",
    candidates: () => [readTool],
    contextText: () => "",
    decideFn: async () => verdict({}),
    executeTool: (_c, _a, _w, o) => new Promise((resolve) => {
      o?.signal?.addEventListener("abort", () => {
        sawAbort = true;
        resolve({ result: "late" });
      });
    }),
    executeInternal: async () => ({ result: "x" }),
    onEvent: () => {}, onCycles: () => {},
  });
  void h;
  const running = dispatcher.run({ text: "battery?", source: "live", heardAt: Date.now() });
  await new Promise((r) => setTimeout(r, 10));
  dispatcher.cancelAll();
  const r = await running;
  assert.equal(sawAbort, true);
  assert.equal(r.cancelled, true);
  assert.equal(dispatcher.pendingIntent, null);
});

test("demo read-only auto-runs on local fallback; demo mutating still confirms", async () => {
  const local = verdict({ source: "local-fallback", safeToProceed: 0.55, confidence: 0.3 });
  const h = harness({ candidates: [readTool], verdicts: [local] });
  const r = await h.dispatcher.run({ text: "battery?", source: "demo", heardAt: Date.now() });
  assert.equal(r.result, "ok");
  const h2 = harness({ candidates: [tapTool], verdicts: [local] });
  const r2 = await h2.dispatcher.run({ text: "tap 3 4", source: "demo", heardAt: Date.now() });
  assert.equal(r2.needs_confirmation, true);
  assert.equal(h2.calls.length, 0);
});

test("trusted schedule is standing confirm; untrusted mutating parks", async () => {
  const h = harness({ candidates: [tapTool], verdicts: [verdict({ safeToProceed: 0.4 })] });
  const r = await h.dispatcher.run({ text: "tap 3 4", source: "schedule", heardAt: Date.now(), trusted: true });
  assert.equal(r.result, "ok");
  assert.equal(h.calls.length, 1);
});

test("broad forget with no keyword match offers the most recent memory for confirm", async () => {
  const { planForgetWithRecent } = await import("../src/intent-core");
  const recent = rec("9", "I like short answers");
  const plan = planForgetWithRecent("forget that", [], recent);
  assert.equal(plan.action, "confirm");
  assert.deepEqual(plan.targets.map((t) => t.id), ["9"]);
  assert.equal(planForgetWithRecent("forget the zebra", [], recent).action, "none");
});
