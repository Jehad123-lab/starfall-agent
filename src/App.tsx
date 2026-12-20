import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, AudioLines, Brain, CalendarClock, Compass, Eye, EyeOff, Hand, History, KeyRound, Mic, Plus, Settings, ShieldCheck, Moon, Sun, Smartphone, Square, UserRound, Zap } from "lucide-react";
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation, m } from "framer-motion";
const motion = m;

// Shifat inspo, translated: motion is UI-only, one shared spring language,
// low-end phone first. Springs explain state (where am I, is it listening,
// did my message land) — never decoration for its own sake.
// Motion tokens (design system v27): one spring family, three weights.
const spring = { type: "spring", stiffness: 380, damping: 32, mass: 0.9 } as const;
const springSoft = { type: "spring", stiffness: 240, damping: 26, mass: 1 } as const;
const fadeUp = { initial: { opacity: 0, y: 14, scale: .995 }, animate: { opacity: 1, y: 0, scale: 1 }, exit: { opacity: 0, y: -8 } };
const tap = { whileTap: { scale: 0.96 }, transition: spring };
// Lucide dropped brand icons; the GitHub mark is one inline path.
const GithubMark = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.55v-2.17c-3.2.7-3.87-1.36-3.87-1.36-.52-1.33-1.28-1.68-1.28-1.68-1.04-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.76 2.69 1.25 3.35.96.1-.75.4-1.25.72-1.54-2.55-.29-5.23-1.28-5.23-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.78 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.41-2.69 5.38-5.25 1.28.41.36.78 1.06.78 2.14v3.17c0 .3.2.67.8.55A11.51 11.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z"/>
  </svg>
);
// Starfall lite — humane voice agent.
// Gemini 4 Live is ears + mouth only: it listens, talks back, and emits
// propose_action intents. Decision 2 is the brain + hands dispatcher,
// running IN PARALLEL to the voice loop: it decides (choice/noul/score),
// then the executor calls MCP functions (pods/memory/scheduling) and
// progress events stream back for Live to speak. No pod code here. Eye/mouth tracking is deferred — voice alone
// is sufficient. Without a key: clearly labelled demo (typed + browser
// voice fallback + local tool matching).
import { loadGeminiKey, saveGeminiKey, removeGeminiKey, maskKey, saveSecret, loadSecret } from "./byok";
import { startOAuth, completeOAuthIfReturning } from "./mcp-oauth";
import { decide as decideDirect, testGeminiKey, matchToolLocally, type ToolCandidate } from "./gemini";
import {
  LiveSession, buildProposeDeclaration, LIVE_VOICES,
  type ThinkingLevel, type LiveToolCall,
} from "./live";
import { Dispatcher, type DispatchIntent } from "./dispatcher";
import {
  loadMemory, addMemory, updateMemory, deleteMemory, forgetEverything,
  saveMemorySettings, saveSchedules, visibleRecords, recallMemories, memorySummary,
  exportMemory, importMemory, extractDurableFact, isForgetRequest,
  findMemoryTools, hasMemoryTools, memoryToolArgs, parseSyncedMemory,
  generateSyncCode, saveSyncSecret, loadSyncSecret, removeSyncSecret,
  syncCloudMemory, deleteCloudMemory, automationIdentity, MEMORY_KINDS,
  type MemoryState, type MemoryKind, type ScheduleRecord,
} from "./memory";
import {
  parseScheduleWords, makeSchedule, makeEventSchedule, computeNextRun,
  describeSchedule, inQuietHours, DAY_NAMES,
} from "./schedule";
import {
  MCP_PRESETS, ALL_SCOPES, listMcpTools, callMcpTool, disconnectMcp, preloadMcpSdk,
  newMcpServer, classifyTool, type McpServerConfig, type McpScope,
} from "./mcp";
import { fillToolArgs, planForgetWithRecent } from "./intent-core";
import { registerServiceWorker, acquireWakeLock, isStandalone, isIos, type InstallPromptEvent } from "./pwa";

interface FeedItem { id: number; label: string; text: string; at: string }
interface PendingCall {
  server: McpServerConfig; tool: string; args: Record<string, unknown>; why: string;
}
const now = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

/**
 * Activity is a human timeline, not a debug log. Only things a person
 * would recognise as "Starfall did something for me" get an entry:
 * you asked, a reminder was set or ran, a memory was saved or
 * forgotten, a device acted, or Starfall stopped to ask first.
 * Session chatter, dispatcher stages, sync and gate internals are
 * dropped here, at the source, so no page ever shows them.
 */
function activityFor(text: string, source: string): { label: string; text: string } | null {
  const clean = (t: string) => t.replace(/\s+/g, " ").trim().replace(/\.$/, "");
  if (source === "you") {
    const asked = clean(text.replace(/^You( \(typed\))?:\s*/, "").replace(/^[“"]|[”"]$/g, ""));
    return asked ? { label: "You asked", text: asked } : null;
  }
  if (source === "schedule") {
    if (/^Schedule set:/.test(text)) return { label: "Reminder set", text: clean(text.replace(/^Schedule set:\s*/, "")) };
    if (/^Event schedule set:/.test(text)) return { label: "Reminder set", text: clean(text.replace(/^Event schedule set:\s*/, "")) };
    if (/^Schedule ran:/.test(text)) return { label: "Reminder", text: clean(text.replace(/^Schedule ran:\s*/, "")) };
    if (/^Schedule time:/.test(text)) return { label: "Needs your yes", text: clean(text.replace(/^Schedule time:\s*/, "").replace(/\. It can send or delete, so I need your yes first$/, "")) };
    if (/^Event matched/.test(text)) return { label: "Reminder", text: clean(text.replace(/^Event matched \([^)]*\):\s*/, "")) };
    if (/^Quiet hours/.test(text)) return { label: "Reminder held", text: clean(text.replace(/^Quiet hours — holding /, "").replace(/ until morning$/, " until morning")) };
    return null; // event-check polls and other schedule internals
  }
  if (source === "memory") {
    if (/^I will remember that:/.test(text)) return { label: "Memory saved", text: clean(text.replace(/^I will remember that:\s*/, "").replace(/ \(undo in Memory below\)$/, "")) };
    if (/^Forgot \d+ memories/.test(text) || /^Forgot:/.test(text) || /^Forgot everything/.test(text))
      return { label: "Memory forgotten", text: clean(text.replace(/ \(confirmed\)$/, "").replace(/\. The forget syncs.*$/, "").replace(/ \(tombstones.*$/, "")) };
    if (/^Forget needs/.test(text)) return { label: "Needs your yes", text: clean(text.replace(/^Forget needs (confirm \([^)]*\)|your yes first):\s*/, "Forget ")) };
    if (/^Memory (exported|import)/.test(text)) return { label: "Memory", text: clean(text) };
    return null; // "Memory ready", sync, gates: internal state, not activity
  }
  if (source === "trust-gate") {
    if (/^Confirm needed/.test(text)) {
      const tool = text.replace(/^Confirm needed \(mutating\):\s*/, "").replace(/_/g, " ");
      return { label: "Needs your yes", text: `Before running ${tool}` };
    }
    if (/^Blocked by scope/.test(text)) return { label: "Safety check", text: "Stopped a tool that is not in your allowed permissions" };
    if (/^Blocked, missing/.test(text)) return { label: "Needs more detail", text: clean(text.replace(/^Blocked, missing\/invalid args:\s*/, "").replace(/_/g, " ")) };
    return null;
  }
  if (source === "mcp") {
    if (/^OAuth sign-in done/.test(text)) return { label: "Device connected", text: "Sign-in done. Tap Pair & list tools to finish" };
    if (/unpaired \(revoked\)/.test(text)) return { label: "Device removed", text: clean(text.replace(/ \(revoked\)$/, "")) };
    if (/: connected, \d+ tools/.test(text)) return { label: "Device connected", text: clean(text.replace(/: connected, (\d+) tools.*$/, " — $1 tools ready")) };
    const failed = text.match(/^(.+?) · ([\w-]+) failed: (.+)$/);
    if (failed) return { label: "Device action failed", text: `${failed[1]} · ${failed[2].replace(/_/g, " ")} — ${clean(failed[3]).slice(0, 120)}` };
    const ran = text.match(/^(.+?) · ([\w-]+): /);
    if (ran) return { label: "Device action", text: `${ran[1]} · ${ran[2].replace(/_/g, " ")}` };
    if (/is paused\. Unpause/.test(text)) return { label: "Device paused", text: clean(text) };
    return null;
  }
  if (source === "cloud") {
    if (/automation off/.test(text)) return { label: "Schedules", text: "24/7 cloud automation off" };
    if (/profile uploaded/.test(text)) return { label: "Schedules", text: "24/7 cloud automation on" };
    return null;
  }
  // live / gemini-4-live / decision-2-dispatcher / demo-fallback /
  // starfall greeting / gate verdicts: conversation and internals,
  // never activity.
  return null;
}
const argsKey = (args: Record<string, unknown>) =>
  JSON.stringify(Object.fromEntries(Object.entries(args).filter(([k]) => k !== "_starfall_confirmed").sort()));

/**
 * Talk presence — Sesame/Maya spirit, translated not copied.
 * Sesame's lesson: presence is restraint. One large pale solid
 * circle on white, name + timer, call controls — the voice does
 * the work, the visual only breathes with it. No face, no
 * waveform, no decoration.
 * Starfall's own version: warm paper, a pale amber disc (our
 * colour, not Sesame green), nothing drawn inside it — but
 * material, not a flat placeholder: light pooled upper-left,
 * warmth settling at the base, a soft aura on the paper. Idle
 * it breathes slowly; listening it pulses with a speech-like
 * cadence and a ripple leaves it; working the inner light
 * travels and the colour deepens. Visual only — the one
 * action is Tap to talk below.
 */
function Presence({ state }: { state: "idle" | "listening" | "thinking" | "speaking" | "working" }) {
  return (
    <div className={`presence is-${state}`} aria-hidden>
      <span className="presence-aura" />
      <span className="presence-halo" />
      <span className="presence-disc" />
    </div>
  );
}

export default function App() {
  const [view, setView] = useState("talk");
  const [themeMode, setThemeMode] = useState<"light"|"dark">(() => {
    try { const t = localStorage.getItem("starfall-theme"); if (t === "light" || t === "dark") return t; } catch {}
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  });
  useEffect(() => {
    document.documentElement.dataset.theme = themeMode;
    document.documentElement.style.colorScheme = themeMode;
    try { localStorage.setItem("starfall-theme", themeMode); } catch {}
  }, [themeMode]);
  const [voice, setVoice] = useState<string>("Kore");
  const [thinking, setThinking] = useState<ThinkingLevel>("MINIMAL");
  const [liveState, setLiveState] = useState<"off" | "connecting" | "live">("off");
  const [liveAuth, setLiveAuth] = useState("");
  const [demoListening, setDemoListening] = useState(false);
  const [userText, setUserText] = useState("");
  const [agentText, setAgentText] = useState("");
  const [typed, setTyped] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [usageTokens, setUsageTokens] = useState(0);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [keyReady, setKeyReady] = useState(false);
  const [keyMask, setKeyMask] = useState("");
  const [keyInput, setKeyInput] = useState("");
  const [keyMsg, setKeyMsg] = useState("");
  const [keyBusy, setKeyBusy] = useState(false);
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(isStandalone());
  const [updateReady, setUpdateReady] = useState(false);
  const [servers, setServers] = useState<McpServerConfig[]>(() => MCP_PRESETS.map((p) => newMcpServer(p)));
  const [pending, setPending] = useState<PendingCall | null>(null);
  // Parked forget list (broad/multi match) + dispatcher pending label for
  // the confirm bar. The dispatcher owns the actual pending intent.
  const [pendingForget, setPendingForget] = useState<{ ids: string[]; label: string } | null>(null);
  const [pendingAsk, setPendingAsk] = useState<string | null>(null);
  const [cycles, setCycles] = useState(0);
  const [memory, setMemory] = useState<MemoryState | null>(null);
  const [syncCodeInput, setSyncCodeInput] = useState("");
  const [github, setGithub] = useState<{ configured: boolean; user: { login: string; name: string; avatar: string } | null } | null>(null);
  // Account screen: log in / create account. GitHub is the real sign-in
  // today; email accounts have no backend yet, so the form says so
  // plainly instead of pretending to create one.
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authShow, setAuthShow] = useState(false);
  const [authMsg, setAuthMsg] = useState("");
  const openAuth = useCallback((mode: "login" | "signup") => { setAuthMode(mode); setAuthMsg(""); }, []);
  // v37: login and sign up are separate full pages (Mobbin pattern:
  // distinct pages, clear title, obvious switch), not one toggled form.
  const submitAuth = useCallback(() => {
    if (authMode === "signup" && !authName.trim()) { setAuthMsg("Add your name first."); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authEmail.trim())) { setAuthMsg("That email does not look right."); return; }
    if (authPassword.length < 8) { setAuthMsg("Password needs at least 8 characters."); return; }
    setAuthMsg("Email accounts are not switched on yet, so nothing was created or sent. Continue with GitHub, or keep using Starfall without an account — everything works on this device.");
  }, [authMode, authName, authEmail, authPassword]);
  const signOut = useCallback(async () => {
    try { await fetch("/api/auth/logout", { method: "POST" }); } catch { /* cookie may already be gone */ }
    setGithub((g) => g ? { ...g, user: null } : g);
  }, []);

  const githubRef = useRef<typeof github>(null);
  useEffect(() => { githubRef.current = github; }, [github]);
  useEffect(() => {
    void fetch("/api/auth/me").then((r) => r.json()).then(setGithub).catch(() => setGithub(null));
    const q = new URLSearchParams(window.location.search);
    if (q.get("auth") === "setup") { setView("login"); setAuthMsg("GitHub sign-in needs a one-time setup on this deployment before it can open. You can keep using Starfall without an account."); window.history.replaceState(null, "", window.location.pathname); }
  }, []);
  const [syncMsg, setSyncMsg] = useState("");
  const [syncBusy, setSyncBusy] = useState(false);
  const [hasSyncCode, setHasSyncCode] = useState(false);
  const [lastSavedId, setLastSavedId] = useState<string | null>(null);
  const [newMemKind, setNewMemKind] = useState<MemoryKind>("preference");
  const [newMemText, setNewMemText] = useState("");
  const [editMemId, setEditMemId] = useState<string | null>(null);
  const [editMemText, setEditMemText] = useState("");
  const [confirmForgetAll, setConfirmForgetAll] = useState(false);
  const [openServerId, setOpenServerId] = useState<string | null>(null);
  const [schedWords, setSchedWords] = useState("");
  const [eventAction, setEventAction] = useState("");
  const [eventCondition, setEventCondition] = useState("");
  const [eventServerId, setEventServerId] = useState("");
  const [eventTool, setEventTool] = useState("");
  const [pendingSchedRun, setPendingSchedRun] = useState<ScheduleRecord | null>(null);
  const [cloud24Msg, setCloud24Msg] = useState("");
  const [cloud24Busy, setCloud24Busy] = useState(false);
  const [notice, setNotice] = useState("");
  const [confirmAction, setConfirmAction] = useState<string | null>(null);
  const noticeTimer = useRef<number | null>(null);
  const typedRef = useRef<HTMLInputElement | null>(null);
  const schedInputRef = useRef<HTMLInputElement | null>(null);
  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    if (noticeTimer.current) window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(""), 3600);
  }, []);
  // One way to change pages: always land at the top, focus the heading,
  // and drop any half-armed destructive confirm.
  const go = useCallback((next: string) => {
    setView(next);
    setConfirmAction(null);
    window.scrollTo({ top: 0, behavior: "auto" });
    window.setTimeout(() => {
      document.querySelector<HTMLElement>(`[data-page="${next}"] h2, [data-page="${next}"] .stage-state`)?.focus({ preventScroll: true });
    }, 60);
  }, []);
  // Destructive actions take two taps: first arms + explains, second runs.
  const armOrRun = (id: string, label: string, run: () => void) => {
    if (confirmAction === id) { setConfirmAction(null); run(); }
    else { setConfirmAction(id); showNotice(`Tap again to ${label}.`); }
  };

  const keyRef = useRef<string | null>(null);
  const liveRef = useRef<LiveSession | null>(null);
  const dispatcherRef = useRef<Dispatcher | null>(null);
  const recognitionRef = useRef<{ stop: () => void } | null>(null);
  const wantDemoRef = useRef(false);
  const wakeLockRef = useRef<{ release: () => void } | null>(null);
  const feedIdRef = useRef(1);
  const serversRef = useRef(servers);
  serversRef.current = servers;
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const pendingForgetRef = useRef(pendingForget);
  pendingForgetRef.current = pendingForget;
  const busyRef = useRef(false);
  const userTextRef = useRef("");
  const agentTextRef = useRef("");
  const memoryRef = useRef<MemoryState | null>(null);
  memoryRef.current = memory;
  const cloudTimerRef = useRef<number | null>(null);
  const executeInternalRef = useRef<(action: string, intent: DispatchIntent, opts?: { signal?: AbortSignal; confirmed?: boolean }) => Promise<Record<string, unknown>>>(
    async () => ({ error: "Memory is still loading." }),
  );
  const executeToolRef = useRef<(serverId: string, tool: string, args: Record<string, unknown>, why: string, opts?: { signal?: AbortSignal; confirmed?: boolean }) => Promise<Record<string, unknown>>>(
    async () => ({ error: "Hands are still loading." }),
  );
  const handleDemoGoalRef = useRef<(text: string) => Promise<void>>(async () => {});
  const runningSchedRef = useRef(new Set<string>());

  const log = useCallback((text: string, source: string) => {
    const entry = activityFor(text, source);
    if (!entry) return;
    setFeed((f) => {
      // The same action can be reported twice in one breath (a form
      // submit plus the engine). One human entry is enough.
      if (f[0] && f[0].label === entry.label && f[0].text === entry.text) return f;
      return [{ id: feedIdRef.current++, ...entry, at: now() }, ...f].slice(0, 50);
    });
  }, []);

  /** Demo-mode voice only (no key). With a key, Gemini Live speaks. */
  const speakDemo = useCallback((text: string) => {
    setStatus(text);
    setAgentText(text);
    try {
      window.speechSynthesis?.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.02;
      utterance.onstart = () => setSpeaking(true);
      utterance.onend = () => setSpeaking(false);
      utterance.onerror = () => setSpeaking(false);
      window.speechSynthesis?.speak(utterance);
    } catch { /* text status still shows */ }
  }, []);
  const speakDemoRef = useRef(speakDemo);
  speakDemoRef.current = speakDemo;

  useEffect(() => {
    registerServiceWorker(() => setUpdateReady(true));
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallEvent(e as InstallPromptEvent); };
    const onInstalled = () => { setInstalled(true); setInstallEvent(null); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    void loadMemory().then((state) => {
      setMemory(state);
      log(`Memory ready: ${visibleRecords(state.records).length} memories, ${state.schedules.filter((x) => !x.deleted && x.enabled).length} schedules (this device${state.settings.cloudEnabled ? " + your Vercel cloud" : ""}).`, "memory");
    });
    void loadSyncSecret().then((code) => setHasSyncCode(Boolean(code)));
    void loadGeminiKey().then((key) => {
      if (key) { keyRef.current = key; setKeyReady(true); setKeyMask(maskKey(key)); }
    });
    void loadSecret("mcp-servers").then((raw) => {
      if (!raw) return;
      try {
        const saved = JSON.parse(raw) as McpServerConfig[];
        if (Array.isArray(saved) && saved.length) {
          setServers(saved.map((x) => ({ ...x, status: "not-tested" as const, tools: x.tools ?? [] })));
        }
      } catch { /* corrupted config ignored */ }
    });
    void completeOAuthIfReturning().then((result) => {
      if (!result) return;
      setServers((list) => list.map((x) => x.id === result.serverId ? { ...x, token: result.token } : x));
      log("OAuth sign-in done. Token saved encrypted on this device. Tap Pair & list tools.", "mcp");
    }).catch((err) => log(err instanceof Error ? err.message : "OAuth failed", "mcp"));
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      liveRef.current?.close();
    };
  }, [log]);

  const toolCandidates = useCallback((): (ToolCandidate & { destructive: boolean })[] =>
    serversRef.current
      .filter((s) => !s.paused && s.status === "connected")
      .flatMap((s) => s.tools
        .map((t) => ({ t, cls: classifyTool(t.name, t.annotations) }))
        .filter(({ t, cls }) => t.allowed && s.scopes.includes(cls.scope))
        .map(({ t, cls }) => ({
          serverId: s.id, serverName: s.name, tool: t.name,
          description: t.description, inputSchema: t.inputSchema,
          scope: cls.scope, readOnly: cls.readOnly,
          requiresConfirm: cls.requiresConfirm, annotations: t.annotations,
          destructive: cls.requiresConfirm,
        }))), []);

  /**
   * Executor core — called ONLY by the Decision 2 dispatcher lane after
   * it decides. Scope/allowlist re-check + destructive spoken-yes gate
   * still apply here as defense in depth. Live never calls this.
   */
  const gateAndRun = useCallback(async (
    serverId: string, toolName: string, args: Record<string, unknown>, why: string,
    opts?: { signal?: AbortSignal; confirmed?: boolean },
  ): Promise<Record<string, unknown>> => {
    const server = serversRef.current.find((s) => s.id === serverId);
    if (!server) return { error: "That hand is not paired anymore." };
    const tool = server.tools.find((t) => t.name === toolName);
    const cls = tool ? classifyTool(tool.name, tool.annotations) : null;
    if (server.paused) return { error: `${server.name} is paused, so nothing ran.` };
    if (!tool?.allowed || !cls || !server.scopes.includes(cls.scope)) {
      log(`Blocked by scope/allowlist: ${server.name} ${toolName}`, "trust-gate");
      return { error: "That tool is not allowed in the person's scopes, so it was stopped." };
    }
    const confirmed = opts?.confirmed === true || args._starfall_confirmed === true;
    const rawArgs = { ...args };
    delete rawArgs._starfall_confirmed;
    // Defense in depth: args must satisfy the schema here too — a tool
    // with required params never executes as {} on any path.
    const filled = fillToolArgs(tool.inputSchema, rawArgs, why);
    if (!filled.ok) {
      const need = filled.missing.join(", ") || filled.errors.join("; ");
      log(`Blocked, missing/invalid args: ${server.name} ${toolName} needs ${need}`, "trust-gate");
      return { needs_input: true, missing: filled.missing,
        error: `I need ${need} to run ${toolName.replaceAll("_", " ")}. Tell me and I will do it.` };
    }
    const cleanArgs = filled.args;
    if (cls.requiresConfirm) {
      const matchesPending = pendingRef.current
        && pendingRef.current.server.id === server.id
        && pendingRef.current.tool === toolName
        && argsKey(pendingRef.current.args) === argsKey(cleanArgs);
      if (!confirmed || (!matchesPending && !opts?.confirmed)) {
        setPending({ server, tool: toolName, args: cleanArgs, why });
        log(`Confirm needed (mutating): ${server.name} ${toolName}`, "trust-gate");
        return {
          needs_confirmation: true,
          message: `Just to be safe: ${why} — should I go ahead?`,
        };
      }
      setPending(null);
    }
    try {
      const result = await callMcpTool(server, toolName, cleanArgs,
        { signal: opts?.signal, retry: cls.readOnly });
      log(`${server.name} · ${toolName}: ${result.slice(0, 300)}`, "mcp");
      return { result: result.slice(0, 2000) };
    } catch (err) {
      if (opts?.signal?.aborted) return { cancelled: true };
      const msg = err instanceof Error ? err.message : "tool failed";
      log(`${server.name} · ${toolName} failed: ${msg}`, "mcp");
      return { error: `That did not work: ${msg}. Nothing else was touched.` };
    }
  }, [log]);
  executeToolRef.current = gateAndRun;

  /** Dispatcher progress → activity latency trail + Live speaks briefly. */
  const onDispatchEvent = useCallback((e: { stage: string; message: string; latencyMs: number; speak?: string }) => {
    log(`[${e.stage} +${e.latencyMs}ms] ${e.message}`, "decision-2-dispatcher");
    if (e.speak && liveRef.current?.isOpen) {
      liveRef.current.sendText(
        `(Progress update from Decision 2 dispatcher: ${e.speak} Say it briefly and warmly, then keep listening. Do not claim more than this.)`);
      log(`[spoken +${e.latencyMs}ms] Live told: ${e.speak}`, "gemini-4-live");
    } else if (e.speak && (e.stage === "done" || e.stage === "needs_confirm" || e.stage === "needs_input" || e.stage === "queued")) {
      setStatus(e.speak);
    }
    if (e.stage === "needs_confirm" || e.stage === "needs_input") {
      setPendingAsk(dispatcherRef.current?.pendingIntent?.intent.text ?? e.speak ?? null);
    }
    if (["done", "blocked", "cancelled"].includes(e.stage)) setPendingAsk(null);
    if (e.stage === "tool_started") setBusy(true);
    if (["done", "blocked", "queued", "needs_confirm", "needs_input", "waiting", "cancelled"].includes(e.stage)) setBusy(false);
  }, [log]);

  const getDispatcher = useCallback((): Dispatcher => {
    if (!dispatcherRef.current) {
      dispatcherRef.current = new Dispatcher({
        apiKey: () => keyRef.current ?? undefined,
        candidates: () => toolCandidates(),
        contextText: () => {
          const mem = memoryRef.current;
          const summary = mem?.settings.enabled ? memorySummary(mem.records) : "";
          const schedules = (mem?.schedules ?? []).filter((x) => !x.deleted && x.enabled)
            .map((x) => describeSchedule(x)).join("; ");
          return `Memory summary: ${summary || "none"}. Active schedules: ${schedules || "none"}. ` +
            `Pending confirm: ${pendingRef.current ? pendingRef.current.why : "none"}.`;
        },
        executeTool: (c, args, why, opts) => executeToolRef.current(c.serverId, c.tool, args, why, opts),
        executeInternal: (action, intent, opts) => executeInternalRef.current(action, intent, opts),
        onEvent: onDispatchEvent,
        onCycles: () => setCycles((c) => c + 1),
      });
    }
    return dispatcherRef.current;
  }, [onDispatchEvent, toolCandidates]);

  /**
   * Live function call = propose_action ONLY. Returns instantly so the
   * voice loop keeps listening; Decision 2 + MCP run in parallel and
   * progress events come back as spoken updates.
   */
  const handleLiveToolCall = useCallback(async (call: LiveToolCall): Promise<Record<string, unknown>> => {
    if (call.name !== "propose_action") {
      return { error: "Live only proposes intent; Decision 2 executes. Nothing ran." };
    }
    const args = call.args as Record<string, string>;
    const text = String(args.intent ?? "").trim();
    if (!text) return { error: "Empty intent." };
    if (/^(stop|cancel|never mind)\b/i.test(text)) {
      getDispatcher().cancelAll();
      setPending(null); setPendingForget(null); setPendingAsk(null);
    }
    let toolArgs: Record<string, unknown> = {};
    if (args.args_json) {
      try { toolArgs = JSON.parse(args.args_json) as Record<string, unknown>; } catch { toolArgs = {}; }
    }
    getDispatcher().dispatch({
      text, suggestedTool: args.suggested_tool, args: toolArgs,
      kind: args.kind, source: "live", heardAt: Date.now(),
    });
    return {
      status: "dispatched",
      instruction: "Say a short warm ack like Got it, keep listening. Decision 2 is deciding and executing in parallel; progress updates will tell you the outcome. Do not claim done yet.",
    };
  }, [getDispatcher]);

  /* ---- Memory + schedules ---- */
  const applyMemory = useCallback((state: MemoryState) => {
    setMemory(state);
    memoryRef.current = state;
  }, []);

  const queueCloudSync = useCallback(() => {
    const state = memoryRef.current;
    if (!state?.settings.cloudEnabled) return;
    if (cloudTimerRef.current) window.clearTimeout(cloudTimerRef.current);
    cloudTimerRef.current = window.setTimeout(() => {
      void (async () => {
        const secret = await loadSyncSecret();
        if (!secret) return;
        try {
          const result = await syncCloudMemory(secret, { github: Boolean(githubRef.current?.user) });
          applyMemory(result.state);
          log("Memory synced to your Vercel cloud (encrypted).", "memory");
        } catch {
          const cur = memoryRef.current;
          if (cur) applyMemory(await saveMemorySettings({ ...cur.settings, pendingSync: true }));
          log("Cloud sync will retry when you are back online. Local memory is safe.", "memory");
        }
      })();
    }, 1500);
  }, [applyMemory, log]);

  const touchMemory = useCallback((state: MemoryState) => {
    applyMemory(state);
    queueCloudSync();
  }, [applyMemory, queueCloudSync]);

  /** Decision 2 relevance/safety gate for memory + schedule actions. */
  const memoryGate = useCallback(async (
    action: "save_memory" | "use_memory" | "forget_memory" | "schedule_action",
    transcript: string,
  ): Promise<boolean> => {
    const verdict = await decideDirect({
      candidates: [action, "do_nothing"],
      state: {
        gazeTarget: null, gazePoint: { x: 0.5, y: 0.5 }, dwellMs: 0, blink: "none",
        mouth: { open: 0, smile: 0, speaking: false },
        voice: { transcript, isFinal: true, msSinceSpeechEnd: 0 },
        screen: { openApp: "starfall-memory", scrollMode: false, recentActions: [] },
        trigger: "memory",
      },
    }, keyRef.current ?? undefined);
    setCycles((c) => c + 1);
    const ok = verdict.action === action || verdict.source === "local-fallback";
    log(`Decision 2 memory gate: ${action} ${ok ? "ok" : "held"} (${verdict.source})`, verdict.source);
    return ok;
  }, [log]);

  const saveFact = useCallback(async (
    kind: MemoryKind, text: string, source: "you said" | "starfall" = "you said",
  ): Promise<string> => {
    const state = memoryRef.current;
    if (!state?.settings.enabled) return "Memory is off, so I did not save that.";
    const result = await addMemory(kind, text, source);
    touchMemory(result.state);
    if (!result.record) return result.reason ?? "I could not save that.";
    setLastSavedId(result.record.id);
    log(`I will remember that: ${result.record.text} (undo in Memory below)`, "memory");
    return `I will remember that: ${result.record.text}`;
  }, [log, touchMemory]);

  const notify = useCallback((title: string, body: string) => {
    try {
      if ("Notification" in window && Notification.permission === "granted") {
        void navigator.serviceWorker?.ready
          .then((reg) => reg.showNotification(title, { body, icon: "/icons/icon-192.png" }))
          .catch(() => new Notification(title, { body }));
      }
    } catch { /* feed + voice still carry it */ }
  }, []);

  const persistSchedules = useCallback(async (schedules: ScheduleRecord[]) => {
    touchMemory(await saveSchedules(schedules));
  }, [touchMemory]);

  const upsertSchedule = useCallback(async (schedule: ScheduleRecord) => {
    const state = memoryRef.current;
    if (!state) return;
    const rest = state.schedules.filter((x) => x.id !== schedule.id);
    await persistSchedules([schedule, ...rest]);
  }, [persistSchedules]);

  const createScheduleFromWords = useCallback(async (words: string): Promise<string> => {
    const parsed = parseScheduleWords(words);
    if (!parsed) return "I need a time for that — like tomorrow 7pm, or every weekday 9am.";
    if (!(await memoryGate("schedule_action", words))) {
      return "I held that schedule — say it once more clearly and I will set it.";
    }
    const schedule = makeSchedule(parsed);
    await upsertSchedule(schedule);
    log(`Schedule set: ${describeSchedule(schedule)}`, "schedule");
    return `Done. ${describeSchedule(schedule)}.`;
  }, [log, memoryGate, upsertSchedule]);

  /** Run one schedule action through the same trust path as voice. */
  const runSchedule = useCallback(async (schedule: ScheduleRecord, confirmed = false) => {
    if (runningSchedRef.current.has(schedule.id)) return;
    const risky = /\b(send|delete|pay|buy|transfer|post|publish)\b/i.test(schedule.actionText);
    if (risky && !schedule.trusted && !confirmed) {
      setPendingSchedRun(schedule);
      const msg = `Schedule time: ${schedule.actionText}. It can send or delete, so I need your yes first.`;
      log(msg, "schedule");
      notify("Starfall needs your yes", msg);
      if (liveState === "live") liveRef.current?.sendText(`(Schedule due: "${schedule.actionText}". Ask the person plainly if you should go ahead, and wait.)`);
      else speakDemoRef.current(msg);
      return;
    }
    runningSchedRef.current.add(schedule.id);
    try {
      const nowMs = Date.now();
      const updated: ScheduleRecord = {
        ...schedule, lastRunAt: nowMs, updatedAt: nowMs,
        nextRunAt: schedule.kind === "time" ? computeNextRun(schedule, new Date(nowMs + 1000)) : null,
        enabled: schedule.recurrence === "once" && schedule.kind === "time" ? false : schedule.enabled,
      };
      await upsertSchedule(updated);
      log(`Schedule ran: ${describeSchedule(schedule)}`, "schedule");
      notify("Starfall", schedule.actionText);
      const isReminder = /^remind|^call\b|^take\b|^drink\b/i.test(schedule.actionText)
        || !/^(open|scroll|click|tap|send|type|search|play)\b/i.test(schedule.actionText);
      if (isReminder) {
        if (liveState === "live") {
          liveRef.current?.sendText(`(Reminder due now: "${schedule.actionText}". Tell the person warmly, briefly.)`);
        } else speakDemoRef.current(`Reminder: ${schedule.actionText}.`);
      } else {
        // Same Decision 2 dispatcher lane as voice — parallel to Live.
        getDispatcher().dispatch({
          text: schedule.actionText, source: "schedule", heardAt: Date.now(),
          trusted: schedule.trusted,
        });
      }
    } finally {
      runningSchedRef.current.delete(schedule.id);
    }
  }, [getDispatcher, liveState, log, notify, upsertSchedule]);
  const runScheduleRef = useRef(runSchedule);
  runScheduleRef.current = runSchedule;

  /** Internal actions executed by Decision 2 dispatcher (memory/schedule/confirm/cancel). */
  const executeInternal = useCallback(async (
    action: string, intent: DispatchIntent,
  ): Promise<Record<string, unknown>> => {
    const state = memoryRef.current;
    const text = intent.text;
    if (action === "internal_cancel") {
      setPending(null);
      setPendingForget(null);
      setPendingAsk(null);
      getDispatcher().cancelAll();
      return { result: "Okay, cancelled." };
    }
    if (action === "internal_confirm") {
      // Parked forget list first, then the trust-gate bar. Dispatcher
      // pending is consumed by the dispatcher itself before delegating.
      const forget = pendingForgetRef.current;
      if (forget) {
        setPendingForget(null);
        let next = memoryRef.current;
        for (const id of forget.ids) next = await deleteMemory(id);
        if (next) touchMemory(next);
        log(`Forgot ${forget.ids.length} memories (confirmed).`, "memory");
        return { result: `Forgot ${forget.ids.length} memor${forget.ids.length === 1 ? "y" : "ies"}.` };
      }
      const call = pendingRef.current;
      if (!call) return { result: "Nothing is waiting for a yes right now." };
      const outcome = await gateAndRun(call.server.id, call.tool,
        { ...call.args, _starfall_confirmed: true }, call.why);
      return outcome.error ? outcome : { result: "Done." };
    }
    if (!state?.settings.enabled && action !== "internal_recall") {
      return { error: "Memory is off in Starfall settings, so nothing was saved." };
    }
    if (action === "internal_remember") {
      const fact = extractDurableFact(text);
      const kind = (intent.kind as MemoryKind) || fact?.kind || "preference";
      const factText = fact?.text || text.replace(/^remember( that)?\s*/i, "");
      return { result: await saveFact(kind, factText, "starfall") };
    }
    if (action === "internal_recall") {
      const summary = state ? memorySummary(state.records) : "";
      const found = recallMemories(state?.records ?? [], text);
      return { result: found.length
        ? found.map((r) => r.text).join("; ")
        : summary ? summary.replace(/^- \(\w+\) /gm, "").replace(/\n/g, "; ")
        : "Nothing remembered about that yet." };
    }
    if (action === "internal_forget") {
      // Broad/multi forget confirms with the list first — never bulk-delete.
      const found = recallMemories(state?.records ?? [], text, 20);
      const plan = planForgetWithRecent(text, found, visibleRecords(state?.records ?? [])[0] ?? null);
      if (plan.action === "none") return { result: "Nothing matched that to forget." };
      if (plan.action === "confirm") {
        setPendingForget({ ids: plan.targets.map((t) => t.id),
          label: plan.targets.map((t) => t.text).join("; ") });
        const msg = `Forget ${plan.targets.length} memor${plan.targets.length === 1 ? "y" : "ies"}: ${plan.targets.map((t) => t.text).join("; ")}? Say yes to forget, no to keep.`;
        log(`Forget needs confirm (${plan.reason}): ${plan.targets.length} matched.`, "memory");
        return { needs_confirmation: true, message: msg };
      }
      let next = state!;
      for (const r of plan.targets) next = await deleteMemory(r.id);
      touchMemory(next);
      return { result: `Forgot: ${plan.targets[0].text}` };
    }
    if (action === "internal_forget_everything") {
      if (!pendingRef.current) {
        // First ask: park as pending confirm via a synthetic pending call is
        // overkill; require explicit second yes in words.
        if (!/yes.*forget everything|forget everything.*yes/i.test(text)) {
          return { needs_confirmation: true, message: "Forget everything I remember? Say: yes, forget everything." };
        }
      }
      touchMemory(await forgetEverything());
      log("Forgot everything (tombstones sync the forget to cloud).", "memory");
      return { result: "All memories forgotten." };
    }
    if (action === "internal_schedule") {
      return { result: await createScheduleFromWords(text) };
    }
    if (action === "internal_schedules_list") {
      const list = (state?.schedules ?? []).filter((x) => !x.deleted);
      return { result: list.length ? list.map((x) => `${describeSchedule(x)}${x.enabled ? "" : " (paused)"}`).join("; ") : "No schedules yet." };
    }
    if (action === "internal_schedule_cancel") {
      const query = text.toLowerCase();
      const match = (state?.schedules ?? []).find((x) => !x.deleted
        && (query.includes(x.actionText.toLowerCase().slice(0, 12)) || x.title.toLowerCase().split(" ").some((w) => w.length > 3 && query.includes(w))));
      if (!match) return { error: "No schedule matched that." };
      await upsertSchedule({ ...match, deleted: true, enabled: false, updatedAt: Date.now() });
      return { result: `Cancelled: ${describeSchedule(match)}` };
    }
    return { error: "Unknown internal action." };
  }, [createScheduleFromWords, gateAndRun, getDispatcher, log, saveFact, touchMemory, upsertSchedule]);

  executeInternalRef.current = executeInternal;

  const stopLive = useCallback((message = "Paused.") => {
    liveRef.current?.close();
    liveRef.current = null;
    setLiveState("off");
    setSpeaking(false);
    wakeLockRef.current?.release();
    wakeLockRef.current = null;
    setStatus(message);
  }, []);

  const startLive = useCallback(async () => {
    const key = keyRef.current;
    if (!key) return;
    preloadMcpSdk();
    setLiveState("connecting");
    setUserText(""); setAgentText("");
    userTextRef.current = ""; agentTextRef.current = "";
    const memState = memoryRef.current;
    // Live gets ONE function: propose_action. Decision 2 dispatcher
    // decides + executes MCP/memory/schedule in parallel.
    const declarations = buildProposeDeclaration(toolCandidates());
    const handCount = toolCandidates().length;
    const summary = memState?.settings.enabled
      ? memorySummary(memState.records) : "";
    const session = new LiveSession({
      onStatus: (s) => setStatus(s),
      onInputTranscript: (text) => {
        userTextRef.current += text;
        setUserText(userTextRef.current);
      },
      onOutputTranscript: (text) => {
        setSpeaking(true);
        agentTextRef.current += text;
        setAgentText(agentTextRef.current);
      },
      onTurnComplete: () => {
        setSpeaking(false);
        const spoken = userTextRef.current.trim();
        if (spoken) log(`You: “${spoken}”`, "you");
        if (spoken) {
          const mem = memoryRef.current;
          if (mem?.settings.enabled && mem.settings.autoSave) {
            if (isForgetRequest(spoken) && !/everything|all/.test(spoken.toLowerCase())) {
              void (async () => {
                const found = recallMemories(mem.records, spoken, 20);
                const plan = planForgetWithRecent(spoken, found, visibleRecords(mem.records)[0] ?? null);
                if (plan.action === "delete") {
                  let next = mem;
                  for (const r of plan.targets) next = await deleteMemory(r.id);
                  touchMemory(next);
                  log(`Forgot: ${plan.targets[0].text}`, "memory");
                } else if (plan.action === "confirm") {
                  setPendingForget({ ids: plan.targets.map((t) => t.id),
                    label: plan.targets.map((t) => t.text).join("; ") });
                  log(`Forget needs your yes first: ${plan.targets.map((t) => t.text).join("; ")}`, "memory");
                  liveRef.current?.sendText(`(Ask plainly: forget these ${plan.targets.length} memories — ${plan.targets.map((t) => t.text).join("; ")}? Wait for yes or no.)`);
                }
              })();
            } else {
              const fact = extractDurableFact(spoken);
              if (fact) {
                void memoryGate("save_memory", spoken).then((ok) => {
                  if (ok) void saveFact(fact.kind, fact.text);
                });
              }
            }
          }
        }
        if (agentTextRef.current.trim()) log(`Starfall: “${agentTextRef.current.trim()}”`, "gemini-4-live");
        userTextRef.current = ""; agentTextRef.current = "";
      },
      onInterrupted: () => { setSpeaking(false); log("You interrupted — Starfall stopped talking (barge-in).", "live"); },
      onToolCall: handleLiveToolCall,
      onToolCallCancelled: (ids) => log(`Live cancelled ${ids.length} tool call(s) after interruption.`, "live"),
      onUsage: (total) => setUsageTokens(total),
      onClose: (reason) => {
        setLiveState("off");
        setStatus(reason);
        log(reason, "live");
      },
    });
    liveRef.current = session;
    try {
      await session.connect(key, {
        voice, thinking, declarations,
        memorySummary: summary,
      });
      await session.startMic();
      setLiveAuth(session.authRoute);
      setLiveState("live");
      void acquireWakeLock().then((lock) => { wakeLockRef.current = lock; });
      setStatus(handCount
        ? `Listening — ${handCount} hand tools connected. Just tell me.`
        : "Listening. Pair a hand below and Decision 2 can act, too.");
      log(`Live session open (ears+mouth, voice ${voice}, auth: ${session.authRoute}, propose_action only; Decision 2 dispatcher parallel, ${handCount} MCP tools).`, "live");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "could not connect";
      session.close();
      liveRef.current = null;
      setLiveState("off");
      setStatus(`Could not start Gemini Live: ${msg}. Check your key and connection, then try again.`);
      log(`Live connect failed: ${msg}`, "live");
    }
  }, [handleLiveToolCall, log, memoryGate, saveFact, thinking, toolCandidates, touchMemory, voice]);

  /** No-key demo goal: local match → same trust gate → browser voice. */
  const handleDemoGoal = useCallback(async (spoken: string) => {
    const text = spoken.trim();
    if (!text || busyRef.current) return;
    log(`You: “${text}”`, "you");
    if (/^(stop|cancel|quiet)\b/i.test(text)) {
      setPending(null);
      setPendingForget(null);
      setPendingAsk(null);
      getDispatcher().cancelAll();
      window.speechSynthesis?.cancel();
      speakDemoRef.current("Okay, stopped.");
      return;
    }
    if (pendingForgetRef.current && /^(yes|yeah|confirm|go ahead|do it)\b/i.test(text)) {
      const forget = pendingForgetRef.current;
      setPendingForget(null);
      let next = memoryRef.current;
      for (const id of forget.ids) next = await deleteMemory(id);
      if (next) touchMemory(next);
      speakDemoRef.current(`Forgot ${forget.ids.length} memor${forget.ids.length === 1 ? "y" : "ies"}.`);
      return;
    }
    if (pendingForgetRef.current && /^no\b/i.test(text)) {
      setPendingForget(null);
      speakDemoRef.current("Okay, keeping those memories.");
      return;
    }
    if (getDispatcher().pendingIntent && /^(yes|yeah|confirm|go ahead|do it|no|nope)\b/i.test(text)) {
      const outcome = await getDispatcher().run({ text, source: "demo", heardAt: Date.now() });
      speakDemoRef.current(outcome.error ? String(outcome.error)
        : String(outcome.result ?? outcome.message ?? "Done."));
      return;
    }
    if (pendingRef.current && /^(yes|yeah|confirm|go ahead|do it)\b/i.test(text)) {
      const call = pendingRef.current;
      speakDemoRef.current("Got it.");
      const outcome = await gateAndRun(call.server.id, call.tool,
        { ...call.args, _starfall_confirmed: true }, call.why);
      speakDemoRef.current(outcome.error ? String(outcome.error) : "Done.");
      return;
    }
    // Memory + schedule words work in demo too, same gate, no key needed.
    const mem = memoryRef.current;
    if (/what do you remember/i.test(text)) {
      const summary = mem ? memorySummary(mem.records) : "";
      speakDemoRef.current(summary ? `I remember: ${summary.replace(/^- \(\w+\) /gm, "").replace(/\n/g, "; ")}` : "I do not remember anything yet. Tell me: remember that…");
      return;
    }
    if (isForgetRequest(text) && !/everything|all/.test(text.toLowerCase())) {
      const found = mem ? recallMemories(mem.records, text, 20) : [];
      const plan = planForgetWithRecent(text, found, mem ? visibleRecords(mem.records)[0] ?? null : null);
      if (plan.action === "none") {
        speakDemoRef.current("Nothing matched that to forget.");
      } else if (plan.action === "confirm") {
        setPendingForget({ ids: plan.targets.map((t) => t.id),
          label: plan.targets.map((t) => t.text).join("; ") });
        speakDemoRef.current(`Forget ${plan.targets.length} memor${plan.targets.length === 1 ? "y" : "ies"}: ${plan.targets.map((t) => t.text).join("; ")}? Say yes to forget, no to keep.`);
      } else {
        let next = mem;
        for (const r of plan.targets) next = await deleteMemory(r.id);
        if (next) touchMemory(next);
        speakDemoRef.current(`Forgot: ${plan.targets[0].text}`);
      }
      return;
    }
    const fact = mem?.settings.enabled && mem.settings.autoSave ? extractDurableFact(text) : null;
    if (fact && /remember|my name is|call me|i prefer/i.test(text)) {
      if (await memoryGate("save_memory", text)) speakDemoRef.current(await saveFact(fact.kind, fact.text));
      return;
    }
    if (/\b(remind me|schedule|every weekday|every day|tomorrow)\b/i.test(text) && parseScheduleWords(text)) {
      speakDemoRef.current(await createScheduleFromWords(text));
      return;
    }
    if (/\b(my schedules|list schedules|what.*scheduled)\b/i.test(text)) {
      const list = (mem?.schedules ?? []).filter((x) => !x.deleted);
      speakDemoRef.current(list.length ? list.map((x) => describeSchedule(x)).join("; ") : "No schedules yet.");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    preloadMcpSdk();
    try {
      const tools = toolCandidates();
      if (!tools.length) {
        speakDemoRef.current("I heard you. This is demo mode — add your free key for Gemini Live, and pair your DroidPod below so I can act.");
        return;
      }
      const match = matchToolLocally(text, tools);
      if (!match) {
        speakDemoRef.current("Demo mode could not match that to a paired tool. With your free key, Gemini Live understands properly.");
        return;
      }
      log(`Demo local match: “${text}” → ${match.tool} (labelled demo fallback, Decision 2 offline)`, "demo-fallback");
      // Mutating tools in demo park a confirm in the dispatcher — the
      // person's yes is required here too, same as the key lane.
      const outcome = await getDispatcher().run({
        text, suggestedTool: match.tool, source: "demo", heardAt: Date.now(),
      });
      speakDemoRef.current(outcome.error ? String(outcome.error)
        : outcome.needs_confirmation || outcome.needs_input
          ? String(outcome.message ?? "Just to be safe, should I go ahead? Say yes.")
          : "Done.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [createScheduleFromWords, gateAndRun, getDispatcher, log, memoryGate, saveFact, toolCandidates, touchMemory]);
  handleDemoGoalRef.current = handleDemoGoal;

  const startDemoVoice = () => {
    const w = window as unknown as Record<string, unknown>;
    const Ctor = (w.SpeechRecognition ?? w.webkitSpeechRecognition) as
      | (new () => {
          continuous: boolean; interimResults: boolean; lang: string;
          onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
          onend: (() => void) | null; onerror: (() => void) | null;
          start: () => void; stop: () => void;
        })
      | undefined;
    if (!Ctor) {
      speakDemoRef.current("Demo voice recognition is not available in this browser. You can type below, or add your free key for Gemini Live.");
      return;
    }
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) {
          const text = r[0].transcript.trim();
          setUserText(text);
          if (text) void handleDemoGoal(text);
        } else setUserText(r[0].transcript);
      }
    };
    rec.onend = () => {
      if (wantDemoRef.current) {
        setTimeout(() => { if (wantDemoRef.current) { try { rec.start(); } catch { /* running */ } } }, 80);
      } else setDemoListening(false);
    };
    rec.onerror = () => { /* restart loop recovers */ };
    recognitionRef.current = rec;
    wantDemoRef.current = true;
    rec.start();
    setDemoListening(true);
    void acquireWakeLock().then((lock) => { wakeLockRef.current = lock; });
    speakDemoRef.current("Listening — demo mode. Add your free key for real Gemini Live voice.");
  };

  const stopDemoVoice = () => {
    wantDemoRef.current = false;
    recognitionRef.current?.stop();
    setDemoListening(false);
    wakeLockRef.current?.release();
    wakeLockRef.current = null;
    window.speechSynthesis?.cancel();
    setSpeaking(false);
    setStatus("Paused.");
  };

  const listening = liveState === "live" || demoListening;
  // One honest phase for disc + label: what Starfall is doing right now.
  const phase = liveState === "connecting" ? "connecting"
    : speaking ? "speaking"
    : busy && listening ? "thinking"
    : listening ? "listening"
    : busy ? "working" : "idle";
  const phaseLabel = { connecting: "Connecting…", speaking: "Speaking", thinking: "Thinking…", listening: "Listening", working: "Working…", idle: "" }[phase];
  const startTalking = () => {
    if (keyRef.current) void startLive();
    else startDemoVoice();
  };
  const stopTalking = () => {
    if (liveState !== "off") stopLive();
    if (demoListening) stopDemoVoice();
  };

  const sendTyped = () => {
    const text = typed.trim();
    if (!text) return;
    setTyped("");
    setUserText(text);
    if (liveState === "live") {
      liveRef.current?.sendText(text);
      log(`You (typed): “${text}”`, "you");
    } else if (keyRef.current) {
      // Decision lane works typed too — voice is optional, safety is not.
      log(`You (typed): “${text}”`, "you");
      getDispatcher().dispatch({ text, source: "typed", heardAt: Date.now() });
    } else {
      void handleDemoGoal(text);
    }
  };

  /** 24/7 cloud automation opt-in: upload profile to Vercel executor. */
  const uploadAutomation = async (enable: boolean) => {
    const mem = memoryRef.current;
    if (!mem) return;
    setCloud24Busy(true);
    try {
      const secret = (await loadSyncSecret()) || syncCodeInput.trim();
      if (!secret && !githubRef.current?.user) {
        setCloud24Msg("Generate a sync code in Memory first — it is your cloud identity.");
        return;
      }
      const identity = await automationIdentity(secret || "github-session", Boolean(githubRef.current?.user));
      if (!enable) {
        await fetch(identity.endpoint, { method: "DELETE", headers: identity.headers, credentials: "same-origin" });
        touchMemory(await saveMemorySettings({ ...mem.settings, cloud24: false }));
        setCloud24Msg("24/7 cloud automation off. Cloud profile deleted.");
        log("24/7 cloud automation off, profile deleted.", "cloud");
        return;
      }
      // Web Push subscription so Starfall can notify when closed.
      let pushSubscription: unknown = null;
      try {
        if ("Notification" in window) await Notification.requestPermission();
        const reg = await navigator.serviceWorker?.ready;
        const keyRes = await fetch("/api/push-key").then((r) => r.json()) as { configured: boolean; publicKey: string };
        if (reg && keyRes.configured && Notification.permission === "granted") {
          const sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: Uint8Array.from(
              atob(keyRes.publicKey.replaceAll("-", "+").replaceAll("_", "/")),
              (c) => c.charCodeAt(0)),
          });
          pushSubscription = sub.toJSON();
        }
      } catch { /* push optional, executor still runs */ }
      const res = await fetch(identity.endpoint, {
        method: "PUT", credentials: "same-origin",
        headers: { ...identity.headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: true,
          pauseAll: mem.settings.schedulesPaused,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Dhaka",
          schedules: mem.schedules,
          servers: serversRef.current.filter((s) => s.url).map((s) => ({
            id: s.id, name: s.name, url: s.url, token: s.token, headers: s.headers,
            scopes: s.scopes, paused: s.paused, tools: s.tools,
          })),
          pushSubscription,
          byokKey: mem.settings.cloudKeyVault ? keyRef.current : undefined,
          clearByok: !mem.settings.cloudKeyVault,
        }),
      });
      const data = await res.json() as { ok?: boolean; cloudSchedules?: number; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      touchMemory(await saveMemorySettings({ ...mem.settings, cloud24: true }));
      setCloud24Msg(`24/7 cloud automation on — ${data.cloudSchedules ?? 0} cloud schedules. Runs every ~5 min even when this app is closed. Risky steps push a confirm, never run silently.`);
      log("24/7 cloud automation profile uploaded to Vercel (secrets encrypted server-side).", "cloud");
    } catch (err) {
      setCloud24Msg(`Could not turn on 24/7: ${err instanceof Error ? err.message : "unknown"}`);
    } finally { setCloud24Busy(false); }
  };

  const confirmPending = async () => {
    if (pendingForgetRef.current) {
      const outcome = await executeInternalRef.current("internal_confirm",
        { text: "yes", source: "typed", heardAt: Date.now() });
      setPendingAsk(null);
      speakDemoRef.current(String(outcome.result ?? "Done."));
      return;
    }
    if (getDispatcher().pendingIntent) {
      const outcome = await getDispatcher().confirmPending();
      setPendingAsk(null);
      const note = outcome.error ? String(outcome.error) : String(outcome.result ?? "Done.");
      if (liveState === "live") liveRef.current?.sendText(`(The person tapped confirm. ${note} Tell them briefly.)`);
      else speakDemoRef.current(note);
      return;
    }
    const call = pendingRef.current;
    if (!call) return;
    const outcome = await gateAndRun(call.server.id, call.tool,
      { ...call.args, _starfall_confirmed: true }, call.why);
    const note = outcome.error ? String(outcome.error) : `Done: ${call.tool} finished.`;
    if (liveState === "live") {
      liveRef.current?.sendText(`(The person tapped confirm. ${note} Tell them briefly.)`);
    } else speakDemoRef.current(note);
  };
  const cancelPending = () => {
    setPending(null);
    setPendingForget(null);
    setPendingAsk(null);
    getDispatcher().rejectPending();
    if (liveState === "live") {
      liveRef.current?.sendText("(The person cancelled that action. Acknowledge briefly, do not run it.)");
    } else speakDemoRef.current("Okay, cancelled.");
  };

  const saveKey = async () => {
    const key = keyInput.trim();
    if (!key) { setKeyMsg("Paste your free Gemini key first. It stays on this device."); return; }
    setKeyBusy(true);
    const test = await testGeminiKey(key);
    if (!test.ok) { setKeyMsg(test.message); setKeyBusy(false); return; }
    await saveGeminiKey(key);
    keyRef.current = key;
    setKeyReady(true);
    setKeyMask(maskKey(key));
    setKeyInput("");
    setKeyMsg(test.message);
    setKeyBusy(false);
    setStatus("Key saved. Tap talk to start.");
  };

  const removeKey = async () => {
    stopTalking();
    await removeGeminiKey();
    keyRef.current = null;
    setKeyReady(false);
    setKeyMask("");
    setKeyMsg("Key removed from this device. Demo mode is on.");
  };

  const updateServer = (id: string, patch: Partial<McpServerConfig>) =>
    setServers((list) => list.map((x) => (x.id === id ? { ...x, ...patch } : x)));

  const testMcp = async (server: McpServerConfig) => {
    if (server.paused) { log(`${server.name} is paused. Unpause to pair.`, "mcp"); return; }
    updateServer(server.id, { status: "connecting", note: "Reaching your hands…" });
    try {
      const tools = await listMcpTools(server);
      const merged = tools.map((t) => ({
        ...t,
        allowed: server.tools.find((old) => old.name === t.name)?.allowed ?? true,
      }));
      updateServer(server.id, {
        status: "connected", tools: merged,
        route: server.route, note: tools.length ? `${tools.length} tools (${server.route ?? "direct"}).` : "Connected, but no tools listed.",
      });
      log(`${server.name}: connected, ${tools.length} tools (${tools.slice(0, 6).map((t) => t.name).join(", ")}${tools.length > 6 ? "…" : ""})`, "mcp");
      setStatus("Hands connected.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "unreachable";
      updateServer(server.id, { status: /HTTPS/.test(msg) ? "needs-https" : "unreachable", tools: [], note: msg });
      log(`${server.name}: ${msg}`, "mcp");
    }
  };

  useEffect(() => {
    const t = setTimeout(() => {
      void saveSecret("mcp-servers", JSON.stringify(servers.map(({ status: _status, ...rest }) => rest)));
    }, 600);
    return () => clearTimeout(t);
  }, [servers]);


  /* Local timer execution + event polling while PWA is open/installed. */
  useEffect(() => {
    const tick = () => {
      const state = memoryRef.current;
      if (!state || state.settings.schedulesPaused) return;
      const nowMs = Date.now();
      for (const schedule of state.schedules) {
        if (schedule.deleted || !schedule.enabled) continue;
        if (schedule.kind === "time" && schedule.nextRunAt && schedule.nextRunAt <= nowMs) {
          if (inQuietHours()) {
            log(`Quiet hours — holding “${schedule.title}” until morning.`, "schedule");
            void upsertSchedule({ ...schedule, nextRunAt: nowMs + 30 * 60_000, updatedAt: nowMs });
          } else {
            void runScheduleRef.current(schedule);
          }
        }
        if (schedule.kind === "event") {
          const duePoll = !schedule.lastRunAt
            || nowMs - schedule.lastRunAt >= schedule.pollMinutes * 60_000;
          if (duePoll && !inQuietHours()) void pollEventSchedule(schedule);
        }
      }
    };
    const pollEventSchedule = async (schedule: ScheduleRecord) => {
      const server = serversRef.current.find((x) => x.id === schedule.eventServerId);
      const tool = server?.tools.find((t) => t.name === schedule.eventTool);
      if (!server || !tool || server.paused || server.status !== "connected") return;
      const cls = classifyTool(tool.name, tool.annotations);
      if (!cls.readOnly || !tool.allowed || !server.scopes.includes("read")) return;
      const filled = fillToolArgs(tool.inputSchema, {}, schedule.eventCondition);
      if (!filled.ok) {
        log(`Event check held: ${tool.name} needs ${filled.missing.join(", ")} — not guessing.`, "schedule");
        return;
      }
      await upsertSchedule({ ...schedule, lastRunAt: Date.now(), updatedAt: Date.now() });
      try {
        const result = await callMcpTool(server, tool.name, filled.args, { retry: true });
        const verdict = await decideDirect({
          candidates: ["schedule_action", "do_nothing"],
          state: {
            gazeTarget: null, gazePoint: { x: 0.5, y: 0.5 }, dwellMs: 0, blink: "none",
            mouth: { open: 0, smile: 0, speaking: false },
            voice: { transcript: `Event condition: ${schedule.eventCondition}. Latest ${tool.name} result: ${result.slice(0, 800)}`, isFinal: true, msSinceSpeechEnd: 0 },
            screen: { openApp: server.name, scrollMode: false, recentActions: [] },
            trigger: "event_schedule",
          },
        }, keyRef.current ?? undefined);
        setCycles((c) => c + 1);
        if (verdict.action === "schedule_action" && verdict.intentNow >= 0.5) {
          log(`Event matched (${verdict.source}): ${schedule.eventCondition}`, "schedule");
          await runScheduleRef.current(schedule);
        }
      } catch (err) {
        log(`Event check failed kindly: ${err instanceof Error ? err.message : "unknown"} — will retry next poll.`, "schedule");
      }
    };
    const timer = window.setInterval(tick, 20_000);
    const onOnline = () => queueCloudSync();
    window.addEventListener("online", onOnline);
    return () => { window.clearInterval(timer); window.removeEventListener("online", onOnline); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log, queueCloudSync, upsertSchedule]);

  const doCloudSync = async (codeOverride?: string) => {
    const code = (codeOverride ?? syncCodeInput).trim() || (await loadSyncSecret()) || "";
    if (!code) { setSyncMsg("Generate a sync code, or paste yours from another device."); return; }
    setSyncBusy(true);
    try {
      await saveSyncSecret(code);
      setHasSyncCode(true);
      const result = await syncCloudMemory(code, { github: Boolean(github?.user) });
      applyMemory(result.state);
      setSyncCodeInput("");
      setSyncMsg(`${result.message} Pulled ${result.pulled} cloud memories, merged with this device.`);
      log(result.message, "memory");
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : "Cloud sync failed. Local memory is safe.");
    } finally { setSyncBusy(false); }
  };

  const exportMemoryFile = () => {
    const state = memoryRef.current;
    if (!state) return;
    const blob = new Blob([exportMemory(state)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "starfall-memory.json";
    a.click();
    URL.revokeObjectURL(url);
    log("Memory exported as one JSON file. It contains your memories in plain words — keep it safe.", "memory");
  };

  const importMemoryFile = async (file: File) => {
    try {
      const result = await importMemory(await file.text());
      touchMemory(result.state);
      setSyncMsg(`Imported ${result.added} memories (${result.skipped} skipped as duplicates or secrets).`);
      log(`Memory import: ${result.added} added, ${result.skipped} skipped.`, "memory");
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : "Import failed.");
    }
  };

  /** Optional sync through the user's own MCP memory server. */
  const syncMcpMemory = async (direction: "pull" | "push") => {
    const state = memoryRef.current;
    const server = serversRef.current.find((x) => x.id === state?.settings.syncServerId);
    if (!state || !server) { setSyncMsg("Pick a paired memory server first."); return; }
    const tools = findMemoryTools(server);
    const tool = direction === "pull" ? tools.read : tools.write;
    if (!tool) { setSyncMsg(`No memory ${direction === "pull" ? "read" : "write"} tool found on ${server.name}. Pair & list tools first.`); return; }
    if (direction === "pull" && !state.settings.syncRead) { setSyncMsg("Turn on MCP memory read first."); return; }
    if (direction === "push" && !state.settings.syncWrite) { setSyncMsg("Turn on MCP memory write first."); return; }
    if (!tool.allowed || !server.scopes.includes(tool.scope)) {
      setSyncMsg(`Allow ${tool.name} (${tool.scope} scope) on ${server.name} first.`);
      return;
    }
    setSyncBusy(true);
    try {
      if (direction === "push") {
        if (!(await memoryGate("save_memory", "Sync Starfall memory to my MCP memory server"))) {
          setSyncMsg("Decision 2 held that sync."); return;
        }
        await callMcpTool(server, tool.name, memoryToolArgs(tool, exportMemory(state)));
        setSyncMsg(`Memory pushed to ${server.name} via ${tool.name}.`);
        log(`MCP memory push → ${server.name} ${tool.name}`, "memory");
      } else {
        const text = await callMcpTool(server, tool.name, memoryToolArgs(tool, "Starfall memory"));
        const incoming = parseSyncedMemory(text);
        let next = state;
        let added = 0;
        for (const item of incoming) {
          const result = await addMemory(item.kind, item.text, "synced", 0.8);
          next = result.state;
          if (result.record) added++;
        }
        touchMemory(next);
        setSyncMsg(`Pulled ${added} memories from ${server.name}.`);
        log(`MCP memory pull ← ${server.name}: ${added} added.`, "memory");
      }
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : "MCP memory sync failed.");
    } finally { setSyncBusy(false); }
  };

  const connectedCount = servers.filter((s) => s.status === "connected" && !s.paused).length;
  const toolCount = toolCandidates().length;
  const memRecords = memory ? visibleRecords(memory.records) : [];
  const activeSchedules = memory ? memory.schedules.filter((x) => !x.deleted && x.enabled) : [];
  const nextSchedule = [...activeSchedules].sort((a, b) => (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity))[0];
  const latestFeed = feed[0];
  const hasNow = Boolean(nextSchedule || memRecords.length || latestFeed);
  const scopeLabel: Record<McpScope, string> = {
    read: "Read", click: "Tap and click", type: "Type", send: "Send",
    delete: "Delete", execute: "Run commands",
  };
  const scheduleExamples = [
    "Tomorrow 7pm remind me to call home",
    "Every weekday 9am open WhatsApp",
    "Every day 10pm remind me to take medicine",
  ];
  const submitScheduleWords = () => {
    const words = schedWords.trim();
    if (!words) return;
    void createScheduleFromWords(words).then((msg) => {
      showNotice(msg);
      // Only clear on success; a missing time keeps the words to fix.
      if (msg.startsWith("Done.")) setSchedWords("");
    });
  };

  return (
    <LazyMotion features={domAnimation} strict><MotionConfig reducedMotion="user" transition={spring}>
    <div className="app" data-view={view} data-theme={themeMode}>
      <aside className="sidebar">
        <div className="side-brand"><motion.span className="brand-mark" aria-hidden animate={listening ? { scale: [1, 1.18, 1] } : { scale: 1 }} transition={listening ? { duration: 1.6, repeat: Infinity, ease: "easeInOut" } : spring}>✦</motion.span><span className="brand-word">Starfall</span></div>
        <p className="side-section">Workspace</p><nav className="side-nav" aria-label="Main">
          {([["talk", Mic, "Talk"], ["activity", History, "Activity"], ["memory", Brain, "Memory"], ["schedules", CalendarClock, "Schedules"], ["hands", Hand, "Connectors"], ["key", KeyRound, "Keys"], ["settings", Settings, "Settings"]] as const).map(([id, Icon, label]) => (
            <motion.button key={id} {...tap} className={view === id ? "active" : ""} onClick={() => go(id)} aria-current={view === id ? "page" : undefined}>
              {view === id && <motion.span className="nav-pill" layoutId="side-nav-pill" transition={spring} aria-hidden />}
              <span className="nav-label"><Icon size={16} /> {label}</span>
            </motion.button>
          ))}
        </nav>
        <div className="side-foot">
          <p className="foot-state"><span className={`foot-dot ${keyReady ? "on" : ""}`} aria-hidden /><span><strong>{keyReady ? "Gemini voice" : "Demo mode"}</strong><small>{connectedCount ? `${connectedCount} device${connectedCount === 1 ? "" : "s"} connected` : keyReady ? "Real voice on" : "Browser voice"}</small></span></p>
          <button className="theme-toggle" onClick={() => setThemeMode(themeMode === "dark" ? "light" : "dark")} aria-label="Toggle light and dark mode">
            {themeMode === "dark" ? <Sun size={15}/> : <Moon size={15}/>} {themeMode === "dark" ? "Light mode" : "Dark mode"}
          </button>
          <button className="foot-account" onClick={() => { if (github?.user) { go("account"); } else { openAuth("login"); go("login"); } }}>
            {github?.user?.avatar
              ? <img className="foot-avatar" src={github.user.avatar} alt="" />
              : <span className="foot-avatar foot-avatar-empty"><UserRound size={15} /></span>}
            <span><strong>{github?.user ? github.user.login : "Log in"}</strong><small>{github?.user ? "Account" : "or create an account"}</small></span>
          </button>
          {!installed && installEvent && (
            <button className="btn ghost small" onClick={() => { void installEvent.prompt(); void installEvent.userChoice.then(() => setInstallEvent(null)); }}>
              Install
            </button>
          )}
        </div>
      </aside>
      <div className="main">
      <header className="topbar">
        <span className="topbar-brand"><span className="brand-mark" aria-hidden>✦</span> Starfall <span className="crumb-sep">/</span> <span className="crumb-page">{({talk:"Talk",activity:"Activity",memory:"Memory",schedules:"Schedules",hands:"Connectors",key:"Keys",settings:"Settings",account:"Account",login:"Log in",signup:"Create account"} as Record<string,string>)[view] || view}</span></span>
        <button className="theme-toggle top-theme" onClick={() => setThemeMode(themeMode === "dark" ? "light" : "dark")} aria-label="Toggle light and dark mode">{themeMode === "dark" ? <Sun size={16}/> : <Moon size={16}/>}</button>
        {phase !== "idle" && <span className="topbar-status"><motion.span className="dot on" aria-hidden animate={{ scale: [1, 1.7, 1], opacity: [1, .55, 1] }} transition={{ duration: 1.4, repeat: Infinity }} />{phaseLabel}</span>}
      </header>

      {updateReady && (
        <div className="banner" role="status">A new version is available.
          <button className="btn small" onClick={() => window.location.reload()}>Refresh</button>
        </div>
      )}
      {!installed && !installEvent && isIos() && (
        <div className="banner">On iPhone: tap Share, then “Add to Home Screen” to install Starfall Agent.</div>
      )}

      <motion.section className={`hero voice-home ${hasNow ? "" : "solo"}`} id="talk" data-page="talk" aria-label="Talk to Starfall Agent" {...fadeUp} transition={{ ...spring, delay: .02 }}>
        <div className="stage">
          <p className="session-strip">
            {liveState === "live" ? "Gemini Live" : keyReady ? "Gemini Live ready" : "Demo mode · browser voice"}
            {" · "}{connectedCount ? `${connectedCount} connected · ${toolCount} tools` : "no connectors paired"}
            {" · "}{memRecords.length} remembered
            {liveState === "live" && liveAuth ? ` · auth ${liveAuth}` : ""}
            {usageTokens > 0 ? ` · ${usageTokens.toLocaleString()} session tokens` : ""}
            {cycles > 0 ? ` · ${cycles} decision checks` : ""}
          </p>

          <div className="talk-greet">
            <h1>{new Date().getHours() < 12 ? "Good morning" : new Date().getHours() < 18 ? "Good afternoon" : "Good evening"}</h1>
            <p>Talk to Starfall. It listens, thinks, then acts, and asks before anything risky.</p>
          </div>

          {/* Presence is visual state only — the one action is in the dock below. */}
          <Presence state={phase === "connecting" ? "working" : phase} />

          <div className="talk-state" aria-live="polite">
            {phaseLabel
              ? <p className="phase-line" role="status"><span className="phase-dot" aria-hidden />{phaseLabel}{phase === "listening" ? " — speak naturally, interrupt anytime" : phase === "thinking" ? " — deciding what to do" : phase === "speaking" ? " — interrupt anytime, just speak" : ""}</p>
              : <p className="phase-line is-idle">{voice} voice · {thinking === "MINIMAL" ? "Fast" : "Deep"} thinking</p>}
            {status && status !== agentText && <p className="status-line" role="status">{status}</p>}
            {listening && <p className="stage-hint">Screen stays awake while listening — browsers cannot hear with the screen off.</p>}
          </div>

          <div className="talk-dock">
            <motion.button {...tap} whileHover={{ y: -1 }} transition={springSoft} className="orb-hint" aria-pressed={listening} onClick={listening || liveState === "connecting" ? stopTalking : startTalking}>{listening ? <><Square size={15} /> Stop listening</> : liveState === "connecting" ? "Connecting…" : <><Mic size={16} /> Tap to talk</>}</motion.button>
            <span className="dock-divider" aria-hidden />
            <label className="dock-voice">Voice
              <select value={voice} disabled={listening || liveState === "connecting"} aria-label="Live voice" onChange={(e) => { setVoice(e.target.value); showNotice(`Voice: ${e.target.value}`); }}>{LIVE_VOICES.map((v) => <option key={v} value={v}>{v}</option>)}</select>
            </label>
            <div className="dock-thinking" role="group" aria-label="Thinking level">
              <span>Thinking</span>
              <div className="segmented">
                <button type="button" aria-pressed={thinking === "MINIMAL"} disabled={listening || liveState === "connecting"} onClick={() => { setThinking("MINIMAL"); showNotice("Thinking: Fast"); }}>Fast</button>
                <button type="button" aria-pressed={thinking === "LOW"} disabled={listening || liveState === "connecting"} onClick={() => { setThinking("LOW"); showNotice("Thinking: Deep"); }}>Deep</button>
              </div>
            </div>
          </div>

          <div className="captions" aria-live="polite">
            {userText || agentText ? (<>
              {userText && <motion.p key="u" className="caption you" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}><span>You</span>{userText}</motion.p>}
              {agentText && <motion.p key="a" className="caption agent" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}><span>Starfall</span>{agentText}</motion.p>}
            </>) : (
              <p className="say-examples">Try {["Remind me tomorrow at 7pm", "What can you do?", "Remember that I like tea"].map((x, i) => (<span key={x}>{i > 0 ? " · " : ""}<button type="button" onClick={() => { setTyped(x); typedRef.current?.focus(); }}>“{x}”</button></span>))}</p>
            )}
          </div>

          <AnimatePresence>{(pending || pendingForget || pendingAsk) && (
            <motion.div className="confirm-bar stage-confirm" role="alert" initial={{ opacity: 0, y: 14, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: .98 }} transition={spring}>
              <span>{pending
                ? <>Run <strong>{pending.tool.replaceAll("_", " ")}</strong> on {pending.server.name}?</>
                : pendingForget
                  ? <>Forget <strong>{pendingForget.label}</strong>?</>
                  : <>{pendingAsk} — go ahead?</>}</span>
              <span className="row">
                <button className="btn small" onClick={() => void confirmPending()}>Yes, go ahead</button>
                <button className="btn ghost small" onClick={cancelPending}>Cancel</button>
              </span>
            </motion.div>
          )}</AnimatePresence>

          <div className="stage-foot">
            <div className="type-fallback">
              <input ref={typedRef} type="text" value={typed} placeholder="Or type what you need"
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") sendTyped(); }}
                aria-label="Or type what you need" />
              {typed.trim() && <motion.button {...tap} className="send-text" onClick={sendTyped}>Send</motion.button>}
            </div>
          </div>
        </div>

        {hasNow && (
        <aside className="now-panel" aria-label="Now">
          {nextSchedule && (
            <button className="now-row" onClick={() => go("schedules")}>
              <CalendarClock size={18} className="now-icon" aria-hidden />
              <span className="now-text"><strong>{describeSchedule(nextSchedule)}</strong><small>Next reminder</small></span>
            </button>
          )}
          {memRecords.length > 0 && (
            <button className="now-row" onClick={() => go("memory")}>
              <Brain size={18} className="now-icon" aria-hidden />
              <span className="now-text"><strong>{memRecords.length} remembered</strong><small>Memory stays on this device</small></span>
            </button>
          )}
          {latestFeed && (
            <button className="now-row" onClick={() => go("activity")}>
              <History size={18} className="now-icon" aria-hidden />
              <span className="now-text"><strong className="now-latest">{latestFeed.text}</strong><small>{latestFeed.label} · {latestFeed.at}</small></span>
            </button>
          )}
        </aside>
        )}
      </motion.section>

      <motion.div key={`grid-${view}`} className="grid" {...fadeUp} transition={spring}>
        <div className="stack">
          <section className="card" id="key" data-page="key" aria-label="Your free key">
            <h2 tabIndex={-1}>Keys</h2>
            <p className="sub">One free Gemini key powers voice and decisions. It stays encrypted on this device.</p>
            {keyReady ? (
              <>
                <p className="status">Key saved · <span className="ok">{keyMask}</span></p>
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="btn ghost small danger" onClick={() => armOrRun("remove-key", "remove your key", () => { void removeKey(); showNotice("Key removed. Demo mode is on."); })}>{confirmAction === "remove-key" ? "Tap again to remove" : "Remove key"}</button>
                </div>
              </>
            ) : (<>
              <label className="field-label" htmlFor="gemini-key">Gemini API key</label>
              <div className="row">
                <input id="gemini-key" type="password" value={keyInput} placeholder="Paste your Gemini key…"
                  onChange={(e) => setKeyInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") void saveKey(); }}
                  aria-label="Gemini API key" autoComplete="off" />
                <button className="btn" disabled={keyBusy || !keyInput.trim()} onClick={() => void saveKey()}>{keyBusy ? "Checking…" : "Save key"}</button>
              </div></>
            )}
            {keyMsg && <p className="mono" style={{ marginTop: 8 }} role="status">{keyMsg}</p>}
            <details className="section-details"><summary>Privacy and free tier</summary>
              <p>Your key is encrypted on this device and sent only to Google. A short-lived token is tried first so the key stays out of the voice connection address. No key? Demo mode still works.</p>
              <p>Free key: $0, but Google may use free-tier data to improve its products. Paid key: Google does not. Get one free at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>.</p>
              <p>Honest status: no live session has run in this build yet. Your first talk with your key is the real test, and errors will say so plainly.</p>
            </details>
          </section>


          <section className="card" id="memory" data-page="memory" aria-label="Memory">
            <h2 tabIndex={-1}>Memory</h2>
            <p className="sub">On this device.</p>
            {!memory ? <p className="mono">Loading memory…</p> : (
              <>
                <div className="settings-list mem-switches">
                  <div className="setting-row">
                    <div><h3>Memory</h3><p>{memory.settings.enabled ? `${visibleRecords(memory.records).length} ${visibleRecords(memory.records).length === 1 ? "thing" : "things"} remembered${memory.settings.pendingSync ? " · cloud sync pending" : ""}.` : "Starfall is not remembering anything new."}</p></div>
                    <button className="switch" role="switch" aria-checked={memory.settings.enabled} aria-label={`Memory ${memory.settings.enabled ? "on" : "off"}`}
                      onClick={() => void saveMemorySettings({ ...memory.settings, enabled: !memory.settings.enabled }).then(touchMemory)}>
                      <span className="switch-track"><span className="switch-dot" /></span>{memory.settings.enabled ? "On" : "Off"}
                    </button>
                  </div>
                  <div className="setting-row">
                    <div><h3>Auto-remember</h3><p>Save durable facts from what you say, without asking each time.</p></div>
                    <button className="switch" role="switch" aria-checked={memory.settings.autoSave} aria-label={`Auto-remember ${memory.settings.autoSave ? "on" : "off"}`}
                      onClick={() => void saveMemorySettings({ ...memory.settings, autoSave: !memory.settings.autoSave }).then(touchMemory)}>
                      <span className="switch-track"><span className="switch-dot" /></span>{memory.settings.autoSave ? "On" : "Off"}
                    </button>
                  </div>
                </div>
                <details className="section-details"><summary>What is never saved</summary><p>Secrets are never saved: no keys, codes or passwords. Transcripts are not stored, only durable facts you can edit or forget below.</p></details>
                {lastSavedId && visibleRecords(memory.records).some((r) => r.id === lastSavedId) && (
                  <div className="row" style={{ marginTop: 8 }}>
                    <span className="pill">just remembered</span>
                    <button className="btn ghost small" onClick={() => {
                      void deleteMemory(lastSavedId).then(touchMemory);
                      setLastSavedId(null);
                    }}>Undo</button>
                  </div>
                )}
                <label className="field-label" htmlFor="new-memory">Add something to remember</label>
                <div className="row">
                  <input id="new-memory" type="text" value={newMemText} placeholder="e.g. I like short answers"
                    aria-label="New memory"
                    onChange={(e) => setNewMemText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && newMemText.trim()) {
                        void saveFact(newMemKind, newMemText).then(() => setNewMemText(""));
                      }
                    }} />
                  <button className="btn" disabled={!newMemText.trim()} onClick={() => {
                    if (newMemText.trim()) void saveFact(newMemKind, newMemText).then(() => { setNewMemText(""); showNotice("Remembered."); });
                  }}>Remember</button>
                </div>
                <div className="row mem-kind-row">
                  <span className="src">Kind</span>
                  <select value={newMemKind} aria-label="Memory kind"
                    onChange={(e) => setNewMemKind(e.target.value as MemoryKind)}>
                    {MEMORY_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                  </select>
                </div>
                <div className="mem-list">
                  {visibleRecords(memory.records).map((r) => (
                    <div className="mem-row" key={r.id}>
                      <p className="mem-meta">{MEMORY_KINDS.find((k) => k.id === r.kind)?.label ?? r.kind} · {r.source === "you said" ? "You told Starfall" : r.source === "starfall" ? "Starfall noticed" : r.source === "imported" ? "Imported" : "Synced"}</p>
                      {editMemId === r.id ? (
                        <div className="row" style={{ marginTop: 6 }}>
                          <input type="text" value={editMemText} aria-label="Edit memory"
                            onChange={(e) => setEditMemText(e.target.value)} />
                          <button className="btn small" onClick={() => {
                            void updateMemory(r.id, editMemText).then(touchMemory);
                            setEditMemId(null);
                          }}>Save</button>
                          <button className="btn ghost small" onClick={() => setEditMemId(null)}>Cancel</button>
                        </div>
                      ) : (
                        <>
                          <p className="mem-text">{r.text}</p>
                          <div className="row">
                            <button className="btn ghost small" onClick={() => { setEditMemId(r.id); setEditMemText(r.text); }}>Edit</button>
                            <button className="btn ghost small danger" onClick={() => armOrRun(`forget-${r.id}`, "forget this memory", () => { void deleteMemory(r.id).then(touchMemory); showNotice("Forgotten."); })}>{confirmAction === `forget-${r.id}` ? "Tap again to forget" : "Forget"}</button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                  {visibleRecords(memory.records).length === 0 && (
                    <div className="empty-state mem-empty"><Brain size={22} aria-hidden /><strong>Nothing remembered yet</strong><span>Say “remember that…” while talking, or add one above.</span></div>
                  )}
                </div>
                <details className="section-details"><summary>Sync across devices</summary><h3 className="subhead">GitHub sign-in</h3>
                <p className="sub">
                  {github?.user
                    ? `Signed in as ${github.user.login}. Memory and schedules follow this GitHub account. The sync code below is still the key that can read them.`
                    : github?.configured
                      ? "Sign in with GitHub so memory and schedules follow you across devices. The sync code stays the key that can read them."
                      : "GitHub sign-in needs a one-time setup: create a GitHub OAuth App (callback /api/auth/callback) and add GITHUB_CLIENT_ID + GITHUB_CLIENT_SECRET in Vercel. Until then, the sync code below works on its own."}
                </p>
                <div className="row">
                  {github?.user ? (
                    <button className="btn ghost small" onClick={() => void fetch("/api/auth/logout", { method: "POST" }).then(() => setGithub({ configured: true, user: null }))}>Sign out</button>
                  ) : github?.configured ? (
                    <a className="btn small" href="/api/auth/github">Sign in with GitHub</a>
                  ) : null}
                </div>
                <h3 className="subhead">Cloud memory (your Vercel)</h3>
                <p className="sub">
                  One sync code joins your devices. Generate it here, keep it safe,
                  paste it on your other device. The code never leaves your devices;
                  Vercel stores only encrypted memory.
                </p>
                <div className="row">
                  <input type="password" value={syncCodeInput} placeholder="Paste sync code from another device…"
                    aria-label="Sync code" autoComplete="off"
                    onChange={(e) => setSyncCodeInput(e.target.value)} />
                </div>
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="btn small" disabled={syncBusy} onClick={() => {
                    const code = generateSyncCode();
                    setSyncCodeInput(code);
                    setSyncMsg(`Your sync code: ${code} — save it somewhere safe, then tap Sync now.`);
                  }}>Generate sync code</button>
                  <button className="btn small" disabled={syncBusy} onClick={() => void doCloudSync()}>
                    {syncBusy ? "Syncing…" : hasSyncCode && !syncCodeInput ? "Sync now" : "Join + sync"}
                  </button>
                  {hasSyncCode && (
                    <button className="btn ghost small" disabled={syncBusy} onClick={() => {
                      void (async () => {
                        const secret = await loadSyncSecret();
                        if (secret) await deleteCloudMemory(secret, { github: Boolean(github?.user) }).catch(() => {});
                        await removeSyncSecret();
                        setHasSyncCode(false);
                        const cur = memoryRef.current;
                        if (cur) applyMemory(await saveMemorySettings({ ...cur.settings, cloudEnabled: false, pendingSync: false }));
                        setSyncMsg("Cloud copy deleted and this device unpaired. Local memory stays.");
                      })();
                    }}>Forget cloud copy</button>
                  )}
                </div>
                {memory.settings.lastSyncAt && (
                  <p className="mono" style={{ marginTop: 6 }}>
                    Last cloud sync: {new Date(memory.settings.lastSyncAt).toLocaleString()}
                  </p>
                )}
                </details><details className="section-details"><summary>Backup and MCP memory</summary>
                <div className="row">
                  <button className="btn ghost small" onClick={exportMemoryFile}>Export memory file</button>
                  <label className="btn ghost small" style={{ display: "inline-flex", alignItems: "center" }}>
                    Import memory file
                    <input type="file" accept="application/json,.json" style={{ display: "none" }}
                      aria-label="Import memory file"
                      onChange={(e) => { const f = e.target.files?.[0]; if (f) void importMemoryFile(f); e.target.value = ""; }} />
                  </label>
                </div>
                <div className="row" style={{ marginTop: 8 }}>
                  <select value={memory.settings.syncServerId} aria-label="MCP memory server"
                    onChange={(e) => void saveMemorySettings({ ...memory.settings, syncServerId: e.target.value }).then(touchMemory)}>
                    <option value="">No MCP memory server</option>
                    {servers.filter((x) => hasMemoryTools(x)).map((x) => (
                      <option key={x.id} value={x.id}>{x.name}</option>
                    ))}
                  </select>
                  <button className={`btn small ${memory.settings.syncRead ? "" : "ghost"}`} aria-pressed={memory.settings.syncRead}
                    onClick={() => void saveMemorySettings({ ...memory.settings, syncRead: !memory.settings.syncRead }).then(touchMemory)}>MCP read {memory.settings.syncRead ? "on" : "off"}</button>
                  <button className={`btn small ${memory.settings.syncWrite ? "" : "ghost"}`} aria-pressed={memory.settings.syncWrite}
                    onClick={() => void saveMemorySettings({ ...memory.settings, syncWrite: !memory.settings.syncWrite }).then(touchMemory)}>MCP write {memory.settings.syncWrite ? "on" : "off"}</button>
                </div>
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="btn ghost small" disabled={syncBusy || !memory.settings.syncServerId} onClick={() => void syncMcpMemory("pull")}>Pull from MCP</button>
                  <button className="btn ghost small" disabled={syncBusy || !memory.settings.syncServerId} onClick={() => void syncMcpMemory("push")}>Push to MCP</button>
                </div>
                {syncMsg && <p className="mono" style={{ marginTop: 8 }} role="status">{syncMsg}</p>}
                </details>
                <div className="row" style={{ marginTop: 12 }}>
                  {!confirmForgetAll
                    ? <button className="btn ghost small" onClick={() => setConfirmForgetAll(true)}>Forget everything</button>
                    : (<>
                        <span className="pill">forget all memories everywhere?</span>
                        <button className="btn small" onClick={() => {
                          void forgetEverything().then(touchMemory);
                          setConfirmForgetAll(false);
                          log("Forgot everything. The forget syncs to cloud too.", "memory");
                        }}>Yes, forget all</button>
                        <button className="btn ghost small" onClick={() => setConfirmForgetAll(false)}>Keep my memory</button>
                      </>)}
                </div>
              </>
            )}
          </section>
        </div>

        <div className="stack">

          <section className="card" id="schedules" data-page="schedules" aria-label="Schedules">
            <h2 tabIndex={-1}>Schedules</h2>
            <p className="sub">Reminders and routines.</p>
            {!memory ? <p className="mono">Loading schedules…</p> : (
              <>
                {/* Human order: make one first, see yours, settings last. */}
                <div className="create-schedule">
                  <label className="field-label" htmlFor="new-schedule">New reminder</label>
                  <div className="row">
                    <input ref={schedInputRef} id="new-schedule" type="text" value={schedWords} placeholder="Tomorrow 7pm, remind me…"
                      aria-label="New reminder in plain words"
                      onChange={(e) => setSchedWords(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") submitScheduleWords(); }} />
                    <button className="btn" disabled={!schedWords.trim()} onClick={submitScheduleWords}>Add</button>
                  </div>
                  <div className="example-chips" aria-label="Examples">
                    {scheduleExamples.map((example) => (
                      <button key={example} type="button" className="example-chip"
                        onClick={() => { setSchedWords(example); schedInputRef.current?.focus(); }}>
                        {example}
                      </button>
                    ))}
                  </div>
                </div>

                {pendingSchedRun && (
                  <div className="confirm-bar" role="alert" style={{ marginTop: 16 }}>
                    <span>Run now: <strong>{pendingSchedRun.actionText}</strong>?</span>
                    <span className="row">
                      <button className="btn small" onClick={() => {
                        const run = pendingSchedRun;
                        setPendingSchedRun(null);
                        void runScheduleRef.current(run, true);
                      }}>Yes, go ahead</button>
                      <button className="btn ghost small" onClick={() => setPendingSchedRun(null)}>Not now</button>
                    </span>
                  </div>
                )}

                {memory.schedules.filter((x) => !x.deleted).length === 0 ? (
                  <div className="empty-state sched-empty">
                    <CalendarClock size={22} aria-hidden />
                    <strong>No reminders yet</strong>
                    <span>Add one above, or just tell Starfall by voice.</span>
                  </div>
                ) : (
                  <div className="sched-list">
                    {[...memory.schedules].filter((x) => !x.deleted)
                      .sort((a, b) => (a.nextRunAt ?? Infinity) - (b.nextRunAt ?? Infinity))
                      .map((schedule) => {
                        const when = describeSchedule(schedule).split(" — ")[0];
                        const action = schedule.actionText.charAt(0).toUpperCase() + schedule.actionText.slice(1);
                        return (
                          <div className="sched-row" key={schedule.id}>
                            <div className="sched-when">
                              <strong>{when}</strong>
                              {!schedule.enabled && <span className="pill">Paused</span>}
                              {schedule.cloud && <span className="pill">24/7</span>}
                            </div>
                            <p className="sched-action">{action}</p>
                            {(schedule.recurrence !== "once" || schedule.kind === "event" || schedule.lastRunAt) && (
                            <p className="sched-next">
                              {schedule.kind === "time" && schedule.nextRunAt && schedule.recurrence !== "once"
                                ? `Next ${new Date(schedule.nextRunAt).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                                : schedule.kind === "event"
                                  ? `Checks every ${schedule.pollMinutes} min while Starfall is open`
                                  : "No next run"}
                              {schedule.lastRunAt ? `${schedule.recurrence !== "once" || schedule.kind === "event" ? " · " : ""}last ran ${new Date(schedule.lastRunAt).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}` : ""}
                            </p>
                            )}
                            <div className="row sched-actions">
                              <button className="btn ghost small" onClick={() => void runScheduleRef.current(schedule)}>Run now</button>
                              <button className="btn ghost small" onClick={() => void upsertSchedule({
                                ...schedule, enabled: !schedule.enabled, updatedAt: Date.now(),
                                nextRunAt: !schedule.enabled ? computeNextRun({ ...schedule, enabled: true }) : schedule.nextRunAt,
                              })}>{schedule.enabled ? "Pause" : "Resume"}</button>
                              <button className="btn ghost small" onClick={() => void upsertSchedule({
                                ...schedule, nextRunAt: Date.now() + 30 * 60_000, updatedAt: Date.now(),
                              })}>Snooze 30 min</button>
                              <button className="btn ghost small danger" onClick={() => armOrRun(`del-sched-${schedule.id}`, "delete this schedule", () => { void upsertSchedule({ ...schedule, deleted: true, enabled: false, updatedAt: Date.now() }); showNotice("Schedule deleted."); })}>{confirmAction === `del-sched-${schedule.id}` ? "Tap again to delete" : "Delete"}</button>
                            </div>
                            <div className="row sched-toggles">
                              <button className="quiet-toggle" aria-pressed={schedule.trusted}
                                onClick={() => void upsertSchedule({ ...schedule, trusted: !schedule.trusted, updatedAt: Date.now() })}>
                                Trusted routine {schedule.trusted ? "on" : "off"}
                              </button>
                              <span aria-hidden>·</span>
                              <button className="quiet-toggle" aria-pressed={Boolean(schedule.cloud)}
                                onClick={() => void upsertSchedule({ ...schedule, cloud: !schedule.cloud, updatedAt: Date.now() })}>
                                24/7 cloud {schedule.cloud ? "on" : "off"}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                  </div>
                )}

                {/* Quiet secondary: pause, notifications, cloud, events. */}
                <h3 className="quiet-head">Settings</h3>
                <div className="settings-list">
              <div className="setting-row"><div><h3>Appearance</h3><p>Light or dark. Saved on this device.</p></div>
                <div className="segmented"><button type="button" aria-pressed={themeMode==="light"} onClick={() => setThemeMode("light")}>Light</button><button type="button" aria-pressed={themeMode==="dark"} onClick={() => setThemeMode("dark")}>Dark</button></div></div>
                  <div className="setting-row">
                    <div><h3>Pause everything</h3><p>{memory.settings.schedulesPaused ? "All schedules are paused right now." : "Stop every reminder and routine for a while."}</p></div>
                    <button className={`btn small ${memory.settings.schedulesPaused ? "" : "ghost"}`}
                      aria-pressed={memory.settings.schedulesPaused}
                      onClick={() => void saveMemorySettings({ ...memory.settings, schedulesPaused: !memory.settings.schedulesPaused }).then(touchMemory)}>
                      {memory.settings.schedulesPaused ? "Resume all" : "Pause all"}
                    </button>
                  </div>
                  <div className="setting-row">
                    <div><h3>Notifications</h3><p>Get reminded even when Starfall is in the background.</p></div>
                    <button className="btn ghost small" onClick={() => {
                      if ("Notification" in window) void Notification.requestPermission();
                    }}>Allow</button>
                  </div>
                </div>
                <details className="section-details"><summary>Run while the app is closed (24/7 cloud)</summary>
                  <div className="row" style={{ marginTop: 8 }}>
                    <button className={`btn small ${memory.settings.cloud24 ? "" : "ghost"}`}
                      aria-pressed={memory.settings.cloud24} disabled={cloud24Busy}
                      onClick={() => void uploadAutomation(!memory.settings.cloud24)}>
                      24/7 cloud automation {memory.settings.cloud24 ? "on" : "off"}
                    </button>
                    <button className={`btn small ${memory.settings.cloudKeyVault ? "" : "ghost"}`}
                      aria-pressed={memory.settings.cloudKeyVault}
                      onClick={() => void saveMemorySettings({
                        ...memory.settings, cloudKeyVault: !memory.settings.cloudKeyVault,
                      }).then(touchMemory)}>
                      Cloud key vault for Decision 2 {memory.settings.cloudKeyVault ? "on" : "off"}
                    </button>
                  </div>
                  <p className="mono" style={{ marginTop: 6 }}>
                    Cloud key vault: your free Gemini key, encrypted in your Vercel
                    cloud, lets Decision 2 decide server-side at 3am. Off = safe
                    actions only in cloud. Mark each schedule “24/7 cloud” above.
                  </p>
                  {cloud24Msg && <p className="mono" style={{ marginTop: 6 }} role="status">{cloud24Msg}</p>}
                  <p>With 24/7 on, cloud schedules run every ~5 minutes even when this app or phone is closed, with a push notification. Risky steps push a confirm, never run silently. Quiet hours 9:30 PM to 6:30 AM hold reminders.</p>
                </details>
                <details className="section-details"><summary>When something happens (event schedules)</summary>
                  <p className="sub">
                    Pick a paired read tool — new mail, a notification, a calendar check.
                    Starfall polls gently while open, Decision 2 checks if it truly
                    matches, then acts. Risky actions still ask your voice.
                  </p>
                  <div className="row">
                    <select value={eventServerId} aria-label="Event server"
                      onChange={(e) => { setEventServerId(e.target.value); setEventTool(""); }}>
                      <option value="">Choose paired hand…</option>
                      {servers.filter((x) => x.status === "connected").map((x) => (
                        <option key={x.id} value={x.id}>{x.name}</option>
                      ))}
                    </select>
                    <select value={eventTool} aria-label="Event tool"
                      onChange={(e) => setEventTool(e.target.value)}>
                      <option value="">Choose read tool…</option>
                      {(servers.find((x) => x.id === eventServerId)?.tools ?? [])
                        .filter((t) => classifyTool(t.name, t.annotations).readOnly && t.allowed)
                        .map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
                    </select>
                  </div>
                  <div className="row" style={{ marginTop: 6 }}>
                    <input type="text" value={eventCondition} placeholder="When… new mail from my bank"
                      aria-label="Event condition" onChange={(e) => setEventCondition(e.target.value)} />
                  </div>
                  <div className="row" style={{ marginTop: 6 }}>
                    <input type="text" value={eventAction} placeholder="Then… remind me to check it"
                      aria-label="Event action" onChange={(e) => setEventAction(e.target.value)} />
                    <button className="btn small" disabled={!eventServerId || !eventTool || !eventCondition.trim() || !eventAction.trim()} onClick={() => {
                      if (!eventServerId || !eventTool || !eventCondition.trim() || !eventAction.trim()) {
                        log("Event schedule needs a hand, a read tool, a when, and a then.", "schedule");
                        return;
                      }
                      void upsertSchedule(makeEventSchedule({
                        title: eventAction.trim(), actionText: eventAction.trim(),
                        serverId: eventServerId, tool: eventTool,
                        condition: eventCondition.trim(), pollMinutes: 15,
                      })).then(() => {
                        log(`Event schedule set: when ${eventCondition.trim()} — ${eventAction.trim()}`, "schedule");
                        setEventCondition(""); setEventAction("");
                      });
                    }}>Set event schedule</button>
                  </div>
                  <p>Timezone follows this device. Send, delete and pay schedules ask every run unless marked Trusted routine.</p>
                </details>
              </>
            )}
          </section>
          <section className="card" id="hands" data-page="hands" aria-label="Connectors">
            <h2 tabIndex={-1}>Connectors</h2>
            <p className="sub">Phone, computer and apps Starfall can use.</p>
            <div className="connector-list">
            {servers.map((server) => {
              const open = openServerId === server.id;
              const status = server.paused ? "Paused" : server.status === "connected" ? "Connected" : server.status === "connecting" ? "Connecting…" : server.status === "not-tested" ? "Not paired" : "Unreachable";
              const allowedTools = server.tools.filter((t) => t.allowed).length;
              return (
              <div className={`connector ${open ? "open" : ""}`} key={server.id}>
                <button className="connector-head" aria-expanded={open}
                  onClick={() => setOpenServerId(open ? null : server.id)}>
                  <span className={`status-dot ${server.status === "connected" && !server.paused ? "on" : ""}`} aria-hidden />
                  <span className="connector-title">
                    <strong>{server.name.replace(/ — .*$/, "")}</strong>
                    <small>{server.name.includes(" — ") ? server.name.split(" — ")[1] : "MCP server"}{server.tools.length ? ` · ${allowedTools} of ${server.tools.length} tools allowed` : ""}</small>
                  </span>
                  <span className={`connector-status ${server.status === "connected" && !server.paused ? "ok" : ""}`}>{status}</span>
                </button>
                {open && (
                <div className="connector-body">
                  <p className="connector-note">{server.note}</p>
                  <label className="field-label" htmlFor={`addr-${server.id}`}>Address</label>
                  <input id={`addr-${server.id}`} type="text" value={server.url} placeholder="https://…/mcp"
                    aria-label={`${server.name} MCP address`}
                    onChange={(e) => updateServer(server.id, { url: e.target.value })} />
                  <label className="field-label" htmlFor={`tok-${server.id}`}>Pairing token</label>
                  <input id={`tok-${server.id}`} type="password" value={server.token} placeholder="Encrypted on this device"
                    aria-label={`${server.name} pairing token`} autoComplete="off"
                    onChange={(e) => updateServer(server.id, { token: e.target.value })} />
                  <div className="row connector-actions">
                    <button className="btn" disabled={!server.url.trim()} onClick={() => void testMcp(server)}>Pair & list tools</button>
                    <button className="btn ghost" onClick={() => {
                      void startOAuth(server.id, server.url).catch((err) =>
                        log(err instanceof Error ? err.message : "OAuth unavailable", "mcp"));
                    }}>OAuth sign-in</button>
                  </div>
                  <h3 className="quiet-head">What Starfall may do</h3>
                  <p className="src">Anything beyond reading asks you first, every time.</p>
                  <div className="scope-list" role="group" aria-label={`${server.name} permissions`}>
                    {ALL_SCOPES.map((scope: McpScope) => (
                      <button key={scope} className="switch scope-switch" role="switch"
                        aria-checked={server.scopes.includes(scope)}
                        aria-label={`${scopeLabel[scope]} ${server.scopes.includes(scope) ? "on" : "off"}`}
                        onClick={() => updateServer(server.id, {
                          scopes: server.scopes.includes(scope)
                            ? server.scopes.filter((x) => x !== scope)
                            : [...server.scopes, scope],
                        })}>
                        <span className="scope-name">{scopeLabel[scope]}</span>
                        <span className="switch-track"><span className="switch-dot" /></span>
                      </button>
                    ))}
                  </div>
                  {server.tools.length > 0 && (
                    <>
                      <h3 className="quiet-head">Tools</h3>
                      <div className="tool-list">
                        {server.tools.map((tool) => {
                          const c = classifyTool(tool.name, tool.annotations);
                          return (
                          <label key={tool.name} className="tool-row">
                            <input type="checkbox" checked={tool.allowed}
                              onChange={(e) => updateServer(server.id, {
                                tools: server.tools.map((t) => t.name === tool.name ? { ...t, allowed: e.target.checked } : t),
                              })} />
                            <span className="tool-name">{tool.name.replaceAll("_", " ")}</span>
                            <span className="src">{scopeLabel[c.scope]}{c.requiresConfirm ? " · asks first" : ""}</span>
                          </label>
                          );
                        })}
                      </div>
                    </>
                  )}
                  <details className="advanced"><summary>Advanced</summary>
                    <label className="field-label">Custom headers</label>
                    <input type="text" value={server.headers} placeholder="Name: value"
                      aria-label={`${server.name} custom headers`} autoComplete="off"
                      onChange={(e) => updateServer(server.id, { headers: e.target.value })} />
                    <label className="field-label">Proxy</label>
                    <input type="text" value={server.proxyUrl} placeholder="Only if CORS blocks direct calls"
                      aria-label={`${server.name} proxy`} autoComplete="off"
                      onChange={(e) => updateServer(server.id, { proxyUrl: e.target.value })} />
                  </details>
                  <div className="row connector-danger">
                    <button className="quiet-toggle" onClick={() => updateServer(server.id, { paused: !server.paused })}>
                      {server.paused ? "Unpause" : "Pause"}
                    </button>
                    <button className="quiet-toggle danger-text" onClick={() => armOrRun(`revoke-${server.id}`, `unpair ${server.name}`, () => {
                      void disconnectMcp(server.id);
                      setServers((list) => list.filter((x) => x.id !== server.id));
                      log(`${server.name} unpaired (revoked).`, "mcp");
                      showNotice(`${server.name} unpaired.`);
                    })}>{confirmAction === `revoke-${server.id}` ? "Tap again to unpair" : "Unpair"}</button>
                  </div>
                </div>
                )}
              </div>
              );
            })}
            </div>
            <button className="btn ghost add-connector" onClick={() => {
              const next = newMcpServer();
              setServers((list) => [...list, next]);
              setOpenServerId(next.id);
              showNotice("New connector added. Paste its address, then Pair.");
            }}>
              + Add any MCP server
            </button>
            <details className="section-details"><summary>How connectors work</summary>
              <p>Paste any HTTPS MCP address. Tokens stay encrypted on this device. Starfall only uses tools you allow, and anything beyond reading asks you first. DroidPod pairing is untested-live until you pair it.</p>
            </details>
          </section>

          <section className="card" id="settings" data-page="settings" aria-label="Settings">
            <h2 tabIndex={-1}>Settings</h2>
            <p className="sub">Voice, thinking, app and account. Keys, memory, schedules and connectors keep their own pages.</p>
            <div className="settings-list">
              <div className="setting-row"><div><h3>Appearance</h3><p>Light or dark. Saved on this device.</p></div>
                <div className="segmented"><button type="button" aria-pressed={themeMode==="light"} onClick={() => setThemeMode("light")}>Light</button><button type="button" aria-pressed={themeMode==="dark"} onClick={() => setThemeMode("dark")}>Dark</button></div></div>
              <div className="setting-row"><div><h3>Voice</h3><p>The Gemini Live voice Starfall speaks with.</p></div>
                <select value={voice} disabled={listening} aria-label="Live voice" onChange={(e) => { setVoice(e.target.value); showNotice(`Voice: ${e.target.value}`); }}>{LIVE_VOICES.map((v) => <option key={v} value={v}>{v}</option>)}</select></div>
              <div className="setting-row"><div><h3>Thinking</h3><p>Fast answers sooner. Deep thinks longer before acting.</p></div>
                <select value={thinking} disabled={listening} aria-label="Thinking level" onChange={(e) => { setThinking(e.target.value as ThinkingLevel); showNotice(e.target.value === "MINIMAL" ? "Thinking: Fast" : "Thinking: Deep"); }}><option value="MINIMAL">Fast</option><option value="LOW">Deep</option></select></div>
              <div className="setting-row"><div><h3>Gemini key</h3><p>{keyReady ? `Saved as ${keyMask}.` : "No key saved. Demo mode is active."}</p></div>
                <button className="btn ghost small" onClick={() => go("key")}>Manage keys</button></div>
              <div className="setting-row"><div><h3>Connectors</h3><p>{connectedCount ? `${connectedCount} connected · ${toolCount} tools available.` : "No phone, computer or MCP connector paired yet."}</p></div>
                <button className="btn ghost small" onClick={() => go("hands")}>Manage connectors</button></div>
              <div className="setting-row"><div><h3>Memory</h3><p>{memory?.settings.enabled ? "On" : "Off"}{memory?.settings.cloudEnabled ? " · encrypted cloud sync" : " · this device"} · {memRecords.length} remembered.</p></div>
                <button className="btn ghost small" onClick={() => go("memory")}>Manage memory</button></div>
              <div className="setting-row"><div><h3>Schedules</h3><p>{activeSchedules.length ? `${activeSchedules.length} active.` : "No schedules yet."}</p></div>
                <button className="btn ghost small" onClick={() => go("schedules")}>Manage schedules</button></div>
              <div className="setting-row"><div><h3>Activity</h3><p>What Starfall did for you, newest first.</p></div>
                <button className="btn ghost small" onClick={() => go("activity")}>View activity</button></div>
              <div className="setting-row"><div><h3>Account</h3><p>{github?.user ? `Signed in as ${github.user.login}.` : "Log in or create an account so memory and schedules follow you."}</p></div>
                <button className="btn ghost small" onClick={() => { if (github?.user) { go("account"); } else { openAuth("login"); go("login"); } }}>{github?.user ? "Manage account" : "Log in"}</button></div>
              <div className="setting-row"><div><h3>Install app</h3><p>{installed ? "Starfall is installed on this device." : "Install Starfall for a full-screen voice app."}</p></div>
                {installed ? <span className="pill"><strong>Installed</strong></span> : installEvent ? <button className="btn small" onClick={() => { void installEvent.prompt(); void installEvent.userChoice.then(() => setInstallEvent(null)); }}>Install</button> : <span className="pill">Browser menu</span>}</div>
            </div>
          </section>


          <section className="card auth-page" id="account" data-page="account" aria-label="Account">
            {github?.user && (<>
              <h2 tabIndex={-1}>Account</h2>
              <p className="sub">Signed in with GitHub. Memory and schedules follow this account.</p>
              <div className="auth-user">
                {github.user.avatar && <img className="auth-avatar" src={github.user.avatar} alt="" />}
                <span><strong>{github.user.name || github.user.login}</strong><small>@{github.user.login}</small></span>
              </div>
              <div className="row auth-actions">
                <button className="btn" onClick={() => go("talk")}>Back to Talk</button>
                <button className="btn ghost" onClick={() => void signOut()}>Log out</button>
              </div>
            </>)}
          </section>

          {/* v37: separate login and sign-up pages. Split screen on
              desktop (form + presence panel, Mobbin split pattern),
              single column on mobile. Each page has one job and one
              primary action; the switch is a plain link to the
              other page, never a toggle inside the same form. */}
          {(["login", "signup"] as const).map((mode) => (
          <section key={mode} className="auth-split" id={mode} data-page={mode}
            aria-label={mode === "login" ? "Log in" : "Create account"}>
            <div className="auth-form-side">
              <button className="auth-back" onClick={() => go("talk")}>✦ Starfall</button>
              <h2 tabIndex={-1}>{mode === "login" ? "Welcome back" : "Create your account"}</h2>
              <p className="sub">{mode === "login"
                ? "Log in so your memory and reminders follow you across devices."
                : "One account, and Starfall remembers you on every device."}</p>
              <a className="btn auth-github" href="/api/auth/github"><GithubMark /> Continue with GitHub</a>
              <p className="auth-divider"><span>or with email</span></p>
              <form className="auth-form" onSubmit={(e) => { e.preventDefault(); setAuthMode(mode); submitAuth(); }} noValidate>
                {mode === "signup" && (<>
                  <label className="field-label" htmlFor="signup-name">Name</label>
                  <input id="signup-name" type="text" value={authName} placeholder="Your name"
                    onChange={(e) => setAuthName(e.target.value)} autoComplete="name" />
                </>)}
                <label className="field-label" htmlFor={`${mode}-email`}>Email</label>
                <input id={`${mode}-email`} type="email" value={authEmail} placeholder="you@example.com"
                  onChange={(e) => setAuthEmail(e.target.value)} autoComplete="email" inputMode="email" />
                <label className="field-label" htmlFor={`${mode}-password`}>Password</label>
                <div className="auth-password">
                  <input id={`${mode}-password`} type={authShow ? "text" : "password"} value={authPassword}
                    placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    autoComplete={mode === "signup" ? "new-password" : "current-password"} />
                  <button type="button" className="auth-eye" onClick={() => setAuthShow((v) => !v)}
                    aria-label={authShow ? "Hide password" : "Show password"} aria-pressed={authShow}>
                    {authShow ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
                {mode === "signup" && <p className="auth-hint">At least 8 characters.</p>}
                {authMsg && view === mode && <p className="auth-msg" role="status">{authMsg}</p>}
                <button type="submit" className="btn auth-submit">{mode === "login" ? "Log in" : "Create account"}</button>
              </form>
              <p className="auth-switch">
                {mode === "login"
                  ? <>New to Starfall? <button onClick={() => { openAuth("signup"); go("signup"); }}>Create an account</button></>
                  : <>Already have an account? <button onClick={() => { openAuth("login"); go("login"); }}>Log in</button></>}
              </p>
              <button className="auth-skip" onClick={() => go("talk")}>Continue without an account</button>
              <p className="auth-fine">No account needed to talk. Your key, memory and reminders stay on this device until you choose to sync.</p>
            </div>
            <div className="auth-presence-side" aria-hidden>
              <Presence state="idle" />
              <div className="auth-benefits">
                <p>{mode === "login" ? "Your memory and reminders, on every device." : "Talk first. It remembers, reminds, and asks before anything risky."}</p>
                <ul><li>Memory follows you</li><li>Reminders on every device</li><li>Asks before anything risky</li></ul>
              </div>
            </div>
          </section>
          ))}

          <section className="card" id="activity" data-page="activity" aria-label="Activity">
            <h2 tabIndex={-1}>Activity</h2>
            <p className="sub">What Starfall did.</p>
            {feed.length === 0 ? (
              <p className="empty-state">Nothing yet. When Starfall does something for you, it will show here.</p>
            ) : (
              <ul className="feed">
                {feed.map((f) => (
                  <motion.li key={f.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={spring}>
                    <time>{f.at}</time>
                    <span className="feed-dot" aria-hidden />
                    <span className="feed-body"><strong>{f.label}</strong><span>{f.text}</span></span>
                  </motion.li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </motion.div>
      <nav className="mobile-nav" aria-label="Sections">
        {([["talk", Mic, "Talk"], ["memory", Brain, "Memory"], ["schedules", CalendarClock, "Schedules"], ["hands", Hand, "Connectors"], ["settings", Settings, "Settings"]] as const).map(([id, Icon, label]) => (
          <motion.button key={id} {...tap} className={(view === id || (id === "settings" && ["key","activity","account","login","signup"].includes(view))) ? "active" : ""} aria-current={view === id ? "page" : undefined} onClick={() => go(id)}>
            {(view === id || (id === "settings" && ["key","activity","account","login","signup"].includes(view))) && <motion.span className="mobile-pill" layoutId="mobile-nav-pill" transition={spring} aria-hidden />}
            <span className="nav-label-col"><Icon size={20} /><span>{label}</span></span>
          </motion.button>
        ))}
      </nav>
      <AnimatePresence>{notice && (
        <motion.div className="toast" role="status" aria-live="polite"
          initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={spring}>
          {notice}
        </motion.div>
      )}</AnimatePresence>
      </div>
    </div>
    </MotionConfig></LazyMotion>
  );
}
