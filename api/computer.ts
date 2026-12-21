// Starfall Computer API — full server side, GitHub OAuth account.
// Built-in internal hand (not a connector): persistent per-account
// workspace encrypted in private Blob, restored into a Vercel Sandbox
// per run; cloud browser = headless Chromium (agent-browser) in the
// same sandbox with a persistent profile + encrypted session state.
// Internet ON; private/metadata subnets denied at the sandbox firewall
// and URLs validated server-side. No env/secrets passed into the
// sandbox. Hobby is hard-capped: quota exhaustion pauses creation with
// no charge and no paid overage path is enabled anywhere here.
import { Sandbox } from "@vercel/sandbox";
import { del, get, put } from "@vercel/blob";
import { readSession, sha256Hex } from "./_auth.js";
import {
  clientIp, decryptSecret, encryptSecret, json, rateLimited,
} from "./_cloud.js";
import {
  COMPUTER_LIMITS, COMPUTER_NETWORK_POLICY, applyComputerRunResult,
  browserRisk, computerStatus, deleteComputerFile, exportComputer,
  listComputerFiles, putComputerFile, readComputerFile, resetComputer,
  restoreComputerSnapshot, sanitizeComputerWorkspace, seedComputerWorkspace,
  snapshotComputer, validateBrowserUrl, writeComputerFile,
  type ComputerWorkspace,
} from "../server/computer.js";

const WORKDIR = "/tmp/starfall-workspace";
const PROFILE_DIR = "/tmp/starfall-browser-profile";
const STATE_PATH = "/tmp/starfall-browser-state.json";
const SHOT_PATH = "/tmp/starfall-screenshot.png";

async function computerVault(sub: string): Promise<string> {
  return (await sha256Hex(`starfall-computer:github:${sub}`)).slice(0, 40);
}

async function loadWorkspace(sub: string): Promise<ComputerWorkspace> {
  const vault = await computerVault(sub);
  try {
    const result = await get(`computer/${vault}.json`, { access: "private" });
    if (result?.statusCode === 200 && result.stream) {
      const stored = JSON.parse(await new Response(result.stream).text()) as { enc?: string };
      const plain = stored.enc ? await decryptSecret(stored.enc) : "";
      if (plain) return sanitizeComputerWorkspace(JSON.parse(plain));
    }
  } catch { /* first boot seeds below */ }
  return seedComputerWorkspace();
}

async function saveWorkspace(sub: string, ws: ComputerWorkspace): Promise<void> {
  const vault = await computerVault(sub);
  const enc = await encryptSecret(JSON.stringify(ws));
  await put(`computer/${vault}.json`, JSON.stringify({ enc, updatedAt: ws.updatedAt, version: 1 }), {
    access: "private", allowOverwrite: true, addRandomSuffix: false,
    contentType: "application/json", cacheControlMaxAge: 0,
  });
}

export async function deleteComputer(sub: string): Promise<void> {
  const vault = await computerVault(sub);
  await del(`computer/${vault}.json`).catch(() => undefined);
}

type Box = Awaited<ReturnType<typeof Sandbox.getOrCreate>>;

async function openSandbox(sub: string): Promise<Box> {
  const vault = await computerVault(sub);
  return Sandbox.getOrCreate({
    name: `starfall-computer-${vault}`,
    timeout: 240_000,
    resources: { vcpus: 2 },
    networkPolicy: COMPUTER_NETWORK_POLICY as never,
    persistent: true,
    keepLastSnapshots: { count: 1, deleteEvicted: true },
    tags: { app: "starfall", purpose: "computer" },
  });
}

async function restoreFiles(box: Box, ws: ComputerWorkspace): Promise<void> {
  await box.mkDir(WORKDIR).catch(() => undefined);
  if (ws.files.length) {
    await box.writeFiles(ws.files.map((f) => ({
      path: `${WORKDIR}/${f.path}`,
      content: Buffer.from(f.contentB64, "base64"),
    })));
  }
}

async function collectFiles(box: Box) {
  const listing = await box.runCommand("sh", ["-c",
    `cd ${WORKDIR} && find . -type f -size -${COMPUTER_LIMITS.maxFileBytes}c ` +
    `-not -path './node_modules/*' -not -path './.git/*' | head -${COMPUTER_LIMITS.maxFiles}`],
    { timeoutMs: 15_000 });
  const paths = (await listing.stdout()).split("\n")
    .map((p) => p.trim().replace(/^\.\//, "")).filter(Boolean);
  const files: { path: string; contentB64: string }[] = [];
  for (const path of paths) {
    const buf = await box.readFileToBuffer({ path: `${WORKDIR}/${path}` }).catch(() => null);
    if (buf) files.push({ path, contentB64: buf.toString("base64") });
  }
  return files;
}

const freeLimit = () => json({
  error: "The free cloud computer could not start right now. It may be at the free limit; try again later. Nothing was charged.",
}, 502);

async function runInComputer(sub: string, ws: ComputerWorkspace, command: string) {
  let box: Box | null = null;
  try {
    box = await openSandbox(sub);
    await restoreFiles(box, ws);
    const result = await box.runCommand({
      cmd: "sh", args: ["-c", command],
      cwd: WORKDIR, timeoutMs: COMPUTER_LIMITS.runTimeoutMs,
    });
    const [stdout, stderr] = await Promise.all([result.stdout(), result.stderr()]);
    const files = await collectFiles(box);
    const applied = applyComputerRunResult(ws, files, {
      command, exitCode: result.exitCode, at: Date.now(),
    });
    await saveWorkspace(sub, applied.workspace);
    return json({
      ok: result.exitCode === 0, exitCode: result.exitCode,
      stdout: stdout.slice(0, COMPUTER_LIMITS.maxOutputChars),
      stderr: stderr.slice(0, COMPUTER_LIMITS.maxOutputChars),
      status: computerStatus(applied.workspace),
    });
  } catch {
    return freeLimit();
  } finally {
    await box?.stop().catch(() => undefined);
  }
}

/** Install agent-browser + Chromium once per persistent sandbox. */
async function ensureBrowser(box: Box): Promise<boolean> {
  const check = await box.runCommand("sh", ["-c", "command -v agent-browser"],
    { timeoutMs: 10_000 }).catch(() => null);
  if (check && check.exitCode === 0) return true;
  const install = await box.runCommand("sh", ["-c",
    "npm install -g agent-browser >/dev/null 2>&1 && " +
    "(agent-browser install --with-deps >/dev/null 2>&1 || agent-browser install >/dev/null 2>&1) && " +
    "command -v agent-browser"],
    { timeoutMs: COMPUTER_LIMITS.browserTimeoutMs }).catch(() => null);
  return Boolean(install && install.exitCode === 0);
}

const shQuote = (value: string) => `'${value.replaceAll("'", "'\\''")}'`;

async function browserAction(
  sub: string, ws: ComputerWorkspace,
  action: string, args: Record<string, unknown>,
) {
  const url = typeof args.url === "string" && args.url
    ? validateBrowserUrl(args.url)
    : ws.browser?.lastUrl
      ? validateBrowserUrl(ws.browser.lastUrl)
      : null;
  const target = String(args.target ?? args.selector ?? args.text ?? "");
  const risk = browserRisk(action, `${target} ${url ?? ""}`);
  if (risk === "takeover") {
    return json({
      error: "This needs your own tap: Starfall never types passwords, codes or CAPTCHAs. Open the site on your device, sign in there, then ask me again.",
      needs_takeover: true,
    }, 409);
  }
  if (risk === "confirm" && args.confirmed !== true) {
    return json({ error: "Say yes first, then I will do that in the cloud browser.", needs_confirmation: true }, 409);
  }
  if ((action === "browser_open" || action === "browser_read" || action === "browser_screenshot") && !url) {
    return json({ error: "Give me a public web link (https://…) to open." }, 400);
  }

  let box: Box | null = null;
  try {
    box = await openSandbox(sub);
    if (!(await ensureBrowser(box))) return freeLimit();
    // Restore encrypted session state (cookies/storage) if we have it.
    if (ws.browser?.stateB64) {
      await box.writeFiles([{
        path: STATE_PATH,
        content: Buffer.from(ws.browser.stateB64, "base64"),
      }]).catch(() => undefined);
    }
    const ab = `agent-browser --profile ${PROFILE_DIR}`;
    const steps: string[] = [];
    if (ws.browser?.stateB64) steps.push(`${ab} state load ${STATE_PATH} >/dev/null 2>&1 || true`);
    if (url) steps.push(`${ab} open ${shQuote(url)}`);
    if (action === "browser_click") {
      if (!target) return json({ error: "What should I click? Give the element ref or text from a read first." }, 400);
      steps.push(`${ab} click ${shQuote(target)}`);
    }
    if (action === "browser_type") {
      const text = String(args.text ?? "");
      if (!target || !text) return json({ error: "Tell me which field and what to type." }, 400);
      if (text.length > 2_000) return json({ error: "That text is too long to type in one go." }, 400);
      steps.push(`${ab} fill ${shQuote(target)} ${shQuote(text)}`);
    }
    steps.push(`${ab} wait --load networkidle >/dev/null 2>&1 || true`);
    if (action === "browser_screenshot") steps.push(`${ab} screenshot ${SHOT_PATH}`);
    steps.push(`${ab} snapshot -i`);
    steps.push(`${ab} state save ${STATE_PATH} >/dev/null 2>&1 || true`);
    steps.push(`${ab} close >/dev/null 2>&1 || true`);

    const result = await box.runCommand("sh", ["-c", steps.join(" && ")], {
      timeoutMs: COMPUTER_LIMITS.browserTimeoutMs,
    });
    const [stdout, stderr] = await Promise.all([result.stdout(), result.stderr()]);

    // Persist session state back into the encrypted workspace.
    let next = ws;
    const stateBuf = await box.readFileToBuffer({ path: STATE_PATH }).catch(() => null);
    if (stateBuf && stateBuf.length <= COMPUTER_LIMITS.maxBrowserStateBytes) {
      next = {
        ...next,
        browser: {
          stateB64: stateBuf.toString("base64"),
          lastUrl: url ?? ws.browser?.lastUrl ?? "",
          updatedAt: Date.now(),
        },
      };
    }
    let screenshotPath = "";
    if (action === "browser_screenshot") {
      const shot = await box.readFileToBuffer({ path: SHOT_PATH }).catch(() => null);
      if (shot) {
        screenshotPath = `screenshots/${new Date().toISOString().replace(/[:.]/g, "-")}.png`;
        const putResult = putComputerFile(next, screenshotPath, shot.toString("base64"));
        if (putResult.ok) next = putResult.workspace;
        else screenshotPath = "";
      }
    }
    await saveWorkspace(sub, next);
    const pageText = stdout.slice(-COMPUTER_LIMITS.maxOutputChars);
    if (result.exitCode !== 0 && !pageText.trim()) return freeLimit();
    return json({
      ok: result.exitCode === 0,
      url: url ?? next.browser?.lastUrl ?? "",
      page: pageText,
      stderr: stderr.slice(0, 1_000),
      screenshotPath,
      status: computerStatus(next),
    });
  } catch {
    return freeLimit();
  } finally {
    await box?.stop().catch(() => undefined);
  }
}

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return json({ error: "same-origin only" }, 403);
  const user = await readSession(req);
  if (!user) return json({ error: "sign in with GitHub first" }, 401);
  if (!process.env.BLOB_READ_WRITE_TOKEN || !process.env.AUTH_SECRET) {
    return json({ error: "cloud computer store is not connected yet" }, 503);
  }
  if (rateLimited(`computer:${user.sub}:${clientIp(req)}`, 30)) {
    return json({ error: "slow down" }, 429);
  }

  const ws = await loadWorkspace(user.sub);

  if (req.method === "GET") {
    return json({ ok: true, status: computerStatus(ws), files: listComputerFiles(ws) });
  }
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body) return json({ error: "bad json" }, 400);
  const action = String(body.action ?? "");
  const confirmed = body.confirmed === true;
  const needsYes = (what: string) => json({
    error: `Say yes first, then I will ${what}.`, needs_confirmation: true,
  }, 409);

  switch (action) {
    case "status":
      return json({ ok: true, status: computerStatus(ws), files: listComputerFiles(ws) });
    case "list":
      return json({ ok: true, files: listComputerFiles(ws), status: computerStatus(ws) });
    case "read": {
      const file = readComputerFile(ws, String(body.path ?? ""));
      return file ? json({ ok: true, file }) : json({ error: "No such file on the computer." }, 404);
    }
    case "write": {
      const result = writeComputerFile(ws, String(body.path ?? ""), String(body.text ?? ""));
      if (!result.ok) return json({ error: (result as { error: string }).error }, 400);
      await saveWorkspace(user.sub, result.workspace);
      return json({ ok: true, status: computerStatus(result.workspace) });
    }
    case "delete": {
      if (!confirmed) return needsYes("delete that file from the computer");
      const result = deleteComputerFile(ws, String(body.path ?? ""));
      if (!result.ok) return json({ error: (result as { error: string }).error }, 404);
      await saveWorkspace(user.sub, result.workspace);
      return json({ ok: true, status: computerStatus(result.workspace) });
    }
    case "run": {
      if (!confirmed) return needsYes("run that on the cloud computer");
      const command = String(body.command ?? "").trim();
      if (!command) return json({ error: "What should the computer run?" }, 400);
      if (command.length > COMPUTER_LIMITS.maxCommandChars) {
        return json({ error: "That command is too long for one run." }, 400);
      }
      return runInComputer(user.sub, ws, command);
    }
    case "snapshot": {
      const result = snapshotComputer(ws, String(body.label ?? "Snapshot"));
      await saveWorkspace(user.sub, result.workspace);
      return json({ ok: true, status: computerStatus(result.workspace) });
    }
    case "restore": {
      if (!confirmed) return needsYes("restore that snapshot");
      const result = restoreComputerSnapshot(ws, String(body.id ?? body.label ?? ""));
      if (!result.ok) return json({ error: (result as { error: string }).error }, 404);
      await saveWorkspace(user.sub, result.workspace);
      return json({ ok: true, status: computerStatus(result.workspace) });
    }
    case "reset": {
      if (!confirmed) return needsYes("reset the computer workspace");
      const result = resetComputer(ws);
      await saveWorkspace(user.sub, result.workspace);
      return json({ ok: true, status: computerStatus(result.workspace) });
    }
    case "export":
      return json({ ok: true, export: exportComputer(ws) });
    case "browser_open":
    case "browser_read":
    case "browser_screenshot":
    case "browser_click":
    case "browser_type":
      return browserAction(user.sub, ws, action, body);
    default:
      return json({ error: "unknown computer action" }, 400);
  }
}

export default { fetch: handler };
