// Backend all server cloud, GitHub OAuth (Shifat 2026-12-21):
// memory, schedules, chat history, MCP, Gemini key — one server home.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");

// Server endpoints exist for every backend piece.
for (const f of ["../api/upsy.ts", "../api/gemini.ts", "../api/connector.ts",
  "../api/decide.ts", "../api/account.ts", "../api/automation.ts", "../api/cron/run.ts"]) {
  assert.equal(existsSync(new URL(f, import.meta.url)), true, f);
}
// Account payload carries memory + schedules + thread + connectors.
const account = read("../api/account.ts");
for (const field of ["records", "schedules", "thread", "connectors"]) {
  assert.ok(account.includes(field), `account ${field}`);
}
// Gemini key: stored encrypted server-side, ephemeral Live token minted
// server-side, Decision runs server-side with the stored key.
const gemini = read("../api/gemini.ts");
assert.match(gemini, /encryptSecret\(key\)/);
assert.match(gemini, /live-token/);
assert.ok(!/json\(\{[^}]*key:/.test(gemini), "key never returned");
assert.match(read("../api/decide.ts"), /byokEnc/);
// MCP: generic connectors proxied with stored credential, Upsy canonical.
assert.match(read("../api/connector.ts"), /decryptSecret\(server\.tokenEnc\)/);
assert.match(read("../api/upsy.ts"), /freshUpsyAccess/);
// Browser: no Upsy secret names, key sentinel instead of key for Decision.
const app = read("../src/App.tsx");
assert.ok(!/upsy-api-key|upsy-oauth-token/.test(app.replace(/removeSecret\("upsy-[^"]+"\)/g, "")),
  "only legacy purge may name old client secrets");
assert.match(read("../src/gemini.ts"), /SERVER_KEY/);
assert.match(read("../src/mcp.ts"), /serverSide/);

console.log("test-backend: ok");
