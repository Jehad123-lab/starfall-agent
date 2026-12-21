// Starfall Computer v1 mocks (Shifat 2026-12-22): persistent per-account
// cloud workspace, built-in internal hand, internet on but private
// networks blocked, no secrets, spoken-yes for destructive actions.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  COMPUTER_LIMITS, COMPUTER_NETWORK_POLICY, applyComputerRunResult,
  computerStatus, deleteComputerFile, exportComputer, listComputerFiles,
  readComputerFile, resetComputer, restoreComputerSnapshot,
  sanitizeComputerPath, seedComputerWorkspace, snapshotComputer,
  validateBrowserUrl, browserRisk, writeComputerFile,
} from "../server/computer.ts";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");

// Seeded identity: instructions + notes, feels owned from minute one.
let ws = seedComputerWorkspace(1000);
const seeded = listComputerFiles(ws).map((f) => f.path);
assert.ok(seeded.includes("README.md"), seeded.join(","));
assert.ok(seeded.includes("notes/memory.md"));
assert.match(readComputerFile(ws, "README.md").text, /Starfall Computer/);
assert.equal(computerStatus(ws).files, seeded.length);

// Path safety: traversal, absolute, backslash, secret files refused.
for (const bad of ["../etc/passwd", "/etc/passwd", "a\\b", "a/../../b", ".env", "keys/id_rsa", "cert.pem", "", ".git/config", "node_modules/x.js"]) {
  assert.equal(sanitizeComputerPath(bad), null, bad);
}
assert.equal(sanitizeComputerPath("src/app.js"), "src/app.js");
assert.equal(sanitizeComputerPath("./src//app.js"), "src/app.js");

// Write/read round-trip; secret-looking content refused, normal code ok.
let r = writeComputerFile(ws, "src/app.js", "console.log('hi')\n", 2000);
assert.equal(r.ok, true); ws = r.workspace;
assert.equal(readComputerFile(ws, "src/app.js").text, "console.log('hi')\n");
r = writeComputerFile(ws, "leak.txt", "key is " + "AI" + "zaSyD1234567890abcdefghijklmnopqrstuv", 2000);
assert.equal(r.ok, false);
r = writeComputerFile(ws, "ok.js", "const token = readToken();\n", 2000);
assert.equal(r.ok, true); ws = r.workspace;
// Caps: oversized file refused.
r = writeComputerFile(ws, "big.txt", "x".repeat(COMPUTER_LIMITS.maxFileBytes + 1), 2000);
assert.equal(r.ok, false);

// Snapshot -> change -> restore brings files back; snapshots capped.
r = snapshotComputer(ws, "before", 3000); assert.equal(r.ok, true); ws = r.workspace;
const snapId = ws.snapshots[0].id;
ws = writeComputerFile(ws, "src/app.js", "changed\n", 4000).workspace;
r = restoreComputerSnapshot(ws, snapId, 5000); assert.equal(r.ok, true); ws = r.workspace;
assert.equal(readComputerFile(ws, "src/app.js").text, "console.log('hi')\n");
for (let i = 0; i < COMPUTER_LIMITS.maxSnapshots + 3; i++) {
  ws = snapshotComputer(ws, `s${i}`, 6000 + i).workspace;
}
assert.equal(ws.snapshots.length, COMPUTER_LIMITS.maxSnapshots);

// Run result: sandbox files saved back, junk/secret paths dropped, caps held.
const b64 = (s) => Buffer.from(s).toString("base64");
r = applyComputerRunResult(ws, [
  { path: "out/result.txt", contentB64: b64("done\n") },
  { path: "node_modules/pkg/index.js", contentB64: b64("junk") },
  { path: ".env", contentB64: b64("SECRET=1") },
  { path: "../escape.txt", contentB64: b64("no") },
], { command: "node src/app.js", exitCode: 0, at: 7000 });
assert.equal(r.ok, true); ws = r.workspace;
assert.equal(readComputerFile(ws, "out/result.txt").text, "done\n");
assert.equal(readComputerFile(ws, ".env"), null);
assert.equal(computerStatus(ws).lastRun.exitCode, 0);

// Export carries files, never snapshots' duplicates or secrets.
const exp = exportComputer(ws, 8000);
assert.ok(exp.files.some((f) => f.path === "out/result.txt"));
assert.ok(!JSON.stringify(exp).includes("SECRET=1"));

// Delete + reset are plain workspace ops (confirm enforced by API/client).
ws = deleteComputerFile(ws, "out/result.txt", 9000).workspace;
assert.equal(readComputerFile(ws, "out/result.txt"), null);
ws = resetComputer(ws, 10000).workspace;
assert.deepEqual(listComputerFiles(ws).map((f) => f.path), seeded);

// Internet ON, private networks OFF (Shifat 2026-12-22 01:19 Dhaka).
assert.deepEqual(COMPUTER_NETWORK_POLICY.allow, ["*"]);
for (const cidr of ["127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12",
  "192.168.0.0/16", "169.254.0.0/16", "100.64.0.0/10", "0.0.0.0/8"]) {
  assert.ok(COMPUTER_NETWORK_POLICY.subnets.deny.includes(cidr), cidr);
}

// Server endpoint: session-only, encrypted Blob, confirm gates, sandbox
// internet policy, no env/secrets passed in, bounded run.
assert.equal(existsSync(new URL("../api/computer.ts", import.meta.url)), true);
const api = read("../api/computer.ts");
assert.match(api, /readSession/);
assert.match(api, /encryptSecret/);
assert.match(api, /COMPUTER_NETWORK_POLICY/);
assert.match(api, /persistent: true/);
assert.ok(!/env:\s*\{/.test(api), "no env into sandbox");
assert.ok(!/process\.env\.(?!BLOB_READ_WRITE_TOKEN|AUTH_SECRET)/.test(api),
  "only store config env read, nothing passed to sandbox");
for (const action of ["list", "read", "write", "delete", "run", "snapshot", "restore", "reset", "export", "status"]) {
  assert.ok(api.includes(`"${action}"`), `api action ${action}`);
}
assert.match(api, /needs_confirmation/);

// Decision 2 tools: internal hand, not a connector; defaults unchanged.
const tools = read("../src/app-tools.ts");
for (const t of ["computer_list_files", "computer_read_file", "computer_write_file",
  "computer_run", "computer_snapshot", "computer_export",
  "computer_delete", "computer_restore", "computer_reset"]) {
  assert.ok(tools.includes(t), `tool ${t}`);
}
const app = read("../src/App.tsx");
assert.match(app, /\/api\/computer/);
assert.match(app, /park\(/);
const connectors = read("../src/connectors.ts");
assert.ok(!/id: "(computer|browser)"/.test(connectors),
  "computer/browser are not default connectors");

// Account delete also deletes the computer workspace.
assert.match(read("../api/_account.ts"), /computer\//);


// Cloud browser guards: public https only, private/metadata blocked,
// risky submit/send/pay/login classified for spoken yes / takeover.
for (const bad of ["http://127.0.0.1/admin", "https://localhost/x",
  "https://169.254.169.254/latest/meta-data", "https://10.0.0.5/",
  "https://192.168.1.1/", "file:///etc/passwd", "javascript:alert(1)",
  "https://metadata.google.internal/", "https://[::1]/", "not a url"]) {
  assert.equal(validateBrowserUrl(bad), null, bad);
}
assert.equal(validateBrowserUrl("https://example.com/path?q=1"), "https://example.com/path?q=1");
assert.equal(browserRisk("click", "Submit payment"), "confirm");
assert.equal(browserRisk("click", "Send message"), "confirm");
assert.equal(browserRisk("click", "Delete account"), "confirm");
assert.equal(browserRisk("click", "Read more"), "safe");
assert.equal(browserRisk("type", "password"), "takeover");
assert.equal(browserRisk("open", "https://example.com/login captcha"), "takeover");
const tools2 = read("../src/app-tools.ts");
for (const t of ["browser_open", "browser_read", "browser_screenshot", "browser_click", "browser_type"]) {
  assert.ok(tools2.includes(t), `browser tool ${t}`);
}
assert.match(api, /agent-browser/);
assert.match(api, /getOrCreate/);

console.log("test-computer: ok");
