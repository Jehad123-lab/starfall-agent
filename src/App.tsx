import { useCallback, useEffect, useRef, useState } from "react";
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
  syncCloudMemory, deleteCloudMemory, automationIdentity, syncAccountMemory,
  deleteAccountData, MEMORY_KINDS,
  type MemoryState, type MemoryKind, type ScheduleRecord,
} from "./memory";
import {
  parseScheduleWords, makeSchedule, makeEventSchedule, computeNextRun,
  describeSchedule, inQuietHours, DAY_NAMES,
} from "./schedule";
import {
  MCP_PRESETS, ALL_SCOPES, listMcpTools, callMcpTool, disconnectMcp, preloadMcpSdk,
  newMcpServer, isDestructive, type McpServerConfig, type McpScope,
} from "./mcp";
import { registerServiceWorker, acquireWakeLock, isStandalone, isIos, type InstallPromptEvent } from "./pwa";

interface FeedItem { id: number; text: string; source: string; at: string }
interface PendingCall {
  server: McpServerConfig; tool: string; args: Record<string, unknown>; why: string;
}
const now = () => new Date().toLocaleTimeString([], { hour12: false });
const argsKey = (args: Record<string, unknown>) =>
  JSON.stringify(Object.fromEntries(Object.entries(args).filter(([k]) => k !== "_starfall_confirmed").sort()));

export default function App() {
  const [voice, setVoice] = useState<string>(() => {
    try { return localStorage.getItem("starfall-voice") || "Kore"; } catch { return "Kore"; }
  });
  const [thinking, setThinking] = useState<ThinkingLevel>(() => {
    try { return (localStorage.getItem("starfall-thinking") as ThinkingLevel) || "MINIMAL"; }
    catch { return "MINIMAL"; }
  });
  const [lastDeletedSchedule, setLastDeletedSchedule] = useState<ScheduleRecord | null>(null);
  const [liveState, setLiveState] = useState<"off" | "connecting" | "live">("off");
  const [liveAuth, setLiveAuth] = useState("");
  const [demoListening, setDemoListening] = useState(false);
  const [userText, setUserText] = useState("");
  const [agentText, setAgentText] = useState("");
  const [typed, setTyped] = useState("");
  const [status, setStatus] = useState("Ready when you are.");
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
  const [cycles, setCycles] = useState(0);
  const [memory, setMemory] = useState<MemoryState | null>(null);
  const [syncCodeInput, setSyncCodeInput] = useState("");
  const [github, setGithub] = useState<{
    configured: boolean;
    user: { login: string; name: string; avatar: string } | null;
    defaults?: { memory: boolean; scheduling24: boolean; quietHours: string };
    account?: { provisioned: boolean; settings?: { memoryEnabled: boolean; scheduling24Enabled: boolean } } | null;
  } | null>(null);
  const [confirmDeleteAccount, setConfirmDeleteAccount] = useState(false);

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
  const busyRef = useRef(false);
  const userTextRef = useRef("");
  const agentTextRef = useRef("");
  const memoryRef = useRef<MemoryState | null>(null);
  memoryRef.current = memory;
  const cloudTimerRef = useRef<number | null>(null);
  const executeInternalRef = useRef<(action: string, intent: DispatchIntent) => Promise<Record<string, unknown>>>(
    async () => ({ error: "Memory is still loading." }),
  );
  const executeToolRef = useRef<(serverId: string, tool: string, args: Record<string, unknown>, why: string) => Promise<Record<string, unknown>>>(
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
      log(`Memory ready: ${visibleRecords(state.records).length} memories, ${state.schedules.filter((x) => !x.deleted && x.enabled).length} schedules. Memory ${state.settings.enabled ? "on" : "off"}, 24/7 scheduling ${state.settings.cloud24 ? "on" : "off"} (both on by default).`, "memory");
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
        .filter((t) => t.allowed && s.scopes.includes(t.scope))
        .map((t) => ({
          serverId: s.id, serverName: s.name, tool: t.name,
          description: t.description, inputSchema: t.inputSchema,
          destructive: isDestructive(t.scope),
        }))), []);

  /**
   * Executor core — called ONLY by the Decision 2 dispatcher lane after
   * it decides. Scope/allowlist re-check + destructive spoken-yes gate
   * still apply here as defense in depth. Live never calls this.
   */
  const gateAndRun = useCallback(async (
    serverId: string, toolName: string, args: Record<string, unknown>, why: string,
  ): Promise<Record<string, unknown>> => {
    const server = serversRef.current.find((s) => s.id === serverId);
    if (!server) return { error: "That hand is not paired anymore." };
    const tool = server.tools.find((t) => t.name === toolName);
    if (server.paused) return { error: `${server.name} is paused, so nothing ran.` };
    if (!tool?.allowed || !server.scopes.includes(tool.scope)) {
      log(`Blocked by scope/allowlist: ${server.name} ${toolName}`, "trust-gate");
      return { error: "That tool is not allowed in the person's scopes, so it was stopped." };
    }
    const confirmed = args._starfall_confirmed === true;
    const cleanArgs = { ...args };
    delete cleanArgs._starfall_confirmed;
    if (isDestructive(tool.scope)) {
      const matchesPending = pendingRef.current
        && pendingRef.current.server.id === server.id
        && pendingRef.current.tool === toolName
        && argsKey(pendingRef.current.args) === argsKey(cleanArgs);
      if (!confirmed || !matchesPending) {
        setPending({ server, tool: toolName, args: cleanArgs, why });
        log(`Confirm needed (destructive): ${server.name} ${toolName}`, "trust-gate");
        return {
          needs_confirmation: true,
          message: `Just to be safe: ${why} — should I go ahead?`,
        };
      }
      setPending(null);
    }
    try {
      const result = await callMcpTool(server, toolName, cleanArgs);
      log(`${server.name} · ${toolName}: ${result.slice(0, 300)}`, "mcp");
      return { result: result.slice(0, 2000) };
    } catch (err) {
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
    } else if (e.speak && (e.stage === "done" || e.stage === "needs_confirm" || e.stage === "queued")) {
      setStatus(e.speak);
    }
    if (e.stage === "tool_started") setBusy(true);
    if (["done", "blocked", "queued", "needs_confirm", "waiting", "cancelled"].includes(e.stage)) setBusy(false);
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
        executeTool: (c, args, why) => executeToolRef.current(c.serverId, c.tool, args, why),
        executeInternal: (action, intent) => executeInternalRef.current(action, intent),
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
    if (/^(stop|cancel|never mind)\b/i.test(text)) getDispatcher().cancelAll();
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
    if (!state?.settings.cloudEnabled || state.settings.cloudMemoryExplicitOff) return;
    if (cloudTimerRef.current) window.clearTimeout(cloudTimerRef.current);
    cloudTimerRef.current = window.setTimeout(() => {
      void (async () => {
        try {
          if (githubRef.current?.user) {
            // Default-on account vault: no sync code needed.
            const result = await syncAccountMemory();
            applyMemory(result.state);
            log("Account memory synced (memory + 24/7 scheduling on by default).", "memory");
            return;
          }
          const secret = await loadSyncSecret();
          if (!secret) return; // local/demo: defaults on, cloud joins at sign-in
          const result = await syncCloudMemory(secret, { github: false });
          applyMemory(result.state);
          log("Memory synced to your Vercel cloud (end-to-end encrypted copy).", "memory");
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
      getDispatcher().cancelAll();
      return { result: "Okay, cancelled." };
    }
    if (action === "internal_confirm") {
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
      const found = recallMemories(state?.records ?? [], text, 20);
      let next = state!;
      for (const r of found) next = await deleteMemory(r.id);
      if (found.length) touchMemory(next);
      return { result: found.length ? `Forgot ${found.length} memories.` : "Nothing matched that to forget." };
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

  const stopLive = useCallback((message = "Paused. Tap talk whenever you are ready.") => {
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
    const declarations = buildProposeDeclaration();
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
                const found = recallMemories(mem.records, spoken, 5);
                let next = mem;
                for (const r of found) next = await deleteMemory(r.id);
                if (found.length) { touchMemory(next); log(`Forgot ${found.length} memor${found.length === 1 ? "y" : "ies"}.`, "memory"); }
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
        ? `Listening — Decision 2 has ${handCount} hand tools ready. Just tell me.`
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
      window.speechSynthesis?.cancel();
      speakDemoRef.current("Okay, stopped.");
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
      const found = mem ? recallMemories(mem.records, text, 5) : [];
      let next = mem;
      for (const r of found) next = await deleteMemory(r.id);
      if (next) touchMemory(next);
      speakDemoRef.current(found.length ? `Forgot ${found.length} memories.` : "Nothing matched that to forget.");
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
      if ((match as { destructive?: boolean }).destructive) {
        speakDemoRef.current("Demo mode will not run send/delete tools. Add your free key so Decision 2 can decide safely.");
        return;
      }
      const outcome = await getDispatcher().run({
        text, suggestedTool: match.tool, source: "demo", heardAt: Date.now(),
      });
      speakDemoRef.current(outcome.error ? String(outcome.error)
        : outcome.needs_confirmation ? "Just to be safe, should I go ahead? Say yes."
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
    setStatus("Paused. Tap talk whenever you are ready.");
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
      setStatus("Tap talk first to open Gemini Live, then type here anytime.");
    } else {
      void handleDemoGoal(text);
    }
  };

  /**
   * 24/7 scheduling is ON by default. This uploads the executor profile
   * (schedules + paired hands) so Vercel runs it even when closed.
   * Silent auto-upload never prompts for push permission; manual toggle
   * may. Turning off disables the profile (data kept for re-enable);
   * deleting account data is a separate explicit action.
   */
  const uploadAutomation = async (enable: boolean, opts: { silent?: boolean } = {}) => {
    const mem = memoryRef.current;
    if (!mem) return;
    setCloud24Busy(true);
    try {
      const secret = (await loadSyncSecret()) || syncCodeInput.trim();
      if (!secret && !githubRef.current?.user) {
        if (!opts.silent) setCloud24Msg("Sign in with GitHub (24/7 turns on by default), or generate a sync code.");
        return;
      }
      const identity = await automationIdentity(secret || "github-session", Boolean(githubRef.current?.user));
      if (!enable) {
        const res = await fetch(identity.endpoint, {
          method: "PUT", credentials: "same-origin",
          headers: { ...identity.headers, "Content-Type": "application/json" },
          body: JSON.stringify({
            enabled: false, pauseAll: true,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Dhaka",
            schedules: mem.schedules, servers: [],
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        // Account settings follow the explicit opt-out too.
        if (githubRef.current?.user) {
          const cur = memoryRef.current;
          if (cur) applyMemory(await saveMemorySettings({
            ...cur.settings, cloud24: false, scheduling24ExplicitOff: true,
          }));
          await syncAccountMemory().catch(() => undefined);
        } else {
          touchMemory(await saveMemorySettings({
            ...mem.settings, cloud24: false, scheduling24ExplicitOff: true,
          }));
        }
        setCloud24Msg("24/7 scheduling off (your choice). Schedules stay saved; turn it back on anytime.");
        log("24/7 scheduling turned off by you.", "cloud");
        return;
      }
      // Web Push subscription so Starfall can notify when closed.
      let pushSubscription: unknown = null;
      try {
        if (!opts.silent && "Notification" in window) await Notification.requestPermission();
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
      const cur = memoryRef.current;
      if (cur) applyMemory(await saveMemorySettings({
        ...cur.settings, cloud24: true, scheduling24ExplicitOff: false,
      }));
      if (!opts.silent) setCloud24Msg(`24/7 scheduling on (default) — ${data.cloudSchedules ?? 0} cloud schedules. Runs every ~5 min even when this app is closed. Risky steps push a confirm, never run silently. Push needs notification permission.`);
      log("24/7 scheduling profile synced to Vercel (secrets encrypted server-side).", "cloud");
    } catch (err) {
      if (!opts.silent) setCloud24Msg(`Could not sync 24/7: ${err instanceof Error ? err.message : "unknown"}`);
    } finally { setCloud24Busy(false); }
  };

  // Default-on: when a GitHub account is signed in and memory is loaded,
  // sync the account vault and executor profile automatically. Explicit
  // opt-outs are respected; push permission is never prompted here.
  const autoProvisionedForRef = useRef<string>("");
  useEffect(() => {
    const login = github?.user?.login;
    if (!login || !memory) return;
    if (autoProvisionedForRef.current === login) return;
    autoProvisionedForRef.current = login;
    void (async () => {
      try {
        if (memoryRef.current?.settings.cloudEnabled
          && !memoryRef.current.settings.cloudMemoryExplicitOff) {
          const result = await syncAccountMemory();
          applyMemory(result.state);
          log(`Signed in as ${login}. Persistent memory + 24/7 scheduling are on by default for your account.`, "account");
        }
        if (memoryRef.current?.settings.cloud24
          && !memoryRef.current.settings.scheduling24ExplicitOff) {
          await uploadAutomation(true, { silent: true });
        }
      } catch {
        log("Account defaults will sync when you are back online. Local memory is safe.", "account");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [github?.user?.login, Boolean(memory)]);

  // Keep the 24/7 executor profile fresh when hands/schedules change.
  const automationTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (!memory?.settings.cloud24 || memory.settings.scheduling24ExplicitOff) return;
    if (!github?.user && !hasSyncCode) return;
    if (automationTimerRef.current) window.clearTimeout(automationTimerRef.current);
    automationTimerRef.current = window.setTimeout(() => {
      void uploadAutomation(true, { silent: true });
    }, 2500);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memory?.schedules, servers, github?.user?.login, hasSyncCode]);

  const confirmPending = async () => {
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
    setStatus("Got it. Tap talk — Gemini Live is ready.");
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
        allowed: server.tools.find((old) => old.name === t.name)?.allowed ?? t.allowed,
      }));
      updateServer(server.id, {
        status: "connected", tools: merged,
        route: server.route, note: tools.length ? `Ready — ${tools.length} actions found, safe ones on.` : "Connected, but no actions found.",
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
      if (tool.scope !== "read" || !tool.allowed || !server.scopes.includes("read")) return;
      await upsertSchedule({ ...schedule, lastRunAt: Date.now(), updatedAt: Date.now() });
      try {
        const result = await callMcpTool(server, tool.name, {});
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

  const runExample = (phrase: string) => {
    setUserText(phrase);
    if (liveState === "live") {
      liveRef.current?.sendText(phrase);
      log(`You: “${phrase}”`, "you");
    } else {
      void handleDemoGoal(phrase);
    }
  };

  const connectedCount = servers.filter((s) => s.status === "connected" && !s.paused).length;
  const toolCount = toolCandidates().length;

  return (
    <div className="app">
      <header className="topbar">
        <div className="logo">
          <div className="logo-mark" aria-hidden><span /><span /></div>
          <div>
            <h1>STARFALL AGENT</h1>
            <p className="tagline">Talk, and it helps.</p>
          </div>
        </div>
        <div className="row">
          <span className="pill"><strong>{liveState === "live" ? "Listening" : keyReady ? "Ready to talk" : "Demo — tap Talk"}</strong></span>
          {github?.user && <span className="pill">Memory + 24/7 <strong>on</strong></span>}
          {connectedCount > 0 && <span className="pill">Hands <strong>{connectedCount} ready</strong></span>}
          {!installed && installEvent && (
            <button className="btn small" onClick={() => { void installEvent.prompt(); void installEvent.userChoice.then(() => setInstallEvent(null)); }}>
              Install Starfall Agent
            </button>
          )}
          {installed && <span className="pill">installed ✓</span>}
        </div>
      </header>

      {updateReady && (
        <div className="banner" role="status">A fresh Starfall Agent is ready.
          <button className="btn small" onClick={() => window.location.reload()}>Refresh</button>
        </div>
      )}
      {!installed && !installEvent && isIos() && (
        <div className="banner">On iPhone: tap Share, then “Add to Home Screen” to install Starfall Agent.</div>
      )}

      <section className="card hero" aria-label="Talk to Starfall Agent">
        <div className={`orb ${listening ? "listening" : ""} ${busy || liveState === "connecting" ? "busy" : ""}`} aria-hidden />
        <p className="status-line" role="status" aria-live="polite">{status}</p>
        {!userText && (
          <div className="example-row" role="group" aria-label="Try saying">
            {["Open WhatsApp on my phone", "Tomorrow 7pm remind me to call home", "What can you do?"].map((phrase) => (
              <button key={phrase} className="example-chip" onClick={() => runExample(phrase)}>
                “{phrase}”
              </button>
            ))}
          </div>
        )}
        {userText && (
          <div className="transcript" aria-live="polite">{userText}</div>
        )}
        {agentText && (
          <div className="transcript" style={{ marginTop: 8 }} aria-live="polite">
            <span className="mono">Starfall: </span>{agentText}
          </div>
        )}
        <div className="row" style={{ justifyContent: "center", marginTop: 14 }}>
          {!listening && liveState !== "connecting"
            ? <button className="btn big talk" onClick={startTalking}>Talk</button>
            : <button className="btn big ghost" onClick={stopTalking}>{liveState === "connecting" ? "Cancel" : "Stop"}</button>}
          {busy && <span className="pill">working… interrupt anytime, just speak</span>}
        </div>
        <details className="more">
          <summary>Voice settings</summary>
        <div className="row" style={{ justifyContent: "center", marginTop: 12 }}>
          <label className="mono">Voice
            <select value={voice} disabled={listening} aria-label="Live voice"
              onChange={(e) => { setVoice(e.target.value); try { localStorage.setItem("starfall-voice", e.target.value); } catch { /* private mode */ } }} style={{ marginLeft: 6 }}>
              {LIVE_VOICES.map((v) => <option key={v} value={v}>{v}</option>)}
            </select>
          </label>
          <label className="mono">Thinking
            <select value={thinking} disabled={listening} aria-label="Thinking level"
              onChange={(e) => { setThinking(e.target.value as ThinkingLevel); try { localStorage.setItem("starfall-thinking", e.target.value); } catch { /* private mode */ } }} style={{ marginLeft: 6 }}>
              <option value="MINIMAL">Fast (MINIMAL)</option>
              <option value="LOW">Deep (LOW, background)</option>
            </select>
          </label>
        </div>
        <p className="mono" style={{ textAlign: "center", marginTop: 10 }}>
          {keyReady
            ? <>Real voice ready{liveState === "live" && <> · {liveAuth}</>}
              {usageTokens > 0 && <> · tokens {usageTokens}</>}</>
            : "Demo voice. Add a free key below for the real voice."}
          <br />
          Keep the screen on while talking — browsers cannot hear with it off.
          Fast brain checks: {cycles}
        </p>
        </details>
        <div className="row" style={{ marginTop: 10 }}>
          <input type="text" value={typed} placeholder="Or type it…"
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") sendTyped(); }}
            aria-label="Type a command" />
          <button className="btn ghost" onClick={sendTyped}>Send</button>
        </div>
        {pending && (
          <div className="row" style={{ marginTop: 12, justifyContent: "center" }}>
            <span className="pill">confirm <strong>{pending.tool.replaceAll("_", " ")}</strong> on {pending.server.name}?</span>
            <button className="btn small" onClick={() => void confirmPending()}>Yes, go ahead</button>
            <button className="btn ghost small" onClick={cancelPending}>Cancel</button>
          </div>
        )}
      </section>

      {(!github?.user || !keyReady || connectedCount === 0) && (
        <nav className="setup-strip" aria-label="Quick setup">
          {!github?.user && github?.configured && (
            <a className="setup-step" href="/api/auth/github">
              <strong>1 · Sign in</strong><span>Memory + 24/7 on</span>
            </a>
          )}
          {!keyReady && (
            <a className="setup-step" href="#key">
              <strong>{github?.user ? "1" : "2"} · Free voice key</strong><span>Paste once</span>
            </a>
          )}
          {connectedCount === 0 && (
            <a className="setup-step" href="#hands">
              <strong>Pair phone hands</strong><span>Paste address, done</span>
            </a>
          )}
        </nav>
      )}
      <nav className="section-nav" aria-label="Sections">
        <a href="#hands">Hands</a><a href="#memory">Memory</a>
        <a href="#schedules">Schedules</a><a href="#key">Key</a><a href="#recent">Recent</a>
      </nav>

      <div className="grid">
        <div className="stack">
          <details className="card section" id="key" aria-label="Free voice key" open={!keyReady}>
            <summary><span>Free voice key</span><span className="pill">{keyReady ? "saved" : "paste once"}</span></summary>
            <p className="sub">
              One free key powers the real voice and the fast brain.
              Paste once. Saved encrypted on this phone, sent only to Google.
              No key yet? Demo still works — tap Talk.
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Get free key</a>
            </p>
            <p className="mono" style={{ marginTop: 8 }}>
              Free Gemini key: $0, but Google may use free-tier data to improve its products. Paid key: Google does not use that data to improve its products.
            </p>
            {keyReady ? (
              <>
                <p className="status">key saved · <span className="ok">{keyMask}</span> · Live ready</p>
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="btn ghost small" onClick={() => void removeKey()}>Remove key</button>
                </div>
              </>
            ) : (
              <div className="row">
                <input type="password" value={keyInput} placeholder="Paste your Gemini key…"
                  onChange={(e) => setKeyInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") void saveKey(); }}
                  aria-label="Gemini API key" autoComplete="off" />
                <button className="btn" disabled={keyBusy} onClick={() => void saveKey()}>{keyBusy ? "Checking…" : "Save key"}</button>
              </div>
            )}
            {keyMsg && <p className="mono" style={{ marginTop: 8 }}>{keyMsg}</p>}
            <p className="mono" style={{ marginTop: 8 }}>
              First talk with your key is the real test. Errors say so plainly.
            </p>
          </details>


          <details className="card section" id="memory" aria-label="Memory">
            <summary><span>Memory</span><span className="pill">On (default)</span></summary>
            <p className="sub">
              Persistent memory is <strong>on by default</strong> for every
              GitHub account — no setup, no sync code needed. Starfall
              remembers what helps: name, preferences, routines, people,
              places. This device keeps a fast local copy for instant,
              offline recall. Turn it off below anytime (opt-out).
            </p>
            {!memory ? <p className="mono">Loading memory…</p> : (
              <>
                <div className="row" role="group" aria-label="Memory switches">
                  <button className={`btn small ${memory.settings.enabled ? "" : "ghost"}`}
                    aria-pressed={memory.settings.enabled}
                    onClick={() => void saveMemorySettings({ ...memory.settings, enabled: !memory.settings.enabled }).then(touchMemory)}>
                    Memory: {memory.settings.enabled ? "On (default)" : "Off"}
                  </button>
                  <button className={`btn small ${memory.settings.cloudEnabled && !memory.settings.cloudMemoryExplicitOff ? "" : "ghost"}`}
                    aria-pressed={memory.settings.cloudEnabled && !memory.settings.cloudMemoryExplicitOff}
                    onClick={() => {
                      const on = !(memory.settings.cloudEnabled && !memory.settings.cloudMemoryExplicitOff);
                      void saveMemorySettings({
                        ...memory.settings, cloudEnabled: on, cloudMemoryExplicitOff: !on,
                      }).then((state) => { applyMemory(state); if (on) queueCloudSync(); });
                    }}>
                    Cloud memory: {memory.settings.cloudEnabled && !memory.settings.cloudMemoryExplicitOff ? "On (default)" : "Off"}
                  </button>
                  <button className={`btn small ${memory.settings.autoSave ? "" : "ghost"}`}
                    aria-pressed={memory.settings.autoSave}
                    onClick={() => void saveMemorySettings({ ...memory.settings, autoSave: !memory.settings.autoSave }).then(touchMemory)}>
                    Auto-remember clear facts
                  </button>
                  <span className="pill"><strong>{visibleRecords(memory.records).length}</strong> memories</span>
                  {memory.settings.pendingSync && <span className="pill">cloud sync pending</span>}
                </div>
                <p className="mono" style={{ marginTop: 8 }}>
                  Secrets are never saved — no keys, codes or passwords.
                  Transcripts are not stored; only durable facts and summaries you approve.
                  Account memory is encrypted at rest in Vercel Blob with a
                  server key, so the Starfall server can sync your devices
                  and run schedules — that is not end-to-end encryption.
                  The optional sync code below adds an end-to-end encrypted
                  copy only your devices can read.
                  Free Gemini key: $0, but Google may use free-tier data to improve its products.
                </p>
                {lastSavedId && visibleRecords(memory.records).some((r) => r.id === lastSavedId) && (
                  <div className="row" style={{ marginTop: 8 }}>
                    <span className="pill">just remembered</span>
                    <button className="btn ghost small" onClick={() => {
                      void deleteMemory(lastSavedId).then(touchMemory);
                      setLastSavedId(null);
                    }}>Undo</button>
                  </div>
                )}
                <div className="row" style={{ marginTop: 10 }}>
                  <select value={newMemKind} aria-label="Memory kind"
                    onChange={(e) => setNewMemKind(e.target.value as MemoryKind)}>
                    {MEMORY_KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                  </select>
                  <input type="text" value={newMemText} placeholder="Remember that…"
                    aria-label="New memory"
                    onChange={(e) => setNewMemText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && newMemText.trim()) {
                        void saveFact(newMemKind, newMemText).then(() => setNewMemText(""));
                      }
                    }} />
                  <button className="btn ghost small" onClick={() => {
                    if (newMemText.trim()) void saveFact(newMemKind, newMemText).then(() => setNewMemText(""));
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
                            <button className="btn ghost small" onClick={() => void deleteMemory(r.id).then(touchMemory)}>Forget</button>
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                  {visibleRecords(memory.records).length === 0 && (
                    <p className="mono">Nothing remembered yet. Say “remember that…” or add one above.</p>
                  )}
                </div>
                <h3 style={{ fontSize: 13, margin: "14px 0 4px" }}>Your account (GitHub)</h3>
                <p className="sub">
                  {github?.user
                    ? `Signed in as ${github.user.login}. Persistent memory: On (default). 24/7 scheduling: ${memory.settings.cloud24 && !memory.settings.scheduling24ExplicitOff ? "On (default)" : "Off — your choice"}. Quiet hours 9:30 PM–6:30 AM. Memory and schedules follow this account on every device, no sync code needed.`
                    : github?.configured
                      ? "Sign in with GitHub and persistent memory + 24/7 scheduling turn on by default for your account — auto-provisioned, no sync code step. Until then, memory and scheduling still work on this device by default."
                      : "GitHub sign-in is not configured on this deployment. Memory and scheduling still work on this device by default; the optional sync code below joins devices."}
                </p>
                <p className="mono" style={{ marginTop: 6 }}>
                  Push notifications still need your browser permission —
                  browsers require that tap. Without it, 24/7 schedules still
                  run in the cloud; you just will not get the push.
                </p>
                <div className="row">
                  {github?.user ? (
                    <>
                      <button className="btn ghost small" onClick={() => void fetch("/api/auth/logout", { method: "POST" }).then(() => setGithub({ configured: true, user: null }))}>Sign out</button>
                      <button className="btn ghost small" disabled={syncBusy} onClick={() => {
                        setSyncBusy(true);
                        void syncAccountMemory()
                          .then((r) => { applyMemory(r.state); setSyncMsg(r.message); })
                          .catch((err) => setSyncMsg(err instanceof Error ? err.message : "Account sync failed."))
                          .finally(() => setSyncBusy(false));
                      }}>Sync account now</button>
                      {!confirmDeleteAccount
                        ? <button className="btn ghost small" onClick={() => setConfirmDeleteAccount(true)}>Delete account data</button>
                        : (<>
                            <span className="pill">delete cloud memory + schedules for this account?</span>
                            <button className="btn small" onClick={() => {
                              void deleteAccountData()
                                .then(async () => {
                                  setConfirmDeleteAccount(false);
                                  const cur = memoryRef.current;
                                  if (cur) applyMemory(await saveMemorySettings({
                                    ...cur.settings, cloudEnabled: false, cloudMemoryExplicitOff: true,
                                    cloud24: false, scheduling24ExplicitOff: true,
                                  }));
                                  setSyncMsg("Account cloud data deleted. Local memory on this device stays; defaults will re-provision on next sign-in sync if you turn them back on.");
                                  log("Account cloud data deleted by you.", "account");
                                })
                                .catch((err) => setSyncMsg(err instanceof Error ? err.message : "Delete failed."));
                            }}>Yes, delete</button>
                            <button className="btn ghost small" onClick={() => setConfirmDeleteAccount(false)}>Keep my data</button>
                          </>)}
                    </>
                  ) : github?.configured ? (
                    <a className="btn small" href="/api/auth/github">Sign in with GitHub</a>
                  ) : null}
                </div>
                <h3 style={{ fontSize: 13, margin: "14px 0 4px" }}>Optional sync code (extra end-to-end copy)</h3>
                <p className="sub">
                  Not required with GitHub sign-in. A sync code adds an
                  end-to-end encrypted copy only your devices can read, and
                  joins devices without an account. The code never leaves
                  your devices; Vercel stores only ciphertext for this copy.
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
                        if (cur) applyMemory(await saveMemorySettings({ ...cur.settings, pendingSync: false }));
                        setSyncMsg("End-to-end sync-code copy deleted and this device unpaired. Account memory (default-on) and local memory stay.");
                      })();
                    }}>Forget cloud copy</button>
                  )}
                </div>
                {memory.settings.lastSyncAt && (
                  <p className="mono" style={{ marginTop: 6 }}>
                    Last cloud sync: {new Date(memory.settings.lastSyncAt).toLocaleString()}
                  </p>
                )}
                <h3 style={{ fontSize: 13, margin: "14px 0 4px" }}>Portable file + your MCP memory</h3>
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
                    onClick={() => void saveMemorySettings({ ...memory.settings, syncRead: !memory.settings.syncRead }).then(touchMemory)}>MCP read</button>
                  <button className={`btn small ${memory.settings.syncWrite ? "" : "ghost"}`} aria-pressed={memory.settings.syncWrite}
                    onClick={() => void saveMemorySettings({ ...memory.settings, syncWrite: !memory.settings.syncWrite }).then(touchMemory)}>MCP write</button>
                </div>
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="btn ghost small" disabled={syncBusy} onClick={() => void syncMcpMemory("pull")}>Pull from MCP</button>
                  <button className="btn ghost small" disabled={syncBusy} onClick={() => void syncMcpMemory("push")}>Push to MCP</button>
                </div>
                {syncMsg && <p className="mono" style={{ marginTop: 8 }} role="status">{syncMsg}</p>}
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
          </details>
          <details className="card section" aria-label="How it works">
            <summary><span>How it works</span><span className="pill">fast brain</span></summary>
            <p className="sub">
              You speak. The voice listens and talks back — interrupt anytime.
              At the same time, the fast brain (Decision 2) decides and
              uses your hands. Risky steps ask first.
            </p>
            <p className="mono">
              Skydive reached Windows 18 Dec 2026 and charges for cloud quota.
              Starfall is free on your weak phone, with your own MCP hands.
              Paid Live is about $0.005/min in + $0.018/min out; the free tier covers starting.
            </p>
          </details>
        </div>

        <div className="stack">

          <details className="card section" id="schedules" aria-label="Schedules">
            <summary><span>Schedules</span><span className="pill">24/7 On (default)</span></summary>
            <p className="sub">
              Time, day and date — or when something happens. Say it plainly:
              “every weekday 9am open WhatsApp”, “tomorrow 7pm remind me to call home”.
              24/7 scheduling is on by default for every GitHub account.
              Schedules save in account memory and sync through Vercel.
            </p>
            <p className="mono">
              Two lanes, in parallel: Gemini Live listens and talks;
              Decision 2 decides and executes through your MCP hands.
              24/7 scheduling: {memory?.settings.cloud24 && !memory.settings.scheduling24ExplicitOff ? "On (default)" : "Off — your choice"}.
              Schedules run on Vercel every ~5 minutes even when this app
              or phone is closed, and Starfall pushes a notification (push
              needs your browser permission). Risky send/delete/pay steps
              push a confirm — never silent. Quiet hours 9:30 PM–6:30 AM
              hold reminders. Pause all anytime below.
            </p>
            {memory && (
              <div className="row" style={{ marginTop: 8 }}>
                <button className={`btn small ${memory.settings.cloud24 ? "" : "ghost"}`}
                  aria-pressed={memory.settings.cloud24} disabled={cloud24Busy}
                  onClick={() => void uploadAutomation(!memory.settings.cloud24)}>
                  24/7 scheduling: {memory.settings.cloud24 && !memory.settings.scheduling24ExplicitOff ? "On (default)" : "Off"}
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
                Cloud key vault (optional): your free Gemini key, encrypted
                in your Vercel cloud, lets Decision 2 decide server-side at
                3am. Off = safe actions only in cloud. Every schedule is
                24/7 cloud by default; tap “24/7 cloud” on a schedule to
                keep that one on-device only.
              </p>
            )}
            {cloud24Msg && <p className="mono" style={{ marginTop: 6 }} role="status">{cloud24Msg}</p>}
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
                <div className="row" style={{ marginTop: 10 }}>
                  <input type="text" value={schedWords} placeholder="Every weekday 9am open WhatsApp…"
                    aria-label="New schedule in plain words"
                    onChange={(e) => setSchedWords(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && schedWords.trim()) {
                        void createScheduleFromWords(schedWords).then((msg) => { log(msg, "schedule"); setSchedWords(""); });
                      }
                    }} />
                  <button className="btn ghost small" onClick={() => {
                    if (schedWords.trim()) void createScheduleFromWords(schedWords).then((msg) => { log(msg, "schedule"); setSchedWords(""); });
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
                            ? `Checks every ${schedule.pollMinutes} min (24/7 cloud by default)`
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
                          Trusted routine
                        </button>
                        <button className={`btn small ${schedule.cloud !== false ? "" : "ghost"}`} aria-pressed={schedule.cloud !== false}
                          onClick={() => void upsertSchedule({ ...schedule, cloud: schedule.cloud === false, updatedAt: Date.now() })}>
                          24/7 cloud{schedule.cloud !== false ? " (default)" : " off"}
                        </button>
                        <button className="btn ghost small" onClick={() => void runScheduleRef.current(schedule)}>Run now</button>
                        <button className="btn ghost small" onClick={() => {
                          setLastDeletedSchedule(schedule);
                          void upsertSchedule({ ...schedule, deleted: true, enabled: false, updatedAt: Date.now() });
                        }}>Delete</button>
                      </div>
                    </div>
                  ))}
                  {lastDeletedSchedule && (
                  <div className="row" style={{ marginTop: 8 }}>
                    <span className="pill">deleted “{lastDeletedSchedule.title}”</span>
                    <button className="btn ghost small" onClick={() => {
                      void upsertSchedule({ ...lastDeletedSchedule, deleted: false, updatedAt: Date.now() });
                      setLastDeletedSchedule(null);
                    }}>Undo</button>
                  </div>
                )}
                {memory.schedules.filter((x) => !x.deleted).length === 0 && (
                    <p className="mono">No schedules yet. Try “tomorrow 7pm remind me to call home”.</p>
                  )}
                </div>
                <details className="more">
                  <summary>When something happens</summary>
                <h3 style={{ fontSize: 13, margin: "14px 0 4px" }}>When something happens</h3>
                <p className="sub">
                  Pick a paired read tool — new mail, a notification, a calendar check.
                  24/7 cloud polls gently even when closed, Decision 2 checks
                  if it truly matches, then acts. Risky actions still ask first.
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
                      .filter((t) => t.scope === "read" && t.allowed)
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
                  <button className="btn ghost small" onClick={() => {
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
                </details>
                <p className="mono" style={{ marginTop: 8 }}>
                  Timezone follows this device.
                  Send/delete/pay schedules ask every run unless you mark Trusted routine.
                </p>
              </>
            )}
          </details>
          <details className="card section" id="hands" aria-label="Hands" open={connectedCount === 0}>
            <summary><span>Hands</span><span className="pill">{connectedCount ? `${connectedCount} ready` : "pair phone"}</span></summary>
            <p className="sub">
              Hands do the tapping and typing: your phone (DroidPod), PC
              (WinPod), or browser (BrowserPod). Paste the address, tap
              Pair — tools and safe permissions are picked for you.
              Risky actions ask first. Pairing tokens stay encrypted;
              with 24/7 scheduling on by default they are encrypted in your Vercel cloud so schedules can run when closed; turn 24/7 off to stop that.
            </p>
            {servers.map((server) => (
              <div className="mcp-server" key={server.id}>
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <strong>{server.name}</strong>
                  <span className="pill">{server.paused ? "paused" : server.status}{server.route ? ` · ${server.route}` : ""}</span>
                </div>
                <p className="mono">{server.note}</p>
                <div className="row">
                  <input type="text" value={server.url} placeholder="Paste hands address…"
                    aria-label={`${server.name} address`}
                    onChange={(e) => updateServer(server.id, { url: e.target.value })}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData("text").trim();
                      if (pasted.startsWith("https://")) {
                        e.preventDefault();
                        const next = { ...server, url: pasted };
                        updateServer(server.id, { url: pasted });
                        window.setTimeout(() => void testMcp(next), 50);
                      }
                    }} />
                </div>
                <div className="row" style={{ marginTop: 6 }}>
                  <input type="password" value={server.token} placeholder="Pairing code (if it has one)"
                    aria-label={`${server.name} pairing token`} autoComplete="off"
                    onChange={(e) => updateServer(server.id, { token: e.target.value })} />
                </div>
                <details className="more">
                  <summary>Advanced</summary>
                <div className="row" style={{ marginTop: 6 }}>
                  <input type="text" value={server.headers} placeholder="Extra headers (optional)"
                    aria-label={`${server.name} custom headers`} autoComplete="off"
                    onChange={(e) => updateServer(server.id, { headers: e.target.value })} />
                </div>
                <div className="row" style={{ marginTop: 6 }}>
                  <input type="text" value={server.proxyUrl} placeholder="Your proxy (optional, only if CORS blocks)"
                    aria-label={`${server.name} proxy`} autoComplete="off"
                    onChange={(e) => updateServer(server.id, { proxyUrl: e.target.value })} />
                </div>
                <div className="row" style={{ marginTop: 8 }} role="group" aria-label={`${server.name} scopes`}>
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
                </details>
                <div className="row" style={{ marginTop: 8 }}>
                  <button className="btn small" onClick={() => void testMcp(server)}>Pair</button>
                  <button className="btn ghost small" onClick={() => {
                    void startOAuth(server.id, server.url).catch((err) =>
                      log(err instanceof Error ? err.message : "OAuth unavailable", "mcp"));
                  }}>Sign in instead</button>
                  <button className="btn ghost small" onClick={() => updateServer(server.id, { paused: !server.paused })}>
                    {server.paused ? "Unpause" : "Pause"}
                  </button>
                  <button className="btn ghost small" onClick={() => {
                    void disconnectMcp(server.id);
                    setServers((list) => list.filter((x) => x.id !== server.id));
                    log(`${server.name} unpaired (revoked).`, "mcp");
                  }}>Unpair</button>
                </div>
                {server.tools.length > 0 && (
                  <details className="more">
                    <summary>{server.tools.length} actions — safe ones on</summary>
                  <div className="tool-list">
                    {server.tools.map((tool) => (
                      <label key={tool.name} className="tool-row">
                        <input type="checkbox" checked={tool.allowed}
                          onChange={(e) => updateServer(server.id, {
                            tools: server.tools.map((t) => t.name === tool.name ? { ...t, allowed: e.target.checked } : t),
                          })} />
                        <span className="mono">{tool.name}</span>
                        <span className="pill">{tool.scope}{isDestructive(tool.scope) ? " · confirms" : ""}</span>
                      </label>
                    ))}
                  </div>
                  </details>
                )}
              </div>
            ))}
            <button className="btn ghost small" onClick={() => setServers((list) => [...list, newMcpServer()])}>
              + Add other hands
            </button>
            <details className="more">
              <summary>For builders</summary>
            <p className="mono" style={{ marginTop: 8 }}>
              Decision 2 + Gemini 4 Live + MCP SDK client/host +
              Time/Date/Event Schedule System + GitHub OAuth + Cloud Persistent
              Portable Memory (Vercel) = Starfall Agent. Other agents can use Starfall Agent
              memory and schedules at /api/mcp-server.
              Official MCP SDK client (Streamable HTTP), remote servers welcome — paste your own HTTPS MCP address.
              Known no-CORS servers go through the Starfall relay automatically.
              DroidPod pairing is untested-live until you pair it.
            </p>
            </details>
          </details>

          <details className="card section" id="recent" aria-label="Recent">
            <summary><span>Recent</span></summary>
            <p className="sub">What Starfall did, in plain words.</p>
            <ul className="feed">
              {feed.map((f) => (
                <li key={f.id}>{f.text} <span className="src">· {f.source} · {f.at}</span></li>
              ))}
            </ul>
          </details>
        </div>
      </div>
    </div>
  );
}
