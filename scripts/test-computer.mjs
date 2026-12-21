// Starfall Computer v1 mocks (Shifat 2026-12-22): persistent per-account
// cloud workspace, built-in internal hand, internet on but private
// networks blocked, no secrets, spoken-yes for destructive actions.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import {
  CHROMIUM_LITE, COMPUTER_LIMITS, COMPUTER_NETWORK_POLICY,
  applyComputerRunResult, chromiumLiteReadyScript, chromiumLiteSeedScript,
  computerStatus, deleteComputerFile, exportComputer, listComputerFiles,
  readComputerFile, resetComputer, restoreComputerSnapshot,
  sanitizeComputerPath, sanitizeComputerWorkspace, seedComputerWorkspace,
  snapshotComputer,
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

// Chromium Lite preinstall (Shifat 2026-12-22 01:28 Dhaka): pinned
// chrome-headless-shell + pinned agent-browser, hash-verified, seeded
// into a template sandbox snapshot BEFORE first use. Hard rule: no
// live install during a user task — runtime only checks the marker
// and fails plainly if the preinstalled browser is missing.
assert.match(CHROMIUM_LITE.shellVersion, /^\d+\.\d+\.\d+\.\d+$/);
assert.match(CHROMIUM_LITE.agentBrowserVersion, /^\d+\.\d+\.\d+$/);
assert.match(CHROMIUM_LITE.shellSha256, /^[0-9a-f]{64}$/);
assert.ok(CHROMIUM_LITE.templateName.includes("template"));
const seed = chromiumLiteSeedScript();
assert.ok(seed.includes(`agent-browser@${CHROMIUM_LITE.agentBrowserVersion}`));
assert.ok(seed.includes(CHROMIUM_LITE.shellVersion));
assert.ok(seed.includes("chrome-headless-shell-linux64.zip"));
assert.ok(seed.includes("sha256sum -c"), "download is hash-verified");
assert.ok(seed.includes(CHROMIUM_LITE.shellSha256));
assert.ok(!seed.includes("@latest") && !seed.includes("LATEST"), "no floating versions");
assert.ok(seed.includes("chromium-lite.json"), "seed writes a ready marker");
const ready = chromiumLiteReadyScript();
assert.ok(ready.includes("chromium-lite.json"));
assert.ok(ready.includes("chrome-headless-shell"));
assert.ok(!/install|curl|wget|apt-get|dnf/.test(ready),
  "ready check never installs or downloads");
// Template seeding happens in onCreate (provisioning), account
// sandboxes fork from the template, browser runtime never installs.
assert.match(api, /onCreate/);
assert.match(api, /Sandbox\.fork/);
assert.match(api, /CHROMIUM_LITE\.templateName/);
assert.match(api, /chromiumLiteSeedScript/);
assert.match(api, /chromiumLiteReadyScript/);
assert.ok(!api.includes("agent-browser install"),
  "no live browser install at runtime");
const ensureBody = api.slice(api.indexOf("async function ensureBrowser"),
  api.indexOf("const shQuote"));
assert.ok(!/npm install|apt-get|dnf install|curl|wget/.test(ensureBody),
  "ensureBrowser only checks the preinstall, never installs");
assert.match(api, /preinstalled|being prepared/i);
// Cron pre-provisions the template so first use is already warm.
assert.match(read("../api/cron.ts"), /provisionComputerTemplate|computer-template/);
// Lite base image (Shifat: go lite, ultra-minimize cost): node:24 is
// the smallest compatible managed image — Node included, Python/git/
// curl/unzip + Chromium libs preinstalled in the template seed.
// Universal carries 4 coding agents we do not need; Arch is rolling
// with no Node/Python and higher maintenance risk. 1 vCPU is enough
// for one browser/computer task and halves memory quota burn.
assert.equal(CHROMIUM_LITE.image, "vercel/sandbox/node:24");
assert.match(api, /image: CHROMIUM_LITE\.image/);
assert.match(api, /resources: \{ vcpus: 1 \}/);
for (const tool of ["python3", "git", "curl", "unzip"]) {
  assert.ok(seed.includes(tool), `seed preinstalls ${tool}`);
}
assert.ok(!api.includes("universal"), "no heavy universal image");
// Long compute inside Hobby quotas: checkpoint + stop between chunks,
// resume from saved workspace, plain pause at limit, no idle waits.
assert.match(api, /checkpointed/);
assert.match(api, /resumable/);
assert.ok(COMPUTER_LIMITS.browserTimeoutMs <= 90_000,
  "browser session cap keeps memory-seconds bounded");
assert.ok(COMPUTER_LIMITS.runTimeoutMs <= 30_000,
  "computer runs are resumable chunks, not idle sessions");
// Persistence must (Shifat): stop -> resume -> continue with the same
// files, browser state, snapshots, tools and long-job checkpoint.
// The encrypted Blob workspace is the durable copy; the persistent
// sandbox snapshot keeps installed tools + browser profile.
assert.match(api, /persistent: true/);
assert.match(api, /keepLastSnapshots: \{ count: 1/);
assert.match(api, /state load/);
assert.match(api, /state save/);
let persist = seedComputerWorkspace(1000);
persist = writeComputerFile(persist, "job/progress.txt", "step 3 of 9\n", 2000).workspace;
persist = snapshotComputer(persist, "checkpoint", 3000).workspace;
persist = {
  ...persist, tools: ["chromium-lite"],
  lastRun: { at: 4000, command: "make build", exitCode: 124 },
  browser: {
    stateB64: Buffer.from('{"cookies":["session=abc"]}').toString("base64"),
    lastUrl: "https://example.com/dashboard", updatedAt: 4000,
  },
};
// Stop: serialize exactly as the encrypted vault stores it. Resume:
// sanitize on load, then continue from the same state.
const resumed = sanitizeComputerWorkspace(
  JSON.parse(JSON.stringify(persist)), 5000);
assert.equal(readComputerFile(resumed, "job/progress.txt").text, "step 3 of 9\n");
assert.equal(resumed.browser.lastUrl, "https://example.com/dashboard");
assert.ok(Buffer.from(resumed.browser.stateB64, "base64").toString()
  .includes("session=abc"));
assert.equal(resumed.snapshots[0].label, "checkpoint");
assert.deepEqual(resumed.tools, ["chromium-lite"]);
assert.equal(resumed.lastRun.exitCode, 124);

console.log("test-computer: ok");
