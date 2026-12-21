// Mock-only connecting tests. No network, credentials, or real connector.
import assert from "node:assert/strict";
import {
  TimeoutError, fetchWithTimeout, isAuthError, mcpRouteOrder,
  proxyHeaders, singleFlight, withTimeout,
} from "../src/connecting.ts";

// Hanging route rejects at the deadline instead of Connecting forever.
{
  let closed = false;
  await assert.rejects(
    withTimeout(new Promise(() => {}), 20, "Connector", () => { closed = true; }),
    (err) => err instanceof TimeoutError,
  );
  assert.equal(closed, true);
}
// Fast route resolves normally.
assert.equal(await withTimeout(Promise.resolve(7), 1000, "Connector"), 7);

// Duplicate concurrent connects share one attempt.
{
  const inFlight = new Map();
  let calls = 0;
  const start = () => singleFlight(inFlight, "upsy", async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return "client";
  });
  assert.deepEqual(await Promise.all([start(), start(), start()]), ["client", "client", "client"]);
  assert.equal(calls, 1);
  // After settle, a fresh attempt may run.
  assert.equal(await start(), "client");
  assert.equal(calls, 2);
}

// MCP SDK 401 lives in error.code, not the message.
assert.equal(isAuthError(Object.assign(new Error("Streamable HTTP error"), { code: 401 })), true);
assert.equal(isAuthError(new Error("invalid_token")), true);
assert.equal(isAuthError(new Error("Failed to fetch")), false);

// Proxy first for remote (no CORS on most MCP servers), direct for localhost.
assert.deepEqual(mcpRouteOrder(false), ["proxy", "direct"]);
assert.deepEqual(mcpRouteOrder(true), ["direct"]);

// Custom headers survive the relay via the prefix the relay unwraps.
assert.deepEqual(
  proxyHeaders({ Authorization: "Bearer mock", "X-Api-Key": "mock" }),
  { Authorization: "Bearer mock", "x-starfall-h-x-api-key": "mock" },
);

// fetch deadline aborts a hanging request.
{
  const realFetch = globalThis.fetch;
  globalThis.fetch = (_input, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener("abort", () => reject(new Error("aborted")));
  });
  await assert.rejects(fetchWithTimeout("https://mock.invalid", {}, 20), /aborted/);
  globalThis.fetch = realFetch;
}

console.log("connecting mock tests passed (7)");
