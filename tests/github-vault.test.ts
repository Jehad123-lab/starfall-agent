import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolveVault } from "../api/_cloud";
import { sessionCookie } from "../api/_auth";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function identityFor(sub: string, secret: string) {
  process.env.AUTH_SECRET = secret;
  const cookie = (await sessionCookie({ sub, login: "someone", name: "S", avatar: "" })).split(";")[0];
  const req = new Request("https://starfall.example/api/automation?mode=github", { headers: { cookie } });
  return resolveVault(req);
}

test("github vault auth is not derivable from the public GitHub id", async () => {
  const id = await identityFor("12345678", "server-secret-one");
  assert.ok(id);
  // Attacker knows only the public numeric GitHub id:
  assert.notEqual(id.auth, sha("starfall-auth:github:12345678"));
  assert.match(id.vault, /^[a-f0-9]{32,64}$/);
  assert.ok(id.auth.length >= 32);
});

test("auth is deterministic per secret and rotates with the secret", async () => {
  const a = await identityFor("12345678", "server-secret-one");
  const b = await identityFor("12345678", "server-secret-one");
  const c = await identityFor("12345678", "server-secret-two");
  assert.equal(a?.auth, b?.auth);
  assert.notEqual(a?.auth, c?.auth);
  assert.equal(a?.vault, c?.vault); // locator stays stable
});
