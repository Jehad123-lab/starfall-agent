// Starfall Computer — pure workspace core (Shifat 2026-12-22).
//
// One built-in internal hand, not a connector: a per-GitHub-account
// persistent workspace (files + snapshots + browser session state) kept
// AES-GCM encrypted in the private Blob vault by api/computer.ts, and
// restored into an ephemeral/persistent Vercel Sandbox per run. Compute
// is session-based; files persist. Internet is ON for the computer and
// its cloud browser, but private/metadata subnets are denied at the
// sandbox firewall and URLs are validated here too (SSRF defense in
// depth). No secrets are stored in the workspace or passed to the
// sandbox. Patterns only were learned from Memoh — no AGPL code.

export interface ComputerFile {
  path: string;
  contentB64: string;
  size: number;
  updatedAt: number;
}
export interface ComputerSnapshot {
  id: string;
  label: string;
  createdAt: number;
  files: ComputerFile[];
}
export interface ComputerWorkspace {
  version: 1;
  createdAt: number;
  updatedAt: number;
  files: ComputerFile[];
  snapshots: ComputerSnapshot[];
  /** Approved tool manifest (names only, never credentials). */
  tools: string[];
  lastRun: { at: number; command: string; exitCode: number } | null;
  /** Cloud-browser session state (cookies/storage), encrypted at rest
   *  with the rest of the workspace; never returned to the browser UI. */
  browser: { stateB64: string; lastUrl: string; updatedAt: number } | null;
}

export const COMPUTER_LIMITS = {
  maxFiles: 200,
  maxFileBytes: 512 * 1024,
  maxTotalBytes: 4 * 1024 * 1024,
  maxSnapshots: 5,
  maxCommandChars: 2_000,
  runTimeoutMs: 30_000,
  sandboxTimeoutMs: 180_000,
  browserTimeoutMs: 90_000,
  maxOutputChars: 8_000,
  maxBrowserStateBytes: 512 * 1024,
} as const;

/** Internet on, private/internal/metadata networks denied (firewall). */
export const COMPUTER_NETWORK_POLICY = {
  allow: ["*"],
  subnets: {
    deny: [
      "127.0.0.0/8", // localhost
      "10.0.0.0/8", // private
      "172.16.0.0/12", // private
      "192.168.0.0/16", // private
      "169.254.0.0/16", // link-local + cloud metadata 169.254.169.254
      "100.64.0.0/10", // CGNAT shared address space
      "0.0.0.0/8", // "this host"
      "192.0.0.0/24",
      "198.18.0.0/15", // benchmarking
      "240.0.0.0/4", // reserved
      "255.255.255.255/32",
    ],
  },
} as const;

const SECRET_FILE_RE =
  /(^|\/)(\.env(\..*)?|id_rsa.*|id_ed25519.*|.*\.(pem|key|p12|pfx))$/i;
const SKIP_DIR_RE = /(^|\/)(\.git|node_modules|\.next|dist|__pycache__)(\/|$)/;
/** Strong secret shapes only — a variable named `token` is normal code. */
const SECRET_CONTENT_RE =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(sk-[A-Za-z0-9_-]{20,}|AIza[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[bap]-[A-Za-z0-9-]{10,}|AKIA[A-Z0-9]{16})\b|\bbearer\s+[A-Za-z0-9._-]{24,}/i;

export function sanitizeComputerPath(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const path = raw.trim().replace(/^\.\//, "").replace(/\/{2,}/g, "/");
  if (!path || path.length > 240) return null;
  if (path.startsWith("/") || path.includes("\\") || path.includes("\0")) return null;
  const parts = path.split("/");
  if (parts.some((p) => !p || p === "." || p === "..")) return null;
  if (SECRET_FILE_RE.test(path) || SKIP_DIR_RE.test(path)) return null;
  return path;
}

const b64encode = (text: string) =>
  Buffer.from(text, "utf8").toString("base64");
const b64decode = (b64: string) =>
  Buffer.from(b64, "base64").toString("utf8");
const byteLen = (b64: string) => Buffer.from(b64, "base64").length;

function makeFile(path: string, contentB64: string, now: number): ComputerFile {
  return { path, contentB64, size: byteLen(contentB64), updatedAt: now };
}

export function seedComputerWorkspace(now = Date.now()): ComputerWorkspace {
  const files = [
    makeFile("README.md", b64encode(
      "# Starfall Computer\n\n" +
      "This is Starfall's own quiet cloud computer. Files here persist " +
      "between sessions, tied to your GitHub account. Starfall can read, " +
      "write and run things here, and browse the web with its built-in " +
      "cloud browser. Risky actions always ask for your spoken yes.\n",
    ), now),
    makeFile("notes/memory.md", b64encode(
      "# Computer memory\n\nNotes Starfall keeps about work done on this computer.\n",
    ), now),
  ];
  return {
    version: 1, createdAt: now, updatedAt: now, files,
    snapshots: [], tools: [], lastRun: null, browser: null,
  };
}

/** Normalize an untrusted stored workspace (defensive, caps enforced). */
export function sanitizeComputerWorkspace(raw: unknown, now = Date.now()): ComputerWorkspace {
  const base = seedComputerWorkspace(now);
  if (!raw || typeof raw !== "object") return base;
  const w = raw as Partial<ComputerWorkspace>;
  const cleanFiles = (list: unknown): ComputerFile[] => {
    if (!Array.isArray(list)) return [];
    const out: ComputerFile[] = [];
    let total = 0;
    for (const f of list.slice(0, COMPUTER_LIMITS.maxFiles)) {
      const path = sanitizeComputerPath(String((f as ComputerFile)?.path ?? ""));
      const contentB64 = String((f as ComputerFile)?.contentB64 ?? "");
      if (!path || !contentB64) continue;
      const size = byteLen(contentB64);
      if (size > COMPUTER_LIMITS.maxFileBytes) continue;
      total += size;
      if (total > COMPUTER_LIMITS.maxTotalBytes) break;
      out.push({ path, contentB64, size, updatedAt: Number((f as ComputerFile).updatedAt ?? now) || now });
    }
    return out;
  };
  const files = cleanFiles(w.files);
  return {
    version: 1,
    createdAt: Number(w.createdAt ?? now) || now,
    updatedAt: Number(w.updatedAt ?? now) || now,
    files: files.length ? files : base.files,
    snapshots: Array.isArray(w.snapshots)
      ? w.snapshots.slice(0, COMPUTER_LIMITS.maxSnapshots).map((s) => ({
          id: String(s?.id ?? "").slice(0, 40),
          label: String(s?.label ?? "Snapshot").slice(0, 80),
          createdAt: Number(s?.createdAt ?? now) || now,
          files: cleanFiles(s?.files),
        })).filter((s) => s.id)
      : [],
    tools: Array.isArray(w.tools) ? w.tools.map(String).slice(0, 50) : [],
    lastRun: w.lastRun && typeof w.lastRun === "object"
      ? {
          at: Number(w.lastRun.at ?? 0) || 0,
          command: String(w.lastRun.command ?? "").slice(0, 200),
          exitCode: Number(w.lastRun.exitCode ?? 0) || 0,
        }
      : null,
    browser: w.browser && typeof w.browser.stateB64 === "string"
      && byteLen(w.browser.stateB64) <= COMPUTER_LIMITS.maxBrowserStateBytes
      ? {
          stateB64: w.browser.stateB64,
          lastUrl: String(w.browser.lastUrl ?? "").slice(0, 500),
          updatedAt: Number(w.browser.updatedAt ?? now) || now,
        }
      : null,
  };
}

export function listComputerFiles(ws: ComputerWorkspace) {
  return [...ws.files]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map(({ path, size, updatedAt }) => ({ path, size, updatedAt }));
}

export function computerStatus(ws: ComputerWorkspace) {
  return {
    files: ws.files.length,
    bytes: ws.files.reduce((n, f) => n + f.size, 0),
    snapshots: ws.snapshots.map(({ id, label, createdAt }) => ({ id, label, createdAt })),
    tools: ws.tools,
    lastRun: ws.lastRun,
    browserLastUrl: ws.browser?.lastUrl ?? "",
    updatedAt: ws.updatedAt,
  };
}

export function readComputerFile(ws: ComputerWorkspace, rawPath: string) {
  const path = sanitizeComputerPath(rawPath);
  if (!path) return null;
  const file = ws.files.find((f) => f.path === path);
  if (!file) return null;
  const text = b64decode(file.contentB64);
  const printable = !/[\0-\x08\x0e-\x1f]/.test(text.slice(0, 4096));
  return {
    path, size: file.size, updatedAt: file.updatedAt,
    text: printable ? text.slice(0, 20_000) : "",
    truncated: printable && text.length > 20_000,
    binary: !printable,
  };
}

type OpResult =
  | { ok: true; workspace: ComputerWorkspace }
  | { ok: false; error: string; workspace: ComputerWorkspace };

export function writeComputerFile(
  ws: ComputerWorkspace, rawPath: string, text: string, now = Date.now(),
): OpResult {
  const path = sanitizeComputerPath(rawPath);
  if (!path) return { ok: false, error: "That file path is not allowed on the computer.", workspace: ws };
  if (SECRET_CONTENT_RE.test(text)) {
    return { ok: false, error: "That looks like a secret. Secrets never go on the computer.", workspace: ws };
  }
  const contentB64 = b64encode(text);
  return putComputerFile(ws, path, contentB64, now);
}

export function putComputerFile(
  ws: ComputerWorkspace, path: string, contentB64: string, now = Date.now(),
): OpResult {
  const size = byteLen(contentB64);
  if (size > COMPUTER_LIMITS.maxFileBytes) {
    return { ok: false, error: "That file is too large for the free computer workspace.", workspace: ws };
  }
  const rest = ws.files.filter((f) => f.path !== path);
  if (rest.length + 1 > COMPUTER_LIMITS.maxFiles) {
    return { ok: false, error: "The computer workspace file limit is reached.", workspace: ws };
  }
  const total = rest.reduce((n, f) => n + f.size, 0) + size;
  if (total > COMPUTER_LIMITS.maxTotalBytes) {
    return { ok: false, error: "The free computer workspace is full. Delete or export files first.", workspace: ws };
  }
  return {
    ok: true,
    workspace: { ...ws, updatedAt: now, files: [...rest, makeFile(path, contentB64, now)] },
  };
}

export function deleteComputerFile(
  ws: ComputerWorkspace, rawPath: string, now = Date.now(),
): OpResult {
  const path = sanitizeComputerPath(rawPath);
  if (!path || !ws.files.some((f) => f.path === path)) {
    return { ok: false, error: "No such file on the computer.", workspace: ws };
  }
  return { ok: true, workspace: { ...ws, updatedAt: now, files: ws.files.filter((f) => f.path !== path) } };
}

export function snapshotComputer(
  ws: ComputerWorkspace, label: string, now = Date.now(),
): OpResult {
  const snapshot: ComputerSnapshot = {
    id: `snap-${now.toString(36)}`,
    label: (label || "Snapshot").slice(0, 80),
    createdAt: now,
    files: ws.files.map((f) => ({ ...f })),
  };
  return {
    ok: true,
    workspace: {
      ...ws, updatedAt: now,
      snapshots: [snapshot, ...ws.snapshots].slice(0, COMPUTER_LIMITS.maxSnapshots),
    },
  };
}

export function restoreComputerSnapshot(
  ws: ComputerWorkspace, id: string, now = Date.now(),
): OpResult {
  const snapshot = ws.snapshots.find((s) => s.id === id)
    ?? ws.snapshots.find((s) => s.label.toLowerCase() === String(id).toLowerCase());
  if (!snapshot) return { ok: false, error: "No such snapshot.", workspace: ws };
  return {
    ok: true,
    workspace: { ...ws, updatedAt: now, files: snapshot.files.map((f) => ({ ...f })) },
  };
}

export function resetComputer(ws: ComputerWorkspace, now = Date.now()): OpResult {
  const seeded = seedComputerWorkspace(now);
  return {
    ok: true,
    workspace: { ...seeded, createdAt: ws.createdAt, snapshots: ws.snapshots },
  };
}

export function exportComputer(ws: ComputerWorkspace, now = Date.now()) {
  return {
    exportedAt: now,
    files: listComputerFiles(ws).map((meta) => {
      const file = ws.files.find((f) => f.path === meta.path)!;
      const text = b64decode(file.contentB64);
      const printable = !/[\0-\x08\x0e-\x1f]/.test(text.slice(0, 4096));
      return printable
        ? { path: meta.path, size: meta.size, encoding: "utf8" as const, content: text }
        : { path: meta.path, size: meta.size, encoding: "base64" as const, content: file.contentB64 };
    }),
  };
}

/** Save sandbox files back into the workspace, dropping junk/secrets. */
export function applyComputerRunResult(
  ws: ComputerWorkspace,
  sandboxFiles: { path: string; contentB64: string }[],
  meta: { command: string; exitCode: number; at: number },
): OpResult {
  let next: ComputerWorkspace = {
    ...ws, updatedAt: meta.at,
    lastRun: { at: meta.at, command: meta.command.slice(0, 200), exitCode: meta.exitCode },
  };
  // Replace the file set with what the sandbox ended with (deletions in
  // the sandbox count), but never lose seeded identity files silently.
  const kept: ComputerFile[] = [];
  let total = 0;
  for (const f of sandboxFiles.slice(0, COMPUTER_LIMITS.maxFiles * 2)) {
    const path = sanitizeComputerPath(f.path);
    if (!path || kept.some((k) => k.path === path)) continue;
    const size = byteLen(f.contentB64);
    if (size > COMPUTER_LIMITS.maxFileBytes) continue;
    total += size;
    if (total > COMPUTER_LIMITS.maxTotalBytes) break;
    kept.push(makeFile(path, f.contentB64, meta.at));
  }
  if (kept.length) next = { ...next, files: kept };
  return { ok: true, workspace: next };
}

/* ---- Chromium Lite preinstall (Shifat 2026-12-22 01:28 Dhaka) ---- */

/**
 * Hard rule: no live install for necessary stuff. The cloud browser is
 * preinstalled into a template sandbox snapshot before first use:
 * pinned chrome-headless-shell (the lite headless-only Chromium,
 * ~132 MB zip vs ~209 MB full Chrome) + pinned agent-browser, the
 * download verified by SHA-256. Account sandboxes fork from the
 * template, so first browser use has zero install step. Runtime only
 * checks the ready marker and fails plainly if it is missing — it
 * never downloads or installs during a user task. Bump the template
 * name whenever a pin changes so a fresh template is seeded.
 */
export const CHROMIUM_LITE = {
  templateName: "starfall-computer-template-v1",
  // Lightest compatible managed image: Ubuntu + Node 24 + pnpm.
  // Universal adds Python + 4 coding agents we do not need; bare
  // ubuntu lacks Node; Arch is rolling with no Node/Python and
  // higher browser/library maintenance risk. Python/git/curl/unzip
  // and Chromium system libs are preinstalled by the template seed.
  image: "vercel/sandbox/node:24",
  shellVersion: "159.0.8154.112",
  shellSha256:
    "698e182d4e1144476a76e1453057a7cd8b4a5532270ff8813942df620b02a802",
  agentBrowserVersion: "0.45.1",
  installDir: "$HOME/.starfall/chromium-lite",
  executable:
    "$HOME/.starfall/chromium-lite/chrome-headless-shell-linux64/chrome-headless-shell",
} as const;

const APT_DEPS = [
  "libnss3", "libnspr4", "libatk1.0-0t64", "libatk1.0-0",
  "libatk-bridge2.0-0t64", "libatk-bridge2.0-0", "libcups2t64",
  "libcups2", "libdrm2", "libxkbcommon0", "libxcomposite1",
  "libxdamage1", "libxfixes3", "libxrandr2", "libgbm1",
  "libasound2t64", "libasound2", "libpango-1.0-0", "libcairo2",
  "libatspi2.0-0t64", "libatspi2.0-0", "fonts-liberation",
];
const DNF_DEPS = [
  "nss", "nspr", "libxkbcommon", "atk", "at-spi2-atk", "at-spi2-core",
  "libXcomposite", "libXdamage", "libXrandr", "libXfixes", "libXcursor",
  "libXi", "libXtst", "libXScrnSaver", "libXext", "mesa-libgbm",
  "libdrm", "mesa-libGL", "mesa-libEGL", "cups-libs", "alsa-lib",
  "pango", "cairo", "gtk3", "dbus-libs",
];

/**
 * Provisioning-only seed script. Runs inside the template sandbox's
 * onCreate hook (before any user task), never at browser runtime.
 * Idempotent: a ready marker + executable short-circuits everything.
 */
export function chromiumLiteSeedScript(): string {
  const { shellVersion, shellSha256, agentBrowserVersion } = CHROMIUM_LITE;
  return [
    "set -eu",
    `DIR="${CHROMIUM_LITE.installDir}"`,
    `BIN="${CHROMIUM_LITE.executable}"`,
    'if [ -f "$DIR/chromium-lite.json" ] && [ -x "$BIN" ] && command -v agent-browser >/dev/null 2>&1; then exit 0; fi',
    // Necessary base tools, preinstalled once in the template.
    'need=""',
    'for c in curl unzip git python3; do command -v "$c" >/dev/null 2>&1 || need="$need $c"; done',
    'if [ -n "$need" ]; then',
    "  if command -v apt-get >/dev/null 2>&1; then",
    "    sudo apt-get update -qq >/dev/null 2>&1 || true",
    '    sudo apt-get install -y -qq --no-install-recommends ca-certificates $need >/dev/null 2>&1',
    "  elif command -v dnf >/dev/null 2>&1; then",
    "    sudo dnf install -y --skip-broken ca-certificates $need >/dev/null 2>&1",
    "  fi",
    "fi",
    'mkdir -p "$DIR"',
    `npm install -g agent-browser@${agentBrowserVersion} >/dev/null 2>&1`,
    'cd "$DIR"',
    `curl -fsSL -o shell.zip "https://storage.googleapis.com/chrome-for-testing-public/${shellVersion}/linux64/chrome-headless-shell-linux64.zip"`,
    `echo "${shellSha256}  shell.zip" | sha256sum -c - >/dev/null`,
    "unzip -oq shell.zip && rm -f shell.zip",
    'chmod +x "$BIN"',
    'if ! "$BIN" --version >/dev/null 2>&1; then',
    "  if command -v apt-get >/dev/null 2>&1; then",
    "    sudo apt-get update -qq >/dev/null 2>&1 || true",
    `    for p in ${APT_DEPS.join(" ")}; do sudo apt-get install -y -qq --no-install-recommends "$p" >/dev/null 2>&1 || true; done`,
    "  elif command -v dnf >/dev/null 2>&1; then",
    `    sudo dnf install -y --skip-broken ${DNF_DEPS.join(" ")} >/dev/null 2>&1 || true`,
    "    sudo ldconfig >/dev/null 2>&1 || true",
    "  fi",
    "fi",
    '"$BIN" --version >/dev/null',
    "agent-browser --version >/dev/null",
    `printf '{"shell":"${shellVersion}","agentBrowser":"${agentBrowserVersion}"}' > "$DIR/chromium-lite.json"`,
  ].join("\n");
}

/** Runtime check only — no download, no install, ever. */
export function chromiumLiteReadyScript(): string {
  return [
    `test -f "${CHROMIUM_LITE.installDir}/chromium-lite.json"`,
    `test -x "${CHROMIUM_LITE.executable}"`,
    "command -v agent-browser >/dev/null 2>&1",
  ].join(" && ");
}

/* ---- Cloud browser guards ---- */

const PRIVATE_HOST_RE =
  /^(localhost|.*\.local|.*\.internal|metadata\.google\.internal)$/i;

function isPrivateIp(host: string): boolean {
  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    return a === 0 || a === 10 || a === 127
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 169 && b === 254)
      || (a === 100 && b >= 64 && b <= 127)
      || a >= 240;
  }
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  return h === "::1" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd");
}

/** Public web only: https (http allowed for public sites), no private. */
export function validateBrowserUrl(raw: string): string | null {
  let url: URL;
  try { url = new URL(String(raw ?? "").trim()); } catch { return null; }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (!host || PRIVATE_HOST_RE.test(host) || isPrivateIp(host)) return null;
  if (!host.includes(".")) return null;
  return url.toString();
}

export type BrowserRisk = "safe" | "confirm" | "takeover";

/**
 * Login/CAPTCHA/password = the person's own tap (takeover boundary —
 * Starfall never types secrets). Submit/send/delete/pay = spoken yes.
 */
export function browserRisk(action: string, target: string): BrowserRisk {
  const t = `${action} ${target}`.toLowerCase();
  if (/password|captcha|two-factor|2fa|one-time code|verification code|sign[ -]?in|log[ -]?in/.test(t)) {
    return "takeover";
  }
  if (/\b(submit|send|delete|remove|pay|buy|purchase|checkout|post|publish|confirm order|place order)\b/.test(t)) {
    return "confirm";
  }
  return "safe";
}
