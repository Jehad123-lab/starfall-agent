import { test } from "node:test";
import assert from "node:assert/strict";
import { callMcpTool, disconnectMcp, type McpServerConfig } from "../src/mcp";

test("tool-reported error is not retried — the tool already ran", async () => {
  let toolCalls = 0;
  (globalThis as Record<string, unknown>).window = { location: { origin: "https://starfall.example" } };
  (globalThis as Record<string, unknown>).fetch = async (_url: unknown, init?: { body?: string }) => {
    const msg = JSON.parse(init?.body ?? "{}") as { id?: number; method?: string };
    let result: unknown = { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "fake", version: "1" } };
    if (msg.method === "tools/call") {
      toolCalls++;
      // e.g. send_message reached the phone, then reported an error.
      result = { content: [{ type: "text", text: "send failed halfway" }], isError: true };
    }
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: msg.id ?? null, result }), {
      status: 200,
      headers: { "content-type": "application/json", "mcp-session-id": "sess-1" },
    });
  };
  const server: McpServerConfig = {
    id: "srv-retry", name: "Fake", url: "https://mcp.example.com/mcp",
    token: "", headers: "", proxyUrl: "", scopes: ["send"], paused: false,
    status: "not-tested", tools: [], note: "",
  };
  await assert.rejects(callMcpTool(server, "send_message", { text: "hi" }), /send failed halfway/);
  assert.equal(toolCalls, 1, `tool executed ${toolCalls} times for one call`);
  await disconnectMcp(server.id);
});
