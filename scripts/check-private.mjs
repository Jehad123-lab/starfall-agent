// Guard: fail build if private MCP URLs or secrets enter public code.
// Generic patterns only — never write a real private address here.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const PATTERNS = [
  { name: "private workers.dev MCP endpoint", re: /https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev\/mcp/i },
  { name: "tailscale private host", re: /https:\/\/[a-z0-9-]+\.tail[a-z0-9]+\.ts\.net/i },
  { name: "google api key", re: /AIza[0-9A-Za-z_-]{20,}/ },
  { name: "github token", re: /ghp_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}/ },
  { name: "private key block", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
];
const SKIP = new Set(["node_modules", "dist", ".git"]);
let bad = 0;
function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (/\.(ts|tsx|js|mjs|json|md|html|yml|yaml|webmanifest|css|txt|env|example)$/.test(name) || name.startsWith(".env")) {
      const text = readFileSync(path, "utf8");
      for (const { name: label, re } of PATTERNS) {
        // This guard file itself contains the patterns as regexes.
        if (path.endsWith("check-private.mjs")) continue;
        if (re.test(text)) { console.error(`PRIVATE PATTERN (${label}) in ${path}`); bad += 1; }
      }
    }
  }
}
walk(".");
if (bad) { console.error(`check-private: ${bad} violation(s)`); process.exit(1); }
console.log("check-private: clean");
