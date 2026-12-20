import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, ArrowUpRight, AudioLines, Brain, CalendarClock, Compass, Hand, ChevronRight, History, KeyRound, Mic, Plus, Settings, ShieldCheck, Smartphone, Square, Zap } from "lucide-react";
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation, m } from "framer-motion";
const motion = m;

// Shifat inspo, translated: motion is UI-only, one shared spring language,
// low-end phone first. Springs explain state (where am I, is it listening,
// did my message land) — never decoration for its own sake.
const spring = { type: "spring", stiffness: 420, damping: 34, mass: 0.9 } as const;
const fadeUp = { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -6 } };
const tap = { whileTap: { scale: 0.96 }, transition: spring };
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

interface FeedItem { id: number; text: string; source: string; at: string }
interface PendingCall {
  server: McpServerConfig; tool: string; args: Record<string, unknown>; why: string;
}
const now = () => new Date().toLocaleTimeString([], { hour12: false });
const argsKey = (args: Record<string, unknown>) =>
  JSON.stringify(Object.fromEntries(Object.entries(args).filter(([k]) => k !== "_starfall_confirmed").sort()));

export default function App() {
  const [view, setView] = useState("talk");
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
  const [usageTokens, setUsageTokens] = useState(0);
  const [feed, setFeed] = useState<FeedItem[]>([
    { id: 0, text: "Hi, I am Starfall. Add your free key, pair your DroidPod, then just talk to me.", source: "starfall", at: now() },
  ]);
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

  const githubRef = useRef<typeof github>(null);
  useEffect(() => { githubRef.current = github; }, [github]);
  useEffect(() => {
    void fetch("/api/auth/me").then((r) => r.json()).then(setGithub).catch(() => setGithub(null));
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
    setFeed((f) => [{ id: feedIdRef.current++, text, source, at: now() }, ...f].slice(0, 50));
  }, []);

  /** Demo-mode voice only (no key). With a key, Gemini Live speaks. */
  const speakDemo = useCallback((text: string) => {
    setStatus(text);
    setAgentText(text);
    try {
      window.speechSynthesis?.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.02;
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
        agentTextRef.current += text;
        setAgentText(agentTextRef.current);
      },
      onTurnComplete: () => {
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
      onInterrupted: () => log("You interrupted — Starfall stopped talking (barge-in).", "live"),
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
    setStatus("Paused.");
  };

  const listening = liveState === "live" || demoListening;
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

  return (
    <LazyMotion features={domAnimation} strict><MotionConfig reducedMotion="user" transition={spring}>
    <div className="app" data-view={view}>
      <aside className="sidebar">
        <div className="side-brand"><motion.span className="brand-mark" aria-hidden animate={listening ? { scale: [1, 1.18, 1] } : { scale: 1 }} transition={listening ? { duration: 1.6, repeat: Infinity, ease: "easeInOut" } : spring}>✦</motion.span><span className="brand-word">Starfall</span><span className="brand-sub">voice agent with hands</span></div>
        {([["", [["talk", Mic, "Talk"], ["activity", History, "Activity"]]],
           ["What it can use", [["hands", Hand, "Connectors"], ["memory", Brain, "Memory"], ["schedules", CalendarClock, "Schedules"]]],
           ["Setup", [["key", KeyRound, "Keys"], ["settings", Settings, "Settings"]]]] as const).map(([group, items]) => (
          <div key={group || "main"}>
            {group && <p className="side-label">{group}</p>}
            <nav className="side-nav" aria-label={group || "Main"}>
              {items.map(([id, Icon, label]) => (
                <motion.button key={id} {...tap} className={view === id ? "active" : ""} onClick={() => go(id)} aria-current={view === id ? "page" : undefined}>
                  {view === id && <motion.span className="nav-pill" layoutId="side-nav-pill" transition={spring} aria-hidden />}
                  <span className="nav-label"><Icon size={16} /> {label}</span>
                </motion.button>
              ))}
            </nav>
          </div>
        ))}
        <div className="side-foot">
          <span className={`foot-dot ${keyReady ? "on" : ""}`} aria-hidden />
          <span className="foot-text">
          <p><strong>{keyReady ? "Gemini Live" : "Demo mode"}</strong></p>
          <p>{connectedCount ? `${connectedCount} hand${connectedCount === 1 ? "" : "s"} connected` : "No hands paired"}</p>
          </span>
          {!installed && installEvent && (
            <button className="btn ghost small" onClick={() => { void installEvent.prompt(); void installEvent.userChoice.then(() => setInstallEvent(null)); }}>
              Install
            </button>
          )}
        </div>
      </aside>
      <div className="main">
      <header className="topbar">
        <span className="topbar-brand"><span className="brand-mark" aria-hidden>✦</span> Starfall</span>
        {(listening || busy) && <span className="topbar-status"><motion.span className="dot on" aria-hidden animate={{ scale: [1, 1.7, 1], opacity: [1, .55, 1] }} transition={{ duration: 1.4, repeat: Infinity }} />{listening ? "Listening" : "Working"}</span>}
      </header>

      {updateReady && (
        <div className="banner" role="status">A new version is available.
          <button className="btn small" onClick={() => window.location.reload()}>Refresh</button>
        </div>
      )}
      {!installed && !installEvent && isIos() && (
        <div className="banner">On iPhone: tap Share, then “Add to Home Screen” to install Starfall Agent.</div>
      )}

      <motion.section className="hero voice-home" id="talk" data-page="talk" aria-label="Talk to Starfall Agent" {...fadeUp} transition={{ ...spring, delay: .02 }}>
        <div className="stage">
          <div className="stage-top">
            <span className="stage-eyebrow"><span className="stage-star" aria-hidden>✦</span> Starfall{liveState === "live" ? " · Live" : ""}</span>
          </div>

          {!userText && !agentText && !listening && !busy && (
            <div className="stage-headline">
              <h1>Talk. Starfall does it.</h1>
              <p>On your phone or computer. It remembers, reminds you, and asks before anything risky.</p>
            </div>
          )}
          <div className="presence" aria-hidden>
            <motion.span className="presence-ring r1" animate={listening ? { scale: [1, 1.12, 1], opacity: [.5, .15, .5] } : { scale: 1, opacity: .35 }} transition={listening ? { duration: 2.2, repeat: Infinity, ease: "easeInOut" } : spring} />
            <motion.span className="presence-ring r2" animate={listening ? { scale: [1, 1.2, 1], opacity: [.3, .06, .3] } : { scale: 1, opacity: .2 }} transition={listening ? { duration: 2.2, repeat: Infinity, ease: "easeInOut", delay: .35 } : spring} />
            <div className={`presence-core ${listening ? "live" : ""}`}>
              <div className="voice-wave">
                {[14, 26, 40, 58, 40, 26, 14].map((h, i) => (
                  <motion.span key={i} style={{ height: h }}
                    animate={listening ? { scaleY: [1, 1.6, .55, 1.35, 1] } : busy ? { scaleY: [1, 1.3, .8, 1] } : { scaleY: [1, 1.18, 1] }}
                    transition={{ duration: listening ? .85 : busy ? 1.2 : 3, repeat: Infinity, delay: i * .09, ease: "easeInOut" }} />
                ))}
              </div>
            </div>
          </div>

          <AnimatePresence mode="wait" initial={false}>
            {(listening || busy) && (
              <motion.p key={listening ? "listening" : "working"} className="stage-state"
                initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: .2 }}>
                {listening ? "Listening…" : "Working on it…"}
              </motion.p>
            )}
          </AnimatePresence>

          {!keyReady && !listening ? (
            <>
              <button className="orb-hint" onClick={() => go("key")}><KeyRound size={16} /> Add your free Gemini key</button>
              <button className="demo-voice" onClick={startTalking}><Mic size={14} /> Try demo voice instead</button>
            </>
          ) : (
            <button className="orb-hint" aria-pressed={listening} onClick={listening || liveState === "connecting" ? stopTalking : startTalking}>{listening ? <><Square size={15} /> Stop listening</> : liveState === "connecting" ? "Connecting…" : <><Mic size={16} /> Tap to talk</>}</button>
          )}

          <p className="stage-hint">{listening ? "Speak naturally. Interrupt anytime, just talk over me." : "Bangla or English. I ask before anything risky."}</p>

          <div className="captions" aria-live="polite">
            {userText || agentText ? (<>
              {userText && <motion.p key="u" className="caption you" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}><span>You</span>{userText}</motion.p>}
              {agentText && <motion.p key="a" className="caption agent" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}><span>Starfall</span>{agentText}</motion.p>}
            </>) : (
              <div className="say-examples">
                <p>Try saying</p>
                {["Open WhatsApp on my phone", "Remind me tomorrow 7pm", "Remember that I like short answers"].map((cmd) => (
                  <button key={cmd} onClick={() => { setTyped(cmd); typedRef.current?.focus(); }}>“{cmd}”</button>
                ))}
              </div>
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
              <input ref={typedRef} type="text" value={typed} placeholder="Or type it instead…"
                onChange={(e) => setTyped(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") sendTyped(); }}
                aria-label="Or type it instead" />
              <motion.button {...tap} className="icon-btn dark" disabled={!typed.trim()} onClick={sendTyped} aria-label="Send command"><ArrowUp size={17} /></motion.button>
            </div>
            <p className="stage-meta">
              {busy ? "Working. Interrupt anytime, just speak." :
                keyReady ? `Gemini Live${liveState === "live" ? ` · auth ${liveAuth}` : ""}${usageTokens > 0 ? ` · ${usageTokens} tokens` : ""}` :
                "Demo mode — browser voice, safe actions only."}
            </p>
          </div>
        </div>


        <aside className="now-panel" aria-label="Starfall right now">
          {(!keyReady || !connectedCount) && (
            <section className="now-block">
              <h3>Next step</h3>
              <button className="now-row" onClick={() => go("key")} disabled={keyReady}>
                <span className={`now-check ${keyReady ? "done" : ""}`}>{keyReady ? "✓" : "1"}</span>
                <span>{keyReady ? "Free Gemini key added" : "Add your free Gemini key"}</span>
                {!keyReady && <ChevronRight size={15} />}
              </button>
              <button className="now-row" onClick={() => go("hands")} disabled={connectedCount > 0}>
                <span className={`now-check ${connectedCount ? "done" : ""}`}>{connectedCount ? "✓" : "2"}</span>
                <span>{connectedCount ? "Hands paired" : "Pair your phone or computer"}</span>
                {!connectedCount && <ChevronRight size={15} />}
              </button>
            </section>
          )}
          <section className="now-block">
            <h3>Your devices</h3>
            {connectedCount ? servers.filter((x) => x.status === "connected" && !x.paused).map((x) => (
              <button key={x.id} className="now-row" onClick={() => go("hands")}>
                <span className="rail-dot on" /><span>{x.name}</span>
                <span className="now-meta">{x.tools.length} tools</span>
              </button>
            )) : <button className="now-row muted" onClick={() => go("hands")}><span>No phone or computer paired yet. Starfall can still talk, remember and remind.</span><ChevronRight size={15} /></button>}
          </section>
          <section className="now-block">
            <h3>Coming up</h3>
            {nextSchedule ? (
              <button className="now-row" onClick={() => go("schedules")}><span>{describeSchedule(nextSchedule)}</span><ChevronRight size={15} /></button>
            ) : <button className="now-row muted" onClick={() => go("schedules")}><span>No schedules. Say “remind me tomorrow 7pm”.</span><ChevronRight size={15} /></button>}
            <button className="now-row" onClick={() => go("memory")}>
              <span>Memory</span><span className="now-meta">{memRecords.length} remembered</span><ChevronRight size={15} />
            </button>
          </section>
          <section className="now-block">
            <h3>Latest</h3>
            {feed.filter((f) => !f.text.startsWith("Memory ready")).slice(0, 3).map((f) => <p key={f.id} className="now-feed">{f.text}</p>)}
            <button className="now-row muted" onClick={() => go("activity")}><span>All activity</span><ChevronRight size={15} /></button>
          </section>
        </aside>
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
            <p className="sub">What Starfall remembers about you. Stored on this device; cloud sync is optional and encrypted.</p>
            {!memory ? <p className="mono">Loading memory…</p> : (
              <>
                <div className="row" role="group" aria-label="Memory switches">
                  <button className={`btn small ${memory.settings.enabled ? "" : "ghost"}`}
                    aria-pressed={memory.settings.enabled}
                    onClick={() => void saveMemorySettings({ ...memory.settings, enabled: !memory.settings.enabled }).then(touchMemory)}>
                    Memory {memory.settings.enabled ? "on" : "off"}
                  </button>
                  <button className={`btn small ${memory.settings.autoSave ? "" : "ghost"}`}
                    aria-pressed={memory.settings.autoSave}
                    onClick={() => void saveMemorySettings({ ...memory.settings, autoSave: !memory.settings.autoSave }).then(touchMemory)}>
                    Auto-remember {memory.settings.autoSave ? "on" : "off"}
                  </button>
                  <span className="pill"><strong>{visibleRecords(memory.records).length}</strong> {visibleRecords(memory.records).length === 1 ? "memory" : "memories"}</span>
                  {memory.settings.pendingSync && <span className="pill">cloud sync pending</span>}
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
                <label className="field-label" htmlFor="new-memory">Add a memory</label>
                <div className="row">
                  <select value={newMemKind} aria-label="Memory kind"
                    onChange={(e) => setNewMemKind(e.target.value as MemoryKind)}>
                    {MEMORY_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                  </select>
                  <input id="new-memory" type="text" value={newMemText} placeholder="e.g. I like short answers"
                    aria-label="New memory"
                    onChange={(e) => setNewMemText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && newMemText.trim()) {
                        void saveFact(newMemKind, newMemText).then(() => setNewMemText(""));
                      }
                    }} />
                  <button className="btn small" disabled={!newMemText.trim()} onClick={() => {
                    if (newMemText.trim()) void saveFact(newMemKind, newMemText).then(() => { setNewMemText(""); showNotice("Remembered."); });
                  }}>Remember</button>
                </div>
                <div className="tool-list" style={{ maxHeight: 260 }}>
                  {visibleRecords(memory.records).map((r) => (
                    <div className="mcp-server" key={r.id} style={{ marginBottom: 6, padding: 10 }}>
                      <div className="row" style={{ justifyContent: "space-between" }}>
                        <span className="pill">{MEMORY_KINDS.find((k) => k.id === r.kind)?.label ?? r.kind}</span>
                        <span className="mono">{r.source}</span>
                      </div>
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
                          <p style={{ margin: "6px 0" }}>{r.text}</p>
                          <div className="row">
                            <button className="btn ghost small" onClick={() => { setEditMemId(r.id); setEditMemText(r.text); }}>Edit</button>
                            <button className="btn ghost small danger" onClick={() => armOrRun(`forget-${r.id}`, "forget this memory", () => { void deleteMemory(r.id).then(touchMemory); showNotice("Forgotten."); })}>{confirmAction === `forget-${r.id}` ? "Tap again to forget" : "Forget"}</button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                  {visibleRecords(memory.records).length === 0 && (
                    <p className="mono">Nothing remembered yet. Say “remember that…” or add one above.</p>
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
                </details><details className="section-details"><summary>Export, import and MCP memory</summary>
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
            <p className="sub">Reminders and routines, in plain words. Risky actions always ask first.</p>
            <details className="section-details"><summary>Run while the app is closed (24/7 cloud)</summary>
            {memory && (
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
            )}
            {memory && (
              <p className="mono" style={{ marginTop: 6 }}>
                Cloud key vault: your free Gemini key, encrypted in your Vercel
                cloud, lets Decision 2 decide server-side at 3am. Off = safe
                actions only in cloud. Mark each schedule “24/7 cloud” below.
              </p>
            )}
            {cloud24Msg && <p className="mono" style={{ marginTop: 6 }} role="status">{cloud24Msg}</p>}
            <p>With 24/7 on, cloud schedules run every ~5 minutes even when this app or phone is closed, with a push notification. Risky steps push a confirm, never run silently. Quiet hours 9:30 PM to 6:30 AM hold reminders.</p>
            </details>
            {!memory ? <p className="mono">Loading schedules…</p> : (
              <>
                <div className="row" style={{ marginTop: 8 }}>
                  <button className={`btn small ${memory.settings.schedulesPaused ? "" : "ghost"}`}
                    aria-pressed={memory.settings.schedulesPaused}
                    onClick={() => void saveMemorySettings({ ...memory.settings, schedulesPaused: !memory.settings.schedulesPaused }).then(touchMemory)}>
                    {memory.settings.schedulesPaused ? "All schedules paused — tap to resume" : "Pause all schedules"}
                  </button>
                  <button className="btn ghost small" onClick={() => {
                    if ("Notification" in window) void Notification.requestPermission();
                  }}>Allow notifications</button>
                </div>
                <label className="field-label" htmlFor="new-schedule">New schedule</label>
                <div className="row">
                  <input id="new-schedule" type="text" value={schedWords} placeholder="Every weekday 9am open WhatsApp…"
                    aria-label="New schedule in plain words"
                    onChange={(e) => setSchedWords(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && schedWords.trim()) {
                        void createScheduleFromWords(schedWords).then((msg) => { log(msg, "schedule"); setSchedWords(""); });
                      }
                    }} />
                  <button className="btn small" disabled={!schedWords.trim()} onClick={() => {
                    if (schedWords.trim()) void createScheduleFromWords(schedWords).then((msg) => { log(msg, "schedule"); setSchedWords(""); showNotice(msg); });
                  }}>Set schedule</button>
                </div>
                {pendingSchedRun && (
                  <div className="row" style={{ marginTop: 10 }}>
                    <span className="pill">run now: <strong>{pendingSchedRun.actionText}</strong>?</span>
                    <button className="btn small" onClick={() => {
                      const run = pendingSchedRun;
                      setPendingSchedRun(null);
                      void runScheduleRef.current(run, true);
                    }}>Yes, go ahead</button>
                    <button className="btn ghost small" onClick={() => setPendingSchedRun(null)}>Not now</button>
                  </div>
                )}
                <div className="tool-list" style={{ maxHeight: 300, marginTop: 10 }}>
                  {memory.schedules.filter((x) => !x.deleted).map((schedule) => (
                    <div className="mcp-server" key={schedule.id} style={{ marginBottom: 6, padding: 10 }}>
                      <div className="row" style={{ justifyContent: "space-between" }}>
                        <strong>{schedule.title}</strong>
                        <span className="pill">{schedule.kind === "event" ? "event" : schedule.recurrence}{schedule.enabled ? "" : " · paused"}</span>
                      </div>
                      <p style={{ margin: "6px 0" }}>{describeSchedule(schedule)}</p>
                      <p className="mono">
                        {schedule.kind === "time" && schedule.nextRunAt
                          ? `Next: ${new Date(schedule.nextRunAt).toLocaleString()} (${schedule.timezone})`
                          : schedule.kind === "event"
                            ? `Checks every ${schedule.pollMinutes} min while Starfall is open`
                            : "No next run"}
                        {schedule.lastRunAt ? ` · last ran ${new Date(schedule.lastRunAt).toLocaleString()}` : ""}
                      </p>
                      <div className="row" style={{ marginTop: 6 }}>
                        <button className="btn ghost small" onClick={() => void upsertSchedule({
                          ...schedule, enabled: !schedule.enabled, updatedAt: Date.now(),
                          nextRunAt: !schedule.enabled ? computeNextRun({ ...schedule, enabled: true }) : schedule.nextRunAt,
                        })}>{schedule.enabled ? "Pause" : "Resume"}</button>
                        <button className="btn ghost small" onClick={() => void upsertSchedule({
                          ...schedule, nextRunAt: Date.now() + 30 * 60_000, updatedAt: Date.now(),
                        })}>Snooze 30 min</button>
                        <button className={`btn small ${schedule.trusted ? "" : "ghost"}`} aria-pressed={schedule.trusted}
                          onClick={() => void upsertSchedule({ ...schedule, trusted: !schedule.trusted, updatedAt: Date.now() })}>
                          Trusted routine {schedule.trusted ? "on" : "off"}
                        </button>
                        <button className={`btn small ${schedule.cloud ? "" : "ghost"}`} aria-pressed={Boolean(schedule.cloud)}
                          onClick={() => void upsertSchedule({ ...schedule, cloud: !schedule.cloud, updatedAt: Date.now() })}>
                          24/7 cloud {schedule.cloud ? "on" : "off"}
                        </button>
                        <button className="btn ghost small" onClick={() => void runScheduleRef.current(schedule)}>Run now</button>
                        <button className="btn ghost small danger" onClick={() => armOrRun(`del-sched-${schedule.id}`, "delete this schedule", () => { void upsertSchedule({ ...schedule, deleted: true, enabled: false, updatedAt: Date.now() }); showNotice("Schedule deleted."); })}>{confirmAction === `del-sched-${schedule.id}` ? "Tap again to delete" : "Delete"}</button>
                      </div>
                    </div>
                  ))}
                  {memory.schedules.filter((x) => !x.deleted).length === 0 && (
                    <p className="mono">No schedules yet. Try “tomorrow 7pm remind me to call home”.</p>
                  )}
                </div>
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
          <section className="card" id="hands" data-page="hands" aria-label="Hands MCP servers">
            <h2 tabIndex={-1}>Connectors</h2>
            <p className="sub">Pair your phone, computer or any MCP server. Starfall only uses the tools and permissions you allow here.</p>
            {servers.map((server) => (
              <div className="mcp-server" key={server.id}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <strong>{server.name}</strong>
                  <span className="pill">{server.paused ? "Paused" : server.status === "connected" ? "Connected" : server.status === "connecting" ? "Connecting…" : server.status === "not-tested" ? "Not paired" : "Unreachable"}{server.route && server.status === "connected" ? ` · ${server.route}` : ""}</span>
                </div>
                <p className="mono">{server.note}</p>
                <label className="field-label">MCP address</label>
                <div className="row">
                  <input type="text" value={server.url} placeholder="https://…/mcp"
                    aria-label={`${server.name} MCP address`}
                    onChange={(e) => updateServer(server.id, { url: e.target.value })} />
                </div>
                <label className="field-label">Pairing token</label>
                <div className="row">
                  <input type="password" value={server.token} placeholder="Pairing token (encrypted on device)"
                    aria-label={`${server.name} pairing token`} autoComplete="off"
                    onChange={(e) => updateServer(server.id, { token: e.target.value })} />
                </div>
                <details className="advanced"><summary>Advanced</summary>
                <label className="field-label">Custom headers</label>
                <div className="row">
                  <input type="text" value={server.headers} placeholder="Custom headers (optional, Name: value)"
                    aria-label={`${server.name} custom headers`} autoComplete="off"
                    onChange={(e) => updateServer(server.id, { headers: e.target.value })} />
                </div>
                <label className="field-label">Proxy</label>
                <div className="row">
                  <input type="text" value={server.proxyUrl} placeholder="Your proxy (optional, only if CORS blocks)"
                    aria-label={`${server.name} proxy`} autoComplete="off"
                    onChange={(e) => updateServer(server.id, { proxyUrl: e.target.value })} />
                </div>
                </details>
                <label className="field-label">What Starfall may do</label><div className="row" role="group" aria-label={`${server.name} permissions`}>
                  {ALL_SCOPES.map((scope: McpScope) => (
                    <button key={scope} className={`btn small ${server.scopes.includes(scope) ? "" : "ghost"}`}
                      aria-pressed={server.scopes.includes(scope)}
                      onClick={() => updateServer(server.id, {
                        scopes: server.scopes.includes(scope)
                          ? server.scopes.filter((x) => x !== scope)
                          : [...server.scopes, scope],
                      })}>
                      {scope}
                    </button>
                  ))}
                </div>
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="btn small" disabled={!server.url.trim()} onClick={() => void testMcp(server)}>Pair & list tools</button>
                  <button className="btn ghost small" onClick={() => {
                    void startOAuth(server.id, server.url).catch((err) =>
                      log(err instanceof Error ? err.message : "OAuth unavailable", "mcp"));
                  }}>OAuth sign-in</button>
                  <button className="btn ghost small" onClick={() => updateServer(server.id, { paused: !server.paused })}>
                    {server.paused ? "Unpause" : "Pause"}
                  </button>
<button className="btn ghost small danger" onClick={() => armOrRun(`revoke-${server.id}`, `unpair ${server.name}`, () => {
                    void disconnectMcp(server.id);
                    setServers((list) => list.filter((x) => x.id !== server.id));
                    log(`${server.name} unpaired (revoked).`, "mcp");
                    showNotice(`${server.name} unpaired.`);
                  })}>{confirmAction === `revoke-${server.id}` ? "Tap again to unpair" : "Unpair"}</button>
                </div>
                {server.tools.length > 0 && (
                  <div className="tool-list">
                    {server.tools.map((tool) => (
                      <label key={tool.name} className="tool-row">
                        <input type="checkbox" checked={tool.allowed}
                          onChange={(e) => updateServer(server.id, {
                            tools: server.tools.map((t) => t.name === tool.name ? { ...t, allowed: e.target.checked } : t),
                          })} />
                        <span className="mono">{tool.name}</span>
                        <span className="pill">{classifyTool(tool.name, tool.annotations).scope}{classifyTool(tool.name, tool.annotations).requiresConfirm ? " · confirms" : " · read-only"}</span>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            ))}
            <button className="btn ghost small" onClick={() => { setServers((list) => [...list, newMcpServer()]); showNotice("New connector added below. Paste its MCP address, then Pair."); }}>
              + Add any MCP server
            </button>
            <details className="section-details"><summary>How connectors work</summary>
              <p>Official MCP SDK client (Streamable HTTP). Paste any HTTPS MCP address. Known no-CORS servers go through the Starfall relay automatically. Tokens are encrypted on this device, and only with 24/7 opt-in encrypted in your Vercel cloud. Destructive tools ask your voice first. Other agents can use Starfall memory and schedules at /api/mcp-server. DroidPod pairing is untested-live until you pair it.</p>
            </details>
          </section>

          <section className="card" id="settings" data-page="settings" aria-label="Settings">
            <h2 tabIndex={-1}>Settings</h2>
            <p className="sub">Voice, thinking, app and account. Keys, memory, schedules and connectors keep their own pages.</p>
            <div className="settings-list">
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
              <div className="setting-row"><div><h3>Activity</h3><p>Everything Starfall did, newest first.</p></div>
                <button className="btn ghost small" onClick={() => go("activity")}>View activity</button></div>
              <div className="setting-row"><div><h3>GitHub</h3><p>{github?.user ? `Signed in as ${github.user.login}.` : github?.configured ? "Not signed in." : "OAuth is not configured on this deployment yet."}</p></div>
                {github?.user ? <span className="pill"><strong>Connected</strong></span> : github?.configured ? <a className="btn small" href="/api/auth/github">Sign in</a> : <span className="pill">Not configured</span>}</div>
              <div className="setting-row"><div><h3>Install app</h3><p>{installed ? "Starfall is installed on this device." : "Install Starfall for a full-screen voice app."}</p></div>
                {installed ? <span className="pill"><strong>Installed</strong></span> : installEvent ? <button className="btn small" onClick={() => { void installEvent.prompt(); void installEvent.userChoice.then(() => setInstallEvent(null)); }}>Install</button> : <span className="pill">Browser menu</span>}</div>
            </div>
          </section>

          <section className="card" id="activity" data-page="activity" aria-label="Activity">
            <h2 tabIndex={-1}>Activity</h2>
            <p className="sub">Everything Starfall did, newest first.</p>
            <ul className="feed">
              {feed.map((f) => (
                <motion.li key={f.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={spring}>{f.text} <span className="src">· {f.source} · {f.at}</span></motion.li>
              ))}
            </ul>
          </section>
        </div>
      </motion.div>
      <nav className="mobile-nav" aria-label="Sections">
        {([["talk", Mic, "Talk"], ["memory", Brain, "Memory"], ["schedules", CalendarClock, "Schedules"], ["hands", Hand, "Connectors"], ["settings", Settings, "Settings"]] as const).map(([id, Icon, label]) => (
          <motion.button key={id} {...tap} className={(view === id || (id === "settings" && (view === "key" || view === "activity"))) ? "active" : ""} aria-current={view === id ? "page" : undefined} onClick={() => go(id)}>
            {(view === id || (id === "settings" && (view === "key" || view === "activity"))) && <motion.span className="mobile-pill" layoutId="mobile-nav-pill" transition={spring} aria-hidden />}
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
