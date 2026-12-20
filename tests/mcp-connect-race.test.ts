import { test } from "node:test";
import assert from "node:assert/strict";
import { listMcpTools, disconnectMcp, type McpServerConfig } from "../src/mcp";

test("concurrent first connects open one session, not two", async () => {
  let initializes = 0;
  (globalThis as Record<string, unknown>).window = { location: { origin: "https://starfall.example" } };
  (globalThis as Record<string, unknown>).fetch = async (_url: unknown, init?: { body?: string }) => {
    const msg = JSON.parse(init?.body ?? "{}") as { id?: number; method?: string };
    if (msg.method === "initialize") {
      initializes++;
      await new Promise((r) => setTimeout(r, 20)); // slow handshake: race window
    }
    const result = msg.method === "tools/list"
      ? { tools: [{ name: "get_weather", description: "weather", inputSchema: { type: "object" } }] }
      : { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "fake", version: "1" } };
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: msg.id ?? null, result }), {
      status: 200,
      headers: { "content-type": "application/json", "mcp-session-id": `sess-${initializes}` },
    });
  };
  const server: McpServerConfig = {
    id: "srv-race", name: "Fake", url: "https://mcp.example.com/mcp",
    token: "", headers: "", proxyUrl: "", scopes: ["read"], paused: false,
    status: "not-tested", tools: [], note: "",
  };
  const [a, b] = await Promise.all([listMcpTools(server), listMcpTools(server)]);
  assert.equal(a.length, 1);
  assert.equal(b.length, 1);
  assert.equal(initializes, 1, `expected 1 initialize handshake, got ${initializes}`);
  await disconnectMcp(server.id);
});
