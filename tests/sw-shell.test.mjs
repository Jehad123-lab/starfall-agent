import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

function loadSw(fetchImpl) {
  const handlers = {};
  const puts = [];
  const self = {
    location: { origin: "https://starfall.example" },
    addEventListener: (name, fn) => { handlers[name] = fn; },
    skipWaiting: async () => {}, clients: { claim: async () => {} },
    registration: { showNotification: async () => {} },
  };
  const caches = {
    open: async () => ({ put: async (k, v) => puts.push([k, v.status]), addAll: async () => {} }),
    match: async () => undefined, keys: async () => [], delete: async () => true,
  };
  vm.runInNewContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"),
    { self, caches, fetch: fetchImpl, URL, console });
  return { handlers, puts };
}
const navigate = (handlers) => {
  let result;
  handlers.fetch({ request: { method: "GET", mode: "navigate", url: "https://starfall.example/" },
    respondWith: (p) => { result = p; } });
  return result;
};

test("error navigation does not poison the offline shell", async () => {
  const { handlers, puts } = loadSw(async () => new Response("oops", { status: 500 }));
  const res = await navigate(handlers);
  assert.equal(res.status, 500);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(puts, []);
});

test("ok navigation refreshes the offline shell", async () => {
  const { handlers, puts } = loadSw(async () => new Response("<html>app</html>", { status: 200 }));
  await navigate(handlers);
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(puts, [["/index.html", 200]]);
});
