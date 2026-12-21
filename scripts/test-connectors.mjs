// Unified connectors: only Upsy + pods by default, custom feature kept,
// cloud readiness honest (Upsy cloud vs pods need machine on).
import assert from "node:assert/strict";
import {
  DEFAULT_CONNECTORS, POD_PRESETS, unifyServers, catalogForServer,
  cloudLabel, isCloudUploadable, upsyUnifiedState,
} from "../src/connectors.ts";

// Default list = Upsy + 3 pods, each with instructions + links. Nothing else.
assert.deepEqual(DEFAULT_CONNECTORS.map((c) => c.id),
  ["upsy", "droidpod", "winpod", "browserpod"]);
for (const c of DEFAULT_CONNECTORS) {
  assert.ok(c.instructions.length >= 2, `${c.id} instructions`);
  assert.ok(c.links.length >= 1 && c.links.every((l) => l.url.startsWith("https://")), `${c.id} links`);
}
assert.equal(DEFAULT_CONNECTORS[0].cloud, "cloud");
assert.ok(DEFAULT_CONNECTORS.slice(1).every((c) => c.cloud === "device"));
assert.deepEqual(POD_PRESETS.map((p) => p.name),
  ["DroidPod (phone)", "WinPod (computer)", "BrowserPod (browser)"]);

// Unify: empty legacy presets dropped, pod presets ensured once,
// user customs + connected legacy + Upsy kept untouched.
const legacy = [
  { id: "a", name: "Phone", url: "", note: "Paste link from phone app." },
  { id: "b", name: "Other app", url: "", note: "Paste any connector link." },
  { id: "c", name: "Web automation (builders)", url: "", note: "x" },
  { id: "d", name: "Files, read-only (builders)", url: "", note: "x" },
  { id: "e", name: "Computer", url: "https://win.example/mcp", note: "" },
  { id: "f", name: "My custom", url: "https://custom.example/mcp", note: "" },
  { id: "upsy-mcp", name: "Upsy", url: "https://upsy.ai/connect", note: "" },
];
const unified = unifyServers(legacy);
const names = unified.map((s) => s.name);
assert.ok(!names.includes("Other app") && !names.some((n) => n.includes("builders")));
assert.ok(names.includes("My custom") && names.includes("Upsy"));
assert.ok(names.includes("Computer")); // connected legacy kept, never delete user data
for (const p of POD_PRESETS) assert.equal(names.filter((n) => n === p.name).length, 1, p.name);
// Idempotent.
assert.deepEqual(unifyServers(unified).map((s) => s.id), unified.map((s) => s.id));

// Catalog matching for instructions in the row body.
assert.equal(catalogForServer({ name: "WinPod (computer)" })?.id, "winpod");
assert.equal(catalogForServer({ name: "Computer" })?.id, "winpod");
assert.equal(catalogForServer({ name: "My custom" }), null);

// Cloud labels: honest about machine-off.
assert.match(cloudLabel({ id: "upsy-mcp", name: "Upsy" }, true), /cloud.*machine is off/i);
assert.match(cloudLabel({ id: "x", name: "WinPod (computer)" }, true), /machine on/i);
assert.match(cloudLabel({ id: "y", name: "My custom", url: "https://c.example/mcp" }, false), /cloud/i);

// Cloud upload: 15-min Upsy OAuth token must not go to cloud (dies, and its
// rotating refresh token must never be shared); Upsy API key + pods + customs may.
assert.equal(isCloudUploadable({ id: "upsy-mcp", url: "https://upsy.ai/connect", token: "oauth-access" }), false);
assert.equal(isCloudUploadable({ id: "upsy-mcp", url: "https://upsy.ai/connect", token: "upsy_sk_abc" }), true);
assert.equal(isCloudUploadable({ id: "p", url: "https://pod.example/mcp", token: "t" }), true);
assert.equal(isCloudUploadable({ id: "p", url: "", token: "" }), false);

// ONE Upsy connector (Shifat 2026-12-21 "Why 2 connector?"): device +
// cloud are one state, one pill, one next action. No second connector.
assert.deepEqual(upsyUnifiedState(false, false, null),
  { pill: "Not connected", cloudOn: false, action: "connect" });
assert.deepEqual(upsyUnifiedState(true, false, "oauth"),
  { pill: "Cloud off", cloudOn: false, action: "turn-on-cloud" });
assert.deepEqual(upsyUnifiedState(true, true, "oauth"),
  { pill: "Connected", cloudOn: true, action: "none" });
// API key uploads to cloud itself — already one connected connector.
assert.deepEqual(upsyUnifiedState(true, false, "api_key"),
  { pill: "Connected", cloudOn: true, action: "none" });
assert.deepEqual(upsyUnifiedState(false, true, null),
  { pill: "Cloud on", cloudOn: true, action: "connect" });
// Copy never presents a second "Upsy for cloud" connector.
for (const c of DEFAULT_CONNECTORS)
  for (const line of c.instructions) assert.ok(!/for cloud/i.test(line), line);
assert.ok(!/for cloud/i.test(cloudLabel({ id: "upsy-mcp", name: "Upsy" }, false)));

console.log("test-connectors: ok");
