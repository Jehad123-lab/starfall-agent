import { test } from "node:test";
import assert from "node:assert/strict";
import handler from "../api/mcp";

// The relay must never fetch private/local targets. fetch is stubbed, so
// a 200 here means the guard let the target through to the network layer.
let fetched: string[] = [];
(globalThis as Record<string, unknown>).fetch = async (input: unknown) => {
  fetched.push(String(input));
  return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
};

const relay = (target: string) =>
  handler(new Request(`https://starfall.example/api/mcp?url=${encodeURIComponent(target)}`, { method: "GET" }));

test("private/local host spellings are blocked before fetch", async () => {
  const blocked = [
    "https://localhost/mcp",
    "https://localhost./mcp", // trailing-dot FQDN form of localhost
    "https://foo.localhost/mcp", // *.localhost resolves to loopback
    "https://printer.local./mcp",
    "https://metadata.google.internal./mcp",
    "https://127.0.0.1/mcp",
    "https://10.0.0.5/mcp",
    "https://[::1]/mcp",
  ];
  for (const target of blocked) {
    fetched = [];
    const res = await relay(target);
    assert.equal(res.status, 400, `${target} should be blocked, got ${res.status}`);
    assert.deepEqual(fetched, [], `${target} reached fetch`);
  }
});

test("public MCP hosts still relay", async () => {
  fetched = [];
  const res = await relay("https://mcp.example.com/mcp");
  assert.equal(res.status, 200);
  assert.equal(fetched.length, 1);
});
