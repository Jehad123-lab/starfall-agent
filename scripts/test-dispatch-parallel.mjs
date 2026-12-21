// Mock-only parallel dispatch tests: Live hears/replies, Decision chooses, Live calls.
// executor runs the Upsy phone tool — voice lane never waits. No network:
// global fetch is mocked to act as the Decisions API.
import assert from "node:assert/strict";
import { Dispatcher } from "../src/dispatcher.ts";
import {
  buildLiveDeclarations, estimateDeclarationTokens, LIVE_DECLARATION_LIMIT,
} from "../src/live-tools.ts";
import {
  buildCloudToolIndex, buildToolIndex, estimateTokens, retrieveTools,
} from "../src/tool-index.ts";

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
  // Ultra cost-efficient: obvious safe named call skips Decision 2.
  assert.equal(fetchCalls.length, 0, "Decision 2 must be skipped for obvious safe calls");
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
  const out = await d.run({ text: "use Upsy to tap my phone", args: { x: 10, y: 20 }, source: "live", heardAt: Date.now() });
  assert.equal(n, 2, "one retry with smaller set");
  const criteria = fetchCalls[0].body.questions.intended_action.criteria;
  assert.ok(Object.keys(criteria).length <= 64,
    `candidate count ${Object.keys(criteria).length} must be a ranked shortlist <= 64`);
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

// 8) Screenshot 2026-12-22 01:20: Live proposed "search about
// google.com" with no args. Decision 2 can only choose a tool; it
// cannot invent typed arguments. The dispatcher must plan/validate
// arguments from intent + schema BEFORE calling Upsy browser_navigate.
function customDispatcher(events, executed, candidates, executeTool) {
  return new Dispatcher({
    apiKey: async () => "mock-key",
    candidates: () => candidates,
    contextText: () => "Memory summary: none.",
    executeTool: executeTool ?? (async (c, args) => {
      executed.push({ tool: c.tool, args });
      return { result: "ok" };
    }),
    executeInternal: async (action, intent) => {
      executed.push({ tool: action, args: intent.args });
      return { result: "internal ok" };
    },
    onEvent: (e) => events.push(e),
    onCycles: () => {},
  });
}
function chooseTool(toolName) {
  fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    const criteria = body.questions.intended_action.criteria;
    const id = Object.keys(criteria).find((k) => criteria[k].includes(toolName));
    assert.ok(id, `${toolName} must be a Decision 2 candidate`);
    return okDecision(id)(url, init);
  };
}
{
  chooseTool("browser_navigate");
  const events = []; const executed = [];
  const d = customDispatcher(events, executed, [{
    serverId: "upsy-mcp", serverName: "Upsy", tool: "browser_navigate",
    description: "Opens a web page. back: true goes back a page.",
    inputSchema: { type: "object", properties: {
      url: { type: "string", description: "The page's http:// or https:// address" },
      back: { type: "boolean" }, newTab: { type: "boolean" }, tab: { type: "string" },
    } },
    destructive: false,
  }]);
  await d.run({ text: "Just search about google.com.", args: {}, source: "live", heardAt: Date.now() });
  assert.deepEqual(executed, [{
    tool: "browser_navigate",
    args: { url: "https://www.google.com/search?q=google.com" },
  }]);
  const criteria = fetchCalls.at(-1).body.questions.intended_action.criteria;
  assert.ok(Object.values(criteria).some((x) => /browser_navigate.*url/i.test(x)),
    "Decision 2 candidate must expose the argument contract");
}

// 9) Invalid Live args are repaired from intent and unknown fields are
// stripped; MCP never receives a number where schema requires a string.
{
  chooseTool("files_search");
  const events = []; const executed = [];
  const d = customDispatcher(events, executed, [{
    serverId: "upsy-mcp", serverName: "Upsy", tool: "files_search",
    description: "Searches the user's files by meaning",
    inputSchema: { type: "object", properties: {
      query: { type: "string", minLength: 1 },
      limit: { type: "integer", minimum: 1, maximum: 10 },
    }, required: ["query"] },
    destructive: false,
  }]);
  await d.run({
    text: "search my files for passport",
    args: { query: 123, limit: "5", invented: "drop me" },
    source: "live", heardAt: Date.now(),
  });
  assert.deepEqual(executed, [{ tool: "files_search", args: { query: "passport", limit: 5 } }]);
}

// 10) A required argument that cannot be derived is clarified plainly.
// The tool is never called with invalid args.
{
  chooseTool("browser_click");
  const events = []; const executed = [];
  const d = customDispatcher(events, executed, [{
    serverId: "upsy-mcp", serverName: "Upsy", tool: "browser_click",
    description: "Clicks an element by ref",
    inputSchema: { type: "object", properties: {
      ref: { type: "string", minLength: 1 }, tab: { type: "string" },
    }, required: ["ref"] },
    destructive: false,
  }]);
  const out = await d.run({ text: "click that", args: {}, source: "live", heardAt: Date.now() });
  assert.equal(executed.length, 0);
  assert.equal(out.needs_clarification, true);
  assert.ok(events.some((e) => /which|what/i.test(e.speak ?? "")),
    `plain clarification expected: ${JSON.stringify(events)}`);
}

// 11) If a connector still rejects arguments, repair once from the
// intent and retry with different valid args. Raw connector wording
// never reaches speech/popups.
{
  chooseTool("browser_navigate");
  const events = []; const executed = [];
  let calls = 0;
  const d = customDispatcher(events, executed, [{
    serverId: "upsy-mcp", serverName: "Upsy", tool: "browser_navigate",
    description: "Opens a web page",
    inputSchema: { type: "object", properties: { url: { type: "string" }, back: { type: "boolean" } } },
    destructive: false,
  }], async (c, args) => {
    executed.push({ tool: c.tool, args });
    calls += 1;
    if (calls === 1) return { error: "Pass a url, or back: true.", errorKind: "invalid-args" };
    return { result: "opened" };
  });
  const out = await d.run({ text: "open google.com", args: {}, source: "live", heardAt: Date.now() });
  assert.equal(calls, 2);
  assert.deepEqual(executed[1].args, { url: "https://google.com" });
  assert.ok(!out.error);
  assert.ok(!events.some((e) => /Pass a url/i.test(`${e.message} ${e.speak ?? ""}`)),
    "raw tool error must not leak");
}

// 12) Built-in computer/browser actions are internal actions too, and
// their arguments are enriched before App executes them.
{
  fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    const criteria = body.questions.intended_action.criteria;
    assert.ok(criteria.browser_open, "browser_open must be offered");
    return okDecision("browser_open")(url, init);
  };
  const events = []; const executed = [];
  const d = customDispatcher(events, executed, []);
  await d.run({ text: "search about google.com in your cloud browser", args: {}, source: "live", heardAt: Date.now() });
  assert.deepEqual(executed, [{
    tool: "browser_open",
    args: { url: "https://www.google.com/search?q=google.com" },
  }]);
}

// 13) Live 1 native function calling owns tool name + typed args.
// Obvious safe native call: Decision 2 skipped, bare domain repaired,
// bounded result returned to Live.
{
  fetchCalls = [];
  const events = []; const executed = [];
  const d = customDispatcher(events, executed, [{
    serverId: "upsy-mcp", serverName: "Upsy", tool: "browser_navigate",
    description: "Opens a web page",
    inputSchema: { type: "object", properties: {
      url: { type: "string" }, back: { type: "boolean" },
    } },
    destructive: false,
  }], async (c, args) => {
    executed.push({ tool: c.tool, args });
    return { result: "x".repeat(5000) };
  });
  const out = await d.runLiveToolCall(
    "browser_navigate", { url: "google.com" }, "open google.com");
  assert.deepEqual(executed, [{ tool: "browser_navigate", args: { url: "https://google.com" } }]);
  assert.equal(fetchCalls.length, 0, "native safe call must not pay for Decision 2");
  assert.equal(out.status, "done");
  assert.ok(out.result.length <= 1200, "result back to Live must be bounded");
}

// 14) Ultra cost-efficient declarations: Live carries propose_action +
// compact core schemas only, never all 96 MCP schemas.
{
  const many = Array.from({ length: 96 }, (_, i) => ({
    serverId: "upsy-mcp", serverName: "Upsy",
    tool: i === 0 ? "browser_navigate" : i === 1 ? "files_search" : `tool_${i}`,
    description: "A fairly long tool description that explains when and how to use this connected app action in detail",
    inputSchema: { type: "object", properties: {
      url: { type: "string", description: "The page address to open in the browser" },
      query: { type: "string", description: "Search words" },
      account: { type: "string", description: "Account selector with a long explanation" },
      limit: { type: "integer", minimum: 1, maximum: 50 },
    }, required: i === 0 ? [] : ["query"] },
    destructive: false,
  }));
  const declarations = buildLiveDeclarations(many);
  assert.ok(declarations.length <= LIVE_DECLARATION_LIMIT);
  const nav = declarations.find((d) => d.name === "browser_navigate");
  assert.ok(nav, "browser_navigate must be a native Live declaration");
  assert.equal(nav.parameters.properties.url.type, "STRING");
  const compactTokens = estimateDeclarationTokens(declarations);
  const allTokens = estimateDeclarationTokens(many.map((c) => ({
    name: c.tool, description: c.description, parameters: c.inputSchema,
  })));
  assert.ok(compactTokens < allTokens / 4,
    `compact ${compactTokens} must be <25% of all-schema ${allTokens} (estimate)`);
  console.log(`declaration tokens estimate: compact=${compactTokens} all96=${allTokens}`);
}

// 15) Broader typed arguments: valid calendar event executes as typed;
// Slack send without a channel clarifies and never executes.
{
  chooseTool("calendar_create_event");
  const events = []; const executed = [];
  const d = customDispatcher(events, executed, [{
    serverId: "upsy-mcp", serverName: "Upsy", tool: "calendar_create_event",
    description: "Create a calendar event",
    inputSchema: { type: "object", properties: {
      title: { type: "string", minLength: 1 },
      start: { type: "string", minLength: 1 },
      end: { type: "string", minLength: 1 },
      attendees: { type: "array", items: { type: "string", format: "email" } },
    }, required: ["title", "start", "end"] },
    destructive: false,
  }]);
  await d.run({
    text: "create a calendar event called Demo tomorrow",
    args: {
      title: "Demo", start: "2026-12-23T10:00:00+06:00",
      end: "2026-12-23T11:00:00+06:00", attendees: "not-an-email",
    },
    source: "live", heardAt: Date.now(),
  });
  assert.deepEqual(executed, [{
    tool: "calendar_create_event",
    args: {
      title: "Demo", start: "2026-12-23T10:00:00+06:00",
      end: "2026-12-23T11:00:00+06:00",
    },
  }], "invalid optional attendee must be dropped, valid typed args kept");
}
{
  chooseTool("slack_send_message");
  const events = []; const executed = [];
  const d = customDispatcher(events, executed, [{
    serverId: "upsy-mcp", serverName: "Upsy", tool: "slack_send_message",
    description: "Send a Slack message",
    inputSchema: { type: "object", properties: {
      channel_id: { type: "string", minLength: 1 },
      message: { type: "string", minLength: 1 },
    }, required: ["channel_id", "message"] },
    destructive: true,
  }]);
  const out = await d.run({
    text: "send a Slack message saying hello",
    args: { message: "hello" }, source: "live", heardAt: Date.now(),
  });
  assert.equal(executed.length, 0);
  assert.equal(out.needs_clarification, true);
  assert.ok(events.some((e) => /who|send it to/i.test(e.speak ?? "")));
}

// 16) Exact sequence: Decision chooses from shortlist -> chosen schema
// injected to Live -> Live emits execute_chosen typed args -> executor
// validates/executes -> compact result returns. Google.com case first.
{
  fetchCalls = [];
  fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    const criteria = body.questions.intended_action.criteria;
    assert.ok(Object.keys(criteria).length <= 32,
      `Decision shortlist ${Object.keys(criteria).length} must be <=32, never all tools`);
    const id = Object.keys(criteria).find((k) => criteria[k].includes("browser_navigate"));
    assert.ok(id, "browser_navigate must be in retrieved shortlist");
    assert.ok(criteria[id].includes("url"), "candidate card must carry argument contract");
    return okDecision(id)(url, init);
  };
  const events = []; const executed = [];
  const candidates = [
    { serverId: "upsy-mcp", serverName: "Upsy", tool: "browser_navigate",
      description: "Navigate the browser to a URL or go back",
      inputSchema: { type: "object", properties: {
        url: { type: "string" }, back: { type: "boolean" } } },
      destructive: false },
    ...Array.from({ length: 95 }, (_, i) => ({
      serverId: "upsy-mcp", serverName: "Upsy", tool: `other_tool_${i}`,
      description: `Unrelated connected-app action ${i}`,
      inputSchema: { type: "object", properties: { q: { type: "string" } } },
      destructive: false,
    })),
  ];
  const d = customDispatcher(events, executed, candidates);
  const t0 = Date.now();
  const choice = await d.chooseTool({
    text: "search about google.com", source: "live", heardAt: Date.now(),
  });
  assert.equal(choice.tool, "browser_navigate");
  assert.equal(choice.decisionUsed, true);
  assert.ok(choice.schema.includes("url"), "chosen schema injected to Live");
  assert.equal(executed.length, 0, "Decision choosing must not execute");
  // Live emits execute_chosen with typed arguments:
  const out = await d.runLiveToolCall(choice.tool,
    { url: "https://www.google.com/search?q=google.com" },
    "search about google.com");
  assert.deepEqual(executed, [{
    tool: "browser_navigate",
    args: { url: "https://www.google.com/search?q=google.com" },
  }]);
  assert.ok(out.result, "compact result returns to Live");
  console.log(`sequence latency mock: choose+execute=${Date.now() - t0}ms (local, excl. model/network)`);
}

// 17) Cloud index: compact metadata only, retrieval ranks google first,
// all-cards vs shortlist token estimate.
{
  const tools = [
    { serverId: "upsy", serverName: "Upsy", tool: "browser_navigate",
      description: "Navigate browser to URL https://private.example.ts.net/mcp",
      inputSchema: { type: "object", properties: { url: { type: "string" } } },
      destructive: false },
    ...Array.from({ length: 95 }, (_, i) => ({
      serverId: "upsy", serverName: "Upsy", tool: `tool_${i}`,
      description: `Action ${i}`, inputSchema: { type: "object" }, destructive: false,
    })),
  ];
  const cloud = buildCloudToolIndex(tools);
  assert.equal(cloud.cards.length, 96);
  const serialized = JSON.stringify(cloud);
  assert.ok(!serialized.includes("inputSchema"), "no full schemas in cloud index");
  assert.ok(!/token|authorization/i.test(serialized), "no secret fields in cloud index");
  const top = retrieveTools(tools, "search about google.com", 16);
  assert.equal(top[0].tool.tool, "browser_navigate");
  const allTokens = estimateTokens(buildToolIndex(tools).map((c) => c.card).join("\n"));
  const shortTokens = estimateTokens(top.map((c) => c.card).join("\n"));
  assert.ok(shortTokens < allTokens / 3, "shortlist must be far cheaper than all cards");
  console.log(`index tokens estimate: all96cards=${allTokens} shortlist16=${shortTokens}`);
}

// 18) Latency fast path: obvious safe native call, zero Decision calls.
{
  fetchCalls = [];
  const events = []; const executed = [];
  const d = customDispatcher(events, executed, [{
    serverId: "upsy-mcp", serverName: "Upsy", tool: "browser_navigate",
    description: "Navigate the browser to a URL",
    inputSchema: { type: "object", properties: { url: { type: "string" } } },
    destructive: false,
  }]);
  const t0 = Date.now();
  await d.runLiveToolCall("browser_navigate",
    { url: "https://www.google.com/search?q=google.com" }, "search about google.com");
  const ms = Date.now() - t0;
  assert.equal(fetchCalls.length, 0);
  assert.ok(ms < 100, `fast path ${ms}ms must stay snappy locally`);
  console.log(`fast-path latency mock: ${ms}ms, Decision calls=0`);
}


globalThis.fetch = realFetch;
console.log("dispatch parallel mock tests passed (18)");
