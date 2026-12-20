import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

// Fake pattern only (not a real key): matches the guard's google-key regex.
const FAKE = "AIza" + "A".repeat(24);

function runGuard(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "starfall-priv-"));
  mkdirSync(join(dir, "scripts"));
  writeFileSync(join(dir, "scripts/check-private.mjs"),
    readFileSync(join(process.cwd(), "scripts/check-private.mjs"), "utf8"));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), content);
  }
  return spawnSync(process.execPath, ["scripts/check-private.mjs"], { cwd: dir, encoding: "utf8" });
}

test("guard scans css and env.example, not just code files", () => {
  const css = runGuard({ "src/styles.css": `/* ${FAKE} */` });
  assert.equal(css.status, 1, `styles.css not scanned: ${css.stdout} ${css.stderr}`);
  const env = runGuard({ ".env.example": `KEY=${FAKE}` });
  assert.equal(env.status, 1, `.env.example not scanned: ${env.stdout} ${env.stderr}`);
});

test("clean tree still passes", () => {
  const clean = runGuard({ "src/styles.css": "body{}", ".env.example": "KEY=" });
  assert.equal(clean.status, 0, clean.stderr);
});
