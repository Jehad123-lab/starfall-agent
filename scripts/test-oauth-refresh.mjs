// Mock-only OAuth refresh tests. No network, credentials, or real connector.
// Root cause covered: Upsy access tokens last 15 minutes; without storing
// and rotating the 30-day refresh token, Starfall could never reconnect.
import assert from "node:assert/strict";
import {
  oauthExpiryMs, refreshOAuthToken, shouldRefreshOAuth,
} from "../src/oauth-refresh.ts";

// Expiry math + refresh window (refresh a minute early, never mid-call).
assert.equal(oauthExpiryMs(900, 1_000), 901_000);
assert.equal(oauthExpiryMs(undefined, 1_000), null);
assert.equal(shouldRefreshOAuth(901_000, 800_000), false);
assert.equal(shouldRefreshOAuth(901_000, 850_000), true);
assert.equal(shouldRefreshOAuth(null, 850_000), false);

function mockVault(seed) {
  const store = new Map(Object.entries(seed));
  return {
    store,
    load: async (name) => store.get(name) ?? null,
    save: async (name, value) => { store.set(name, value); },
    remove: async (name) => { store.delete(name); },
  };
}
const meta = JSON.stringify({
  clientId: "client-1",
  tokenEndpoint: "https://upsy.ai/api/oauth/token",
  resource: "https://upsy.ai/connect",
  expiresAt: 1_000,
});

// Rotation: new access returned, rotated refresh + expiry saved.
{
  const vault = mockVault({ "oauth-refresh:upsy": "refresh-old", "oauth-meta:upsy": meta });
  let seenBody = "";
  const fetchFn = async (_url, init) => {
    seenBody = String(init.body);
    return new Response(JSON.stringify({
      access_token: "access-new", refresh_token: "refresh-new", expires_in: 900,
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const token = await refreshOAuthToken("upsy", { ...vault, fetchFn, now: () => 2_000 });
  assert.equal(token, "access-new");
  assert.match(seenBody, /grant_type=refresh_token/);
  assert.match(seenBody, /refresh_token=refresh-old/);
  assert.match(seenBody, /client_id=client-1/);
  assert.equal(vault.store.get("oauth-refresh:upsy"), "refresh-new");
  assert.equal(JSON.parse(vault.store.get("oauth-meta:upsy")).expiresAt, 902_000);
}

// No refresh token stored (old sign-in): plain null, no network call.
{
  const vault = mockVault({});
  let calls = 0;
  const token = await refreshOAuthToken("upsy", {
    ...vault, fetchFn: async () => { calls += 1; throw new Error("must not call"); },
  });
  assert.equal(token, null);
  assert.equal(calls, 0);
}

// invalid_grant (refresh expired/revoked): clear it, plain null.
{
  const vault = mockVault({ "oauth-refresh:upsy": "refresh-dead", "oauth-meta:upsy": meta });
  const fetchFn = async () => new Response(
    JSON.stringify({ error: "invalid_grant" }), { status: 400 },
  );
  const token = await refreshOAuthToken("upsy", { ...vault, fetchFn });
  assert.equal(token, null);
  assert.equal(vault.store.has("oauth-refresh:upsy"), false);
  assert.equal(vault.store.has("oauth-meta:upsy"), false);
}

// Network failure keeps the refresh token for the next try.
{
  const vault = mockVault({ "oauth-refresh:upsy": "refresh-old", "oauth-meta:upsy": meta });
  const token = await refreshOAuthToken("upsy", {
    ...vault, fetchFn: async () => { throw new Error("offline"); },
  });
  assert.equal(token, null);
  assert.equal(vault.store.get("oauth-refresh:upsy"), "refresh-old");
}

// Concurrent refreshes share one attempt (rotating tokens must not race).
{
  const vault = mockVault({ "oauth-refresh:upsy": "refresh-old", "oauth-meta:upsy": meta });
  let calls = 0;
  const fetchFn = async () => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 20));
    return new Response(JSON.stringify({
      access_token: "access-new", refresh_token: "refresh-new", expires_in: 900,
    }), { status: 200 });
  };
  const deps = { ...vault, fetchFn };
  const results = await Promise.all([
    refreshOAuthToken("upsy", deps), refreshOAuthToken("upsy", deps),
    refreshOAuthToken("upsy", deps),
  ]);
  assert.deepEqual(results, ["access-new", "access-new", "access-new"]);
  assert.equal(calls, 1);
}

console.log("oauth-refresh mock tests passed");
