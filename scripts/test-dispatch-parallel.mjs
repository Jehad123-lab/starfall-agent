// Mock-only parallel dispatch tests: Live 1 proposes, Decision 2 decides,
// executor runs the Upsy phone tool — voice lane never waits. No network:
// global fetch is mocked to act as the Decisions API.
import assert from "node:assert/strict";
import { Dispatcher } from "../src/dispatcher.ts";

const realFetch = globalThis.fetch;
let fetchCalls = [];
let fetchImpl = null;
globalThis.fetch = async (url, init) => {
  fetchCalls.push({ url: String(url), body: JSON.parse(init.body) });
  return fetchImpl(url, init);
};

const okDecision = (choice) => async () => ({
  ok: true,
  status: 200,
  json: async () => ({
    answers: {
      intended_action: { type: "choice", choice, confidence: 0.95, probabilities: { [choice]: 0.95 } },
      intending_to_interact: { type: "noul", noul: 0.98, confidence: 0.98 },
      safe_to_proceed: { type: "noul", noul: 0.9, confidence: 0.9 },
      intent_strength: { type: "score", score: 2.8, confidence: 0.9 },
    },
  }),
});

// 96 mock Upsy tools, like the real connector, incl. phone control tools.
const upsyTools = Array.from({ length: 96 }, (_, i) => ({
  serverId: "upsy-mcp",
  serverName: "Upsy",
  tool: i === 0 ? "phone_tap" : i === 1 ? "phone_screenshot" : `upsy_tool_${i}`,
  description: i === 0
    ? "Tap on the person's Android phone screen at coordinates"
    : `Upsy connected-app action number ${i} with a fairly long description of what it does and when to use it`,
  inputSchema: { type: "object" },
  destructive: false,
}));

function makeDispatcher(events, executed, apiKey = "mock-key") {
  if (apiKey === null) apiKey = undefined;
  return new Dispatcher({
    apiKey: () => apiKey,
    candidates: () => upsyTools,
    contextText: () => "Memory summary: none. Starfall app state: aiKey=ready.",
    executeTool: async (c, args) => { executed.push({ tool: c.tool, args }); return { result: "tapped" }; },
    executeInternal: async () => ({ result: "internal done" }),
    onEvent: (e) => events.push(e),
    onCycles: () => {},
  });
}

// 1) Parallel success: dispatch returns instantly, phone tool executes.
{
  fetchCalls = [];
  const phoneId = null; // resolved below from request criteria order
  fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    const criteria = body.questions.intended_action.criteria;
    const id = Object.keys(criteria).find((k) => criteria[k].includes("phone_tap"));
    assert.ok(id, "phone_tap must be a Decision 2 candidate");
    return okDecision(id)(url, init);
  };
  const events = []; const executed = [];
  const d = makeDispatcher(events, executed);
  const t0 = Date.now();
  d.dispatch({ text: "use Upsy to tap my phone", suggestedTool: "phone_tap", args: { x: 10, y: 20 }, source: "live", heardAt: Date.now() });
  assert.ok(Date.now() - t0 < 50, "dispatch must not block the voice lane");
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(executed, [{ tool: "phone_tap", args: { x: 10, y: 20 } }]);
  assert.ok(events.some((e) => e.stage === "done"));
  // Candidate payload must stay lean: ranked shortlist, not all 96+60.
  const criteria = fetchCalls[0].body.questions.intended_action.criteria;
  assert.ok(Object.keys(criteria).length <= 64,
    `candidate count ${Object.keys(criteria).length} must be a ranked shortlist <= 64`);
}

// 2) Decisions API error WITH a key present: never ask for the API key,
//    and retry once with a smaller candidate set before giving up plainly.
{
  fetchCalls = [];
  let n = 0;
  fetchImpl = async (url, init) => {
    n += 1;
    if (n === 1) return { ok: false, status: 400, json: async () => ({ error: { message: "bad" } }) };
    const body = JSON.parse(init.body);
    const criteria = body.questions.intended_action.criteria;
    const id = Object.keys(criteria).find((k) => criteria[k].includes("phone_tap"));
    return okDecision(id)(url, init);
  };
  const events = []; const executed = [];
  const d = makeDispatcher(events, executed);
  const out = await d.run({ text: "use Upsy to tap my phone", suggestedTool: "phone_tap", args: {}, source: "live", heardAt: Date.now() });
  assert.equal(n, 2, "one retry with smaller set");
  assert.deepEqual(executed.map((x) => x.tool), ["phone_tap"]);
  assert.ok(!events.some((e) => /need your AI key/i.test(e.speak ?? "")),
    "must never ask for AI key when a key is present");
}

// 3) Decisions API hard failure with key: plain brain-failure message,
//    still never an API-key ask.
{
  fetchImpl = async () => ({ ok: false, status: 403, json: async () => ({}) });
  const events = []; const executed = [];
  const d = makeDispatcher(events, executed);
  await d.run({ text: "use Upsy to tap my phone", source: "live", heardAt: Date.now() });
  assert.equal(executed.length, 0);
  const spoken = events.map((e) => e.speak ?? "").join(" ");
  assert.ok(!/need your AI key/i.test(spoken), `spoke key ask despite key: ${spoken}`);
  assert.ok(/decision|brain/i.test(spoken), `plain failure expected: ${spoken}`);
}

// 4) No key at all: the one honest key ask.
{
  const events = []; const executed = [];
  const d = makeDispatcher(events, executed, null);
  await d.run({ text: "use Upsy to tap my phone", source: "live", heardAt: Date.now() });
  assert.ok(events.some((e) => /AI key/i.test(e.speak ?? "")));
}

// 5) Real Upsy shape: phone tools are NESTED inside app_tools/app_call,
//    not top-level. Dispatcher must expand "My phone" app tools so
//    Decision 2 can choose phone_click and execution goes via app_call.
{
  fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    const criteria = body.questions.intended_action.criteria;
    const id = Object.keys(criteria).find((k) => criteria[k].includes("phone_click"));
    assert.ok(id, "nested phone_click must be a Decision 2 candidate");
    return okDecision(id)(url, init);
  };
  const events = []; const executed = [];
  const nestedCandidates = [
    { serverId: "upsy", serverName: "Upsy", tool: "app_tools", description: "Lists apps connected to Upsy", inputSchema: {}, destructive: false },
    { serverId: "upsy", serverName: "Upsy", tool: "app_call", description: "Runs one of an app's tools", inputSchema: {}, destructive: false },
  ];
  const d = new Dispatcher({
    apiKey: async () => "mock-key",
    candidates: () => nestedCandidates,
    contextText: () => "Memory summary: none.",
    executeTool: async (c, args) => {
      executed.push({ tool: c.tool, via: c.nested?.via, args });
      if (c.tool === "app_tools" && !args.app) return { result: "- github: GitHub, repos\n- mcp-phone1: My phone, the user's own MCP server" };
      if (c.tool === "app_tools") return { result: JSON.stringify([
        { name: "phone_status", description: "Phone state", inputSchema: { type: "object" } },
        { name: "phone_click", description: "Click a target on the phone screen", inputSchema: { type: "object" } },
        { name: "phone_reply_notification", description: "Reply to a notification", inputSchema: { type: "object" } },
      ]) };
      return { result: "clicked" };
    },
    executeInternal: async () => ({ result: "internal" }),
    onEvent: (e) => events.push(e),
    onCycles: () => {},
  });
  await d.run({ text: "use upsy to control my phone and tap home", args: { text: "Home" }, source: "live", heardAt: Date.now() });
  const call = executed.find((x) => x.tool === "phone_click");
  assert.ok(call, `phone_click must execute, got ${JSON.stringify(executed)}`);
  assert.equal(call.via, "app_call");
  assert.deepEqual(call.args, { app: "mcp-phone1", tool: "phone_click", arguments: { text: "Home" } });
  assert.ok(events.some((e) => e.stage === "done"));
}

// 6) Screenshot 2026-12-21 21:42: "Use UPSY and use my phone" twice,
//    Decision API failing both times -> nothing ran. A vague phone
//    request is read-only safe: check phone_status via Upsy and say
//    plainly the brain was unreachable. Never guess a tap/send.
{
  fetchImpl = async () => ({
    ok: false, status: 403,
    json: async () => ({ error: { status: "PERMISSION_DENIED", message: "Decision model not enabled for this key" } }),
  });
  const events = []; const executed = [];
  const nestedCandidates = [
    { serverId: "upsy", serverName: "Upsy", tool: "app_tools", description: "Lists apps", inputSchema: {}, destructive: false },
    { serverId: "upsy", serverName: "Upsy", tool: "app_call", description: "Runs app tool", inputSchema: {}, destructive: false },
  ];
  const d = new Dispatcher({
    apiKey: async () => "mock-key",
    candidates: () => nestedCandidates,
    contextText: () => "Memory summary: none.",
    executeTool: async (c, args) => {
      executed.push({ tool: c.tool, args });
      if (c.tool === "app_tools" && !args.app) return { result: "- mcp-phone1: My phone, the user's own MCP server" };
      if (c.tool === "app_tools") return { result: JSON.stringify([
        { name: "phone_status", description: "Phone state", inputSchema: { type: "object" } },
        { name: "phone_click", description: "Click target", inputSchema: { type: "object" } },
      ]) };
      return { result: "screen on, WhatsApp open" };
    },
    executeInternal: async () => ({ result: "internal" }),
    onEvent: (e) => events.push(e),
    onCycles: () => {},
  });
  const out = await d.run({ text: "Use UPSY and use my phone.", source: "live", heardAt: Date.now() });
  const status = executed.find((x) => x.tool === "phone_status");
  assert.ok(status, `phone_status rescue must run, got ${JSON.stringify(executed)}`);
  assert.deepEqual(status.args, { app: "mcp-phone1", tool: "phone_status", arguments: {} });
  assert.ok(!executed.some((x) => x.tool === "phone_click"), "never guess a tap");
  const spoken = events.map((e) => `${e.message} ${e.speak ?? ""}`).join(" ");
  assert.ok(/403|PERMISSION_DENIED|not enabled/i.test(spoken),
    `real Google error must surface for diagnosis: ${spoken}`);
  assert.ok(events.some((e) => e.stage === "done"));
  assert.ok(out && !out.error, `rescue outcome must not be error: ${JSON.stringify(out)}`);
}

// 7) Destructive phone intent + Decision API down: NO rescue guess.
{
  fetchImpl = async () => ({ ok: false, status: 500, json: async () => ({}) });
  const events = []; const executed = [];
  const nestedCandidates = [
    { serverId: "upsy", serverName: "Upsy", tool: "app_tools", description: "Lists apps", inputSchema: {}, destructive: false },
    { serverId: "upsy", serverName: "Upsy", tool: "app_call", description: "Runs app tool", inputSchema: {}, destructive: false },
  ];
  const d = new Dispatcher({
    apiKey: async () => "mock-key",
    candidates: () => nestedCandidates,
    contextText: () => "none",
    executeTool: async (c, args) => {
      executed.push({ tool: c.tool, args });
      if (c.tool === "app_tools" && !args.app) return { result: "- mcp-phone1: My phone, x" };
      if (c.tool === "app_tools") return { result: JSON.stringify([
        { name: "phone_status", description: "Phone state", inputSchema: {} },
        { name: "phone_reply_notification", description: "Reply", inputSchema: {} },
      ]) };
      return { result: "ran" };
    },
    executeInternal: async () => ({ result: "internal" }),
    onEvent: (e) => events.push(e),
    onCycles: () => {},
  });
  await d.run({ text: "use upsy phone and reply send yes", source: "live", heardAt: Date.now() });
  assert.ok(!executed.some((x) => x.tool.startsWith("phone_")),
    `no phone tool may run on a guess: ${JSON.stringify(executed)}`);
}

globalThis.fetch = realFetch;
console.log("dispatch parallel mock tests passed (7)");
