// Decision 2 dispatcher lane — the brain + connectors, in parallel to voice.
//
// Gemini Live 1 is ears + mouth only. When intent needs action, Live
// emits ONE propose_action (intent in the person's words). This lane
// runs async while Live keeps listening/talking:
//   intent → Decision 2 choice/noul/score over candidate actions
//          → act now / ask confirm / wait / do nothing
//          → executor calls MCP functions (pods, memory, scheduling)
//          → progress events stream back for Live to speak briefly.
// Live never executes MCP tools directly. If Decision 2 is unavailable
// (no key / API failure), intent is queued and said plainly — risky
// tools never run on a fallback guess. Demo mode is the one labelled
// exception: local matcher, safe tools only, clearly announced.
import { decide, type DecideResponse } from "./gemini.ts";
import type { ToolCandidate } from "./gemini.ts";
import { APP_TOOL_DESCRIPTIONS } from "./app-tools.ts";
import {
  findPhoneApp, isPhoneIntent, nestedDestructive, parseNestedTools, parseUpsyApps,
} from "./upsy-apps.ts";

export interface DispatchIntent {
  /** Person's words / action text. */
  text: string;
  /** Optional tool name Live suggests; Decision 2 still decides. */
  suggestedTool?: string;
  args?: Record<string, unknown>;
  kind?: string;
  source: "live" | "typed" | "demo" | "schedule" | "event";
  heardAt: number;
}

export interface DispatchCandidate extends ToolCandidate {
  destructive: boolean;
  /** Tool lives inside a Upsy app; execution goes via app_call. */
  nested?: { app: string; appName: string; via: string };
}

export type DispatchStage =
  | "heard" | "decided" | "tool_started" | "done" | "queued"
  | "needs_confirm" | "blocked" | "cancelled" | "waiting";

export interface DispatchEvent {
  stage: DispatchStage;
  message: string;
  /** ms since heardAt, for the latency trail in the activity feed. */
  latencyMs: number;
  speak?: string;
}

export interface DispatchDeps {
  /** May be async: a saved key still loading from the vault must be
   *  awaited, never read as "no key" (that made Live ask for the key). */
  apiKey: () => string | undefined | Promise<string | undefined>;
  candidates: () => DispatchCandidate[];
  contextText: () => string;
  executeTool: (c: DispatchCandidate, args: Record<string, unknown>, why: string) =>
    Promise<Record<string, unknown>>;
  executeInternal: (action: string, intent: DispatchIntent) =>
    Promise<Record<string, unknown>>;
  onEvent: (e: DispatchEvent) => void;
  onCycles: () => void;
}

// Full PWA catalog: memory/schedules + every settings/connector/account
// control, so the LLM operates Starfall itself on demand (src/app-tools.ts).
const INTERNAL: Record<string, string> = APP_TOOL_DESCRIPTIONS;

const CORE_INTERNAL = [
  "internal_confirm", "internal_cancel", "ask_confirm", "wait", "do_nothing",
];

/** Rank candidates by relevance so Decision 2 gets a lean shortlist.
 *  Sending every Upsy tool (96, ~29k chars of descriptions) plus all
 *  internal controls made each decision heavy and brittle on a phone. */
function rankByWords<T extends { text: string }>(items: T[], intent: string, suggested?: string): T[] {
  const words = new Set(intent.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
  return items
    .map((item, i) => {
      const hay = item.text.toLowerCase();
      let score = 0;
      for (const w of words) if (hay.includes(w)) score += 1;
      if (suggested && hay.includes(suggested.toLowerCase())) score += 100;
      return { item, i, score };
    })
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map((x) => x.item);
}

export class Dispatcher {
  private generation = 0;
  private writeChains = new Map<string, Promise<unknown>>();
  private queued: DispatchIntent[] = [];
  private nestedCache = new Map<string, { at: number; tools: DispatchCandidate[] }>();
  private deps: DispatchDeps;

  constructor(deps: DispatchDeps) { this.deps = deps; }

  get queuedCount(): number { return this.queued.length; }

  /** Voice interrupt / stop: cancel queued + ignore in-flight results. */
  cancelAll(reason = "Stopped — nothing else will run."): void {
    this.generation += 1;
    const had = this.queued.length;
    this.queued = [];
    this.deps.onEvent({
      stage: "cancelled", latencyMs: 0,
      message: had ? `Stopped (${had} pending cancelled).` : reason,
      speak: "Okay, stopped.",
    });
  }

  private emit(intent: DispatchIntent, stage: DispatchStage, message: string, speak?: string) {
    this.deps.onEvent({ stage, message, speak, latencyMs: Date.now() - intent.heardAt });
  }

  /** Fire-and-forget from Live: returns instantly, work runs in parallel. */
  dispatch(intent: DispatchIntent): void {
    void this.run(intent).catch((err) => {
      this.emit(intent, "blocked",
        `Something went wrong: ${err instanceof Error ? err.message : "unknown"}`,
        "That hit a problem. Nothing else was touched.");
    });
  }

  /** One Decision 2 attempt over a ranked shortlist (cap = total candidates). */
  private async decideOnce(
    intent: DispatchIntent,
    apiKey: string | undefined,
    cap: number,
    extra: DispatchCandidate[] = [],
  ): Promise<{ verdict: DecideResponse; byId: Map<string, DispatchCandidate> }> {
    const allTools = [...extra, ...this.deps.candidates()];
    const rankedTools = rankByWords(
      allTools.map((c) => ({ c, text: `${c.serverName} ${c.tool} ${c.description}` })),
      intent.text, intent.suggestedTool,
    ).map((x) => x.c);
    const rankedInternal = rankByWords(
      Object.entries(INTERNAL)
        .filter(([id]) => !CORE_INTERNAL.includes(id))
        .map(([id, desc]) => ({ id, desc, text: `${id} ${desc}` })),
      intent.text, intent.suggestedTool,
    );
    const toolBudget = Math.max(8, cap - CORE_INTERNAL.length - 20);
    const tools = rankedTools.slice(0, toolBudget);
    const descriptions: Record<string, string> = {};
    for (const id of CORE_INTERNAL) descriptions[id] = INTERNAL[id];
    for (const { id, desc } of rankedInternal.slice(0, cap - CORE_INTERNAL.length - tools.length)) {
      descriptions[id] = desc;
    }
    const byId = new Map<string, DispatchCandidate>();
    tools.forEach((c, i) => {
      const id = `tool_${i}`;
      byId.set(id, c);
      descriptions[id] =
        `[${c.serverName}] ${c.tool} — ${(c.description || c.tool).slice(0, 180)}` +
        (c.destructive ? " (destructive: send/delete, needs confirm)" : "");
    });
    const catalog = tools.map((c) => `${c.serverName}/${c.tool}`).join(", ");
    const verdict = await decide({
      candidates: Object.keys(descriptions),
      candidateDescriptions: descriptions,
      contextText: `${this.deps.contextText()}\nShortlisted MCP tools (${tools.length} of ${allTools.length}): ${catalog || "none paired"}.` +
        (intent.suggestedTool ? `\nLive suggested tool: ${intent.suggestedTool} (suggestion only, you decide).` : ""),
      state: {
        gazeTarget: null, gazePoint: { x: 0.5, y: 0.5 }, dwellMs: 0, blink: "none",
        mouth: { open: 0, smile: 0, speaking: false },
        voice: { transcript: intent.text, isFinal: true, msSinceSpeechEnd: 0 },
        screen: { openApp: "starfall-dispatcher", scrollMode: false, recentActions: [] },
        trigger: `dispatch_${intent.source}`,
      },
    }, apiKey);
    this.deps.onCycles();
    return { verdict, byId };
  }

  /** Expand Upsy nested phone tools (app_tools/app_call) into candidates.
   *  Shifat's phone is connected inside Upsy as "My phone"; without this
   *  Decision 2 only ever sees app_tools/app_call and cannot pick phone_*. */
  private async expandNestedPhone(intent: DispatchIntent): Promise<DispatchCandidate[]> {
    if (!isPhoneIntent(intent.text, intent.suggestedTool)) return [];
    const all = this.deps.candidates();
    const appTools = all.find((c) => c.tool === "app_tools");
    const appCall = all.find((c) => c.tool === "app_call" && c.serverId === appTools?.serverId);
    if (!appTools || !appCall) return [];
    const cached = this.nestedCache.get(appTools.serverId);
    if (cached && Date.now() - cached.at < 5 * 60_000) return cached.tools;
    try {
      const listed = await this.deps.executeTool(appTools, {}, intent.text);
      const phone = findPhoneApp(parseUpsyApps(String(listed.result ?? "")));
      if (!phone) return [];
      const detailed = await this.deps.executeTool(appTools, { app: phone.id }, intent.text);
      const tools = parseNestedTools(String(detailed.result ?? "")).map((t) => ({
        serverId: appTools.serverId,
        serverName: `${appTools.serverName} · ${phone.name}`,
        tool: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        destructive: nestedDestructive(t.name),
        nested: { app: phone.id, appName: phone.name, via: "app_call" },
      }));
      if (tools.length) this.nestedCache.set(appTools.serverId, { at: Date.now(), tools });
      return tools;
    } catch { return []; }
  }

  async run(intent: DispatchIntent): Promise<Record<string, unknown>> {
    const gen = this.generation;
    this.emit(intent, "heard", `Heard: “${intent.text}”`);
    const apiKey = await this.deps.apiKey();
    const nested = await this.expandNestedPhone(intent);
    if (nested.length) {
      this.emit(intent, "waiting",
        `Found ${nested.length} phone tools inside Upsy — deciding in parallel.`);
    }
    let { verdict, byId } = await this.decideOnce(intent, apiKey, 64, nested);
    // A key exists but the Decisions call failed: retry smaller, then
    // minimal. Deterministic failures (403 access, 404 model, 429 quota)
    // skip retries — repeating them only delays the plain answer/rescue.
    // Never blame the key.
    const deterministic = [403, 404, 429].includes(verdict.failure?.status ?? 0);
    if (verdict.source !== "gemini-decision-2" && verdict.failure?.kind === "api"
      && intent.source !== "demo" && !deterministic) {
      this.emit(intent, "waiting",
        `Decision 2 call failed (${verdict.failure.message}); retrying with a smaller shortlist.`);
      ({ verdict, byId } = await this.decideOnce(intent, apiKey, 24, nested));
      if (verdict.source !== "gemini-decision-2" && verdict.failure?.kind === "api"
        && ![403, 404, 429].includes(verdict.failure.status ?? 0)) {
        ({ verdict, byId } = await this.decideOnce(intent, apiKey, 12, nested));
      }
    }
    if (gen !== this.generation) {
      this.emit(intent, "cancelled", "Action was stopped before finishing.");
      return { cancelled: true };
    }
    const action = verdict.action;
    const plannedLabel = byId.get(action)?.tool.replaceAll("_", " ")
      ?? action.replace(/^internal_/, "").replaceAll("_", " ");

    // Decision 2 unavailable: never guess-execute. Demo is the labelled
    // exception (local matcher, safe only). Only a genuinely missing key
    // may ask for one; an API failure is said plainly as a brain problem.
    if (verdict.source !== "gemini-decision-2" && intent.source !== "demo") {
      if (verdict.failure?.kind === "no-key") {
        this.queued.push(intent);
        this.emit(intent, "queued",
          "Needs your AI key to decide safely — nothing ran yet.",
          "I heard you, but I need your AI key to decide safely, so I did not run anything yet.");
        return { queued: true };
      }
      // Read-only rescue (screenshot 2026-12-21 21:42): a vague phone
      // request ("use Upsy and use my phone") must not dead-end when
      // the Decisions API is unreachable. phone_status only — never a
      // guessed tap/type/send. Destructive verbs get no rescue.
      const statusTool = nested.find((c) => c.tool === "phone_status" && !c.destructive);
      const riskyVerb = /\b(send|reply|type|delete|remove|pay|buy|post|submit|tap|click|swipe|open|call|message)\b/i
        .test(intent.text);
      if (statusTool && !riskyVerb && gen === this.generation) {
        this.emit(intent, "tool_started",
          `Decision 2 failed (${verdict.failure?.message ?? "unknown"}); checking phone status read-only via Upsy.`,
          "My decision brain is unreachable, so I checked your phone read-only through Upsy.");
        const result = await this.deps.executeTool(statusTool,
          { app: statusTool.nested!.app, tool: "phone_status", arguments: {} }, intent.text);
        if (gen !== this.generation) return { cancelled: true };
        const summary = String(result.result ?? result.error ?? "Phone answered.").slice(0, 300);
        this.emit(intent, result.error ? "blocked" : "done",
          `Phone status via Upsy: ${summary} (Decision 2 error: ${verdict.failure?.message ?? "unknown"})`,
          result.error
            ? (/paused/i.test(summary)
              ? "Phone control is paused on your phone. Unpause it there, then tell me again."
              : "I could not reach your phone either. Nothing was changed.")
            : "Your phone is connected through Upsy. Tell me what to do on it.");
        return result.error ? { error: String(result.error) } : { result: summary, rescued: true };
      }
      const quota = verdict.failure?.status === 429;
      this.emit(intent, "blocked",
        `Decision 2 failed (${verdict.failure?.message ?? "unknown"}) — nothing ran. Your AI key is saved; this is not a key problem.`,
        quota
          ? "My decision brain hit its free limit for now, so nothing ran yet. Please try again in a little while."
          : "I heard you, but my decision brain hit a problem, so nothing ran yet. Please say it once more.");
      return { error: "decision-2-failed" };
    }
    this.emit(intent, "decided", `Planned: ${plannedLabel}.`);
    if (action === "do_nothing" || action === "wait") {
      this.emit(intent, "waiting", action === "wait" ? "Waiting for more details." : "No action needed.",
        action === "wait" ? "Tell me a little more and I will do it." : undefined);
      return { waiting: true };
    }
    if (action === "ask_confirm") {
      this.emit(intent, "needs_confirm", "Waiting for your yes before acting.",
        `Just to be safe: ${intent.text} — should I go ahead?`);
      return { needs_confirmation: true };
    }
    if (action.startsWith("internal_")) {
      this.emit(intent, "tool_started", `Working on: ${plannedLabel}`);
      const result = await this.deps.executeInternal(action, intent);
      if (gen !== this.generation) return { cancelled: true };
      const msg = String(result.result ?? result.message ?? result.error ?? "Done.");
      this.emit(intent,
        result.needs_confirmation ? "needs_confirm" : result.error ? "blocked" : "done",
        `${plannedLabel}: ${msg}`, msg);
      return result;
    }
    const candidate = byId.get(action);
    if (!candidate) {
      this.emit(intent, "blocked", "No matching connector found — nothing ran.",
        "I could not match that to a connector yet. Connect one in Settings and try again.");
      return { error: "no candidate" };
    }
    const execute = async (): Promise<Record<string, unknown>> => {
      this.emit(intent, "tool_started",
        `Running ${candidate.tool.replaceAll("_", " ")} on ${candidate.serverName}`,
        `Working on it — ${candidate.tool.replaceAll("_", " ")}.`);
      const result = await this.deps.executeTool(
        candidate,
        candidate.nested
          ? { app: candidate.nested.app, tool: candidate.tool, arguments: intent.args ?? {} }
          : intent.args ?? {},
        intent.text);
      if (gen !== this.generation) {
        this.emit(intent, "cancelled", "Action was stopped before finishing.");
        return { cancelled: true };
      }
      if (result.needs_confirmation) {
        this.emit(intent, "needs_confirm",
          `Waiting for your yes: ${candidate.tool.replaceAll("_", " ")} on ${candidate.serverName}`,
          String(result.message ?? "Should I go ahead?"));
      } else if (result.error) {
        this.emit(intent, "blocked", `${candidate.tool.replaceAll("_", " ")}: ${String(result.error)}`,
          String(result.error));
      } else {
        this.emit(intent, "done",
          `${candidate.serverName} · ${candidate.tool.replaceAll("_", " ")}: ${String(result.result ?? "Done.").slice(0, 300)}`,
          "Done.");
      }
      return result;
    };
    // Read-only tools run in parallel; writes serialize per target connector.
    if (candidate.destructive) {
      const key = candidate.serverId;
      const prior = this.writeChains.get(key) ?? Promise.resolve();
      const next = prior.then(execute, execute);
      this.writeChains.set(key, next.catch(() => undefined));
      return next;
    }
    return execute();
  }
}
