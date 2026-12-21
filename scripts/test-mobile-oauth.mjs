// Mock-only mobile OAuth tests. No network, credentials, or real connector.
// Root causes covered (phone browser fails, desktop works):
// 1. PKCE verifier lived in per-tab sessionStorage; mobile OAuth returns in
//    a new tab / PWA / in-app-browser context where sessionStorage is empty.
// 2. Concurrent first use of the vault generated competing wrapping keys;
//    secrets encrypted under the losing key became unreadable ("Not connected").
// 3. Service-worker auto-reload could interrupt the OAuth return exchange.
import assert from "node:assert/strict";
import {
  clearPendingOAuth, isOAuthReturnUrl, loadPendingOAuth,
  PENDING_OAUTH_TTL_MS, savePendingOAuth, shouldDeferSwReload,
} from "../src/oauth-pending.ts";
import { createVaultKeyResolver } from "../src/vault-key.ts";

function mockStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

const pending = {
  serverId: "upsy", verifier: "v".repeat(43), state: "state-1",
  tokenEndpoint: "https://upsy.ai/api/oauth/token", clientId: "client-1",
  issuer: "https://upsy.ai", resource: "https://upsy.ai/connect",
  redirectUri: "https://starfall-agent.vercel.app/", createdAt: 1_000,
};

// 1a. Same-tab return (desktop): sessionStorage present.
{
  const local = mockStorage(); const session = mockStorage();
  savePendingOAuth(pending, { local, session });
  assert.deepEqual(loadPendingOAuth({ local, session }, 2_000), pending);
}
// 1b. Mobile return in a NEW tab/context: sessionStorage empty, localStorage kept.
{
  const local = mockStorage(); const session = mockStorage();
  savePendingOAuth(pending, { local, session });
  const freshSession = mockStorage(); // new tab: sessionStorage did not survive
  assert.deepEqual(loadPendingOAuth({ local, session: freshSession }, 2_000), pending);
}
// 1c. Expired pending is dropped, never replayed.
{
  const local = mockStorage(); const session = mockStorage();
  savePendingOAuth(pending, { local, session });
  assert.equal(loadPendingOAuth({ local, session }, 1_000 + PENDING_OAUTH_TTL_MS + 1), null);
  assert.equal(local.map.size, 0);
}
// 1d. Storage that throws (private mode / blocked) must not crash sign-in.
{
  const broken = {
    getItem: () => { throw new Error("blocked"); },
    setItem: () => { throw new Error("blocked"); },
    removeItem: () => { throw new Error("blocked"); },
  };
  const local = mockStorage();
  savePendingOAuth(pending, { local, session: broken });
  assert.deepEqual(loadPendingOAuth({ local, session: broken }, 2_000), pending);
  clearPendingOAuth({ local, session: broken });
  assert.equal(loadPendingOAuth({ local, session: broken }, 2_000), null);
}
// 1e. Corrupt pending JSON is ignored and cleared.
{
  const local = mockStorage({ "starfall-oauth": "{nope" });
  assert.equal(loadPendingOAuth({ local, session: mockStorage() }, 2_000), null);
  assert.equal(local.map.size, 0);
}

// 2a. Concurrent first use generates exactly one wrapping key.
{
  let stored = null; let generated = 0;
  const resolve = createVaultKeyResolver({
    load: async () => stored,
    save: async (k) => { await new Promise((r) => setTimeout(r, 5)); stored = k; },
    generate: async () => `key-${++generated}`,
  });
  const keys = await Promise.all([resolve(), resolve(), resolve(), resolve()]);
  assert.equal(generated, 1);
  assert.ok(keys.every((k) => k === "key-1"));
}
// 2b. Two tabs (two resolvers) sharing storage + a lock end up with one key.
{
  let stored = null; let generated = 0;
  let chain = Promise.resolve();
  const lock = (fn) => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; };
  const deps = () => ({
    load: async () => stored,
    save: async (k) => { await new Promise((r) => setTimeout(r, 5)); stored = k; },
    generate: async () => `key-${++generated}`,
    lock,
  });
  const tabA = createVaultKeyResolver(deps());
  const tabB = createVaultKeyResolver(deps());
  const [a, b] = await Promise.all([tabA(), tabB()]);
  assert.equal(generated, 1);
  assert.equal(a, b);
}
// 2c. Existing key is reused, never regenerated.
{
  const resolve = createVaultKeyResolver({
    load: async () => "existing",
    save: async () => { throw new Error("must not save"); },
    generate: async () => { throw new Error("must not generate"); },
  });
  assert.equal(await resolve(), "existing");
}

// 3. SW reload defers during OAuth return / pending sign-in, else proceeds.
assert.equal(isOAuthReturnUrl("?code=abc&state=xyz"), true);
assert.equal(isOAuthReturnUrl("?error=access_denied"), true);
assert.equal(isOAuthReturnUrl(""), false);
assert.equal(isOAuthReturnUrl("?utm_source=x"), false);
assert.equal(shouldDeferSwReload("?code=abc&state=xyz", false), true);
assert.equal(shouldDeferSwReload("", true), true);
assert.equal(shouldDeferSwReload("", false), false);

console.log("mobile-oauth mock tests passed");
