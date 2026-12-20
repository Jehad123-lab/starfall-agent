// Decision 2 dispatcher lane — the brain + hands, in parallel to voice.
//
// Gemini 4 Live is ears + mouth only. When intent needs action, Live
// emits ONE propose_action (intent in the person's words + args_json
// filled from the tool schemas it was given). This lane runs async while
// Live keeps listening/talking:
//   intent → Decision 2 choice/noul/score over candidate actions
//          (descriptions carry each tool's required args)
//          → fill + validate args against inputSchema (ask, never guess)
//          → act now / park pending confirm / ask for missing input / wait
//          → executor calls MCP functions (pods, memory, scheduling)
//          → progress events stream back for Live to speak briefly.
// Safety, intentional on every lane (intent-core):
//   - Only clearly read-only tools auto-run; unknown/mutating park a
//     pending intent and a spoken yes executes it exactly once.
//   - safeToProceed < 0.6 (cloud parity) or low Decision confidence
//     parks pending too, even for read tools.
//   - ask_confirm stores the pending intent — yes actually runs it,
//     no/expiry clears it, double-yes cannot double-execute.
//   - Cancel aborts the in-flight MCP call (AbortSignal), clears
//     pending/queued, and ignores late results.
// If Decision 2 is unavailable, intent is queued, nothing executes.
// Demo mode is the one labelled exception: local matcher, read-only
// auto-runs, mutating still confirms.
import { decide, type DecideResponse } from "./gemini";
import type { ToolCandidate } from "./gemini";
import {
  classifyTool, fillToolArgs, schemaSummary,
  SAFE_TO_PROCEED_MIN, CONFIDENCE_MIN, PENDING_TTL_MS,
} from "./intent-core";

export interface DispatchIntent {
  /** Person's words / action text. */
  text: string;
  /** Optional tool name Live suggests; Decision 2 still decides. */
  suggestedTool?: string;
  args?: Record<string, unknown>;
  kind?: string;
  source: "live" | "typed" | "demo" | "schedule" | "event";
  heardAt: number;
  /** Standing pre-confirmation (trusted schedule routine). */
  trusted?: boolean;
}

export interface DispatchCandidate extends ToolCandidate { destructive: boolean }

export type DispatchStage =
  | "heard" | "decided" | "tool_started" | "done" | "queued"
  | "needs_confirm" | "needs_input" | "blocked" | "cancelled" | "waiting";

export interface DispatchEvent {
  stage: DispatchStage;
  message: string;
  /** ms since heardAt, for the latency trail in the activity feed. */
  latencyMs: number;
  speak?: string;
}

export interface ExecuteOpts { signal?: AbortSignal; confirmed?: boolean }

export interface DispatchDeps {
  apiKey: () => string | undefined;
  candidates: () => DispatchCandidate[];
  contextText: () => string;
  executeTool: (c: DispatchCandidate, args: Record<string, unknown>, why: string, opts?: ExecuteOpts) =>
    Promise<Record<string, unknown>>;
  executeInternal: (action: string, intent: DispatchIntent, opts?: ExecuteOpts) =>
    Promise<Record<string, unknown>>;
  onEvent: (e: DispatchEvent) => void;
  onCycles: () => void;
  /** Injectable for tests; defaults to the real Decision 2 client. */
  decideFn?: typeof decide;
  now?: () => number;
}

/** A parked action waiting for the person's yes (or missing input). */
export interface PendingIntent {
  intent: DispatchIntent;
  /** Chosen tool, when known. Absent = re-decide once on yes. */
  candidate?: DispatchCandidate;
  /** Chosen internal action, when known. */
  internalAction?: string;
  args: Record<string, unknown>;
  missing: string[];
  reason: string;
  expiresAt: number;
}

const INTERNAL: Record<string, string> = {
  internal_remember: "Save a durable fact to memory (remember that, my name is, I prefer)",
  internal_recall: "Recall what Starfall remembers (what do you remember, do you remember)",
  internal_forget: "Forget a remembered fact (forget that) — confirms first unless one clear match",
  internal_forget_everything: "Forget ALL memories (destructive, needs spoken confirm)",
  internal_schedule: "Create a time/day/date or event schedule or reminder",
  internal_schedules_list: "List schedules and next runs",
  internal_schedule_cancel: "Cancel or pause a schedule",
  internal_confirm: "Person confirms the pending risky action (yes, go ahead)",
  internal_cancel: "Person cancels the pending/current action (stop, cancel, never mind, no)",
  ask_confirm: "Intent is real but risky or unclear — ask the person to confirm first",
  wait: "Wait — not enough information yet, ask one small question or do nothing yet",
  do_nothing: "No action intended — conversation only",
};

const YES_RE = /^(yes|yeah|yep|confirm|go ahead|do it|ok go|haan|ha)\b/i;
const NO_RE = /^(no|nope|cancel|stop|never mind|don'?t|na)\b/i;

export class Dispatcher {
  private generation = 0;
  private writeChains = new Map<string, Promise<unknown>>();
  private queued: DispatchIntent[] = [];
  private pending: PendingIntent | null = null;
  private inFlight = new Set<AbortController>();
  private confirming = false;

  constructor(private deps: DispatchDeps) {}

  get queuedCount(): number { return this.queued.length; }
  get pendingIntent(): PendingIntent | null {
    if (this.pending && this.now() > this.pending.expiresAt) this.pending = null;
    return this.pending;
  }
  private now(): number { return this.deps.now?.() ?? Date.now(); }

  /** Voice interrupt / stop: abort in-flight, clear pending + queued. */
  cancelAll(reason = "Cancelled — nothing else will run."): void {
    this.generation += 1;
    const had = this.queued.length;
    this.queued = [];
    this.pending = null;
    for (const c of this.inFlight) c.abort();
    this.inFlight.clear();
    this.deps.onEvent({
      stage: "cancelled", latencyMs: 0,
      message: `Dispatcher cancelled (${had} queued dropped, in-flight aborted). ${reason}`,
      speak: "Okay, stopped.",
    });
  }

  /** Person said no to the parked action. */
  rejectPending(): Record<string, unknown> {
    const had = this.pendingIntent;
    this.pending = null;
    if (had) {
      this.emit(had.intent, "cancelled", "Pending action rejected — nothing ran.", "Okay, I will not do that.");
    }
    return { result: had ? "Okay, cancelled." : "Nothing is waiting right now." };
  }

  /**
   * Person said yes: execute the parked intent exactly once. The pending
   * slot is cleared before execution, so a second yes finds nothing.
   */
  async confirmPending(): Promise<Record<string, unknown>> {
    const pending = this.pending;
    if (!pending) return { result: "Nothing is waiting for a yes right now." };
    this.pending = null;
    if (this.now() > pending.expiresAt) {
      this.emit(pending.intent, "cancelled", "Pending confirm expired — nothing ran.",
        "That waited too long, so I did not run it. Say it again if you still want it.");
      return { result: "That confirm expired, so nothing ran. Say it again if you still want it." };
    }
    if (this.confirming) return { result: "Already working on that yes." };
    this.confirming = true;
    try {
      if (pending.candidate) {
        return await this.executeCandidate(pending.intent, pending.candidate, pending.args, true);
      }
      if (pending.internalAction) {
        return await this.executeInternalAction(pending.intent, pending.internalAction, true);
      }
      // ask_confirm with no identifiable tool: re-decide once, confirmed.
      return await this.run(pending.intent, true);
    } finally {
      this.confirming = false;
    }
  }

  private emit(intent: DispatchIntent, stage: DispatchStage, message: string, speak?: string) {
    this.deps.onEvent({ stage, message, speak, latencyMs: Date.now() - intent.heardAt });
  }

  private park(pending: Omit<PendingIntent, "expiresAt">): void {
    this.pending = { ...pending, expiresAt: this.now() + PENDING_TTL_MS };
  }

  /** Fire-and-forget from Live: returns instantly, work runs in parallel. */
  dispatch(intent: DispatchIntent): void {
    void this.run(intent).catch((err) => {
      if ((err as { name?: string })?.name === "AbortError") return;
      this.emit(intent, "blocked",
        `Dispatcher error: ${err instanceof Error ? err.message : "unknown"}`,
        "That hit a problem. Nothing else was touched.");
    });
  }

  async run(intent: DispatchIntent, confirmed = false): Promise<Record<string, unknown>> {
    // A plain yes/no answers the parked action directly — no re-deciding,
    // no chance for the brain to pick something else with the person's yes.
    const pending = this.pendingIntent;
    if (pending && !confirmed) {
      if (NO_RE.test(intent.text.trim())) return this.rejectPending();
      if (YES_RE.test(intent.text.trim()) && !pending.missing.length) {
        return this.confirmPending();
      }
      if (YES_RE.test(intent.text.trim()) && pending.missing.length) {
        const ask = `I still need ${pending.missing.join(", ")} first — tell me that and I will do it.`;
        this.emit(intent, "needs_input", ask, ask);
        return { needs_input: true, missing: pending.missing, message: ask };
      }
      if (pending.missing.length && pending.candidate) {
        // The reply is the missing value (e.g. the message text).
        const filled = { ...pending.args };
        for (const key of pending.missing) {
          if (!(key in filled)) { filled[key] = intent.text.trim(); break; }
        }
        const check = fillToolArgs(pending.candidate.inputSchema, filled, intent.text);
        this.pending = null;
        if (!check.ok) {
          this.park({ ...pending, args: check.args, missing: check.missing.length ? check.missing : pending.missing });
          const ask = `I still need ${check.missing.join(", ") || "a valid value"} for ${pending.candidate.tool.replaceAll("_", " ")}.`;
          this.emit(intent, "needs_input", ask, ask);
          return { needs_input: true, missing: check.missing };
        }
        if (this.needsConfirm(pending.candidate, intent)) {
          this.park({ intent: pending.intent, candidate: pending.candidate, args: check.args, missing: [], reason: "mutating tool" });
          const ask = `Just to be safe: ${pending.intent.text} — should I go ahead?`;
          this.emit(intent, "needs_confirm", `Confirm needed: ${pending.candidate.tool}`, ask);
          return { needs_confirmation: true, message: ask };
        }
        return this.executeCandidate(pending.intent, pending.candidate, check.args, false);
      }
    }

    const gen = this.generation;
    this.emit(intent, "heard", `Heard intent: “${intent.text}” (${intent.source})`);
    const tools = this.deps.candidates().slice(0, 200).map((c) => {
      // Re-classify every time: stored tools may predate the scope fix.
      const cls = classifyTool(c.tool, c.annotations);
      return { ...c, scope: cls.scope, readOnly: cls.readOnly,
        requiresConfirm: cls.requiresConfirm || c.requiresConfirm === true,
        destructive: c.destructive || cls.requiresConfirm };
    });
    const descriptions: Record<string, string> = { ...INTERNAL };
    const byId = new Map<string, DispatchCandidate>();
    tools.forEach((c, i) => {
      const id = `tool_${i}`;
      byId.set(id, c);
      descriptions[id] =
        `[${c.serverName}] ${c.tool.replaceAll("_", " ")} — ${c.description || c.tool}; ` +
        `${schemaSummary(c.inputSchema)}` +
        (c.requiresConfirm ? " (mutating: needs the person's yes)" : " (read-only)");
    });
    const candidateIds = Object.keys(descriptions);
    const catalog = tools.map((c) =>
      `${c.serverName}/${c.tool} ${schemaSummary(c.inputSchema)}${c.requiresConfirm ? " (confirm)" : ""}`).join(", ");
    const controller = new AbortController();
    this.inFlight.add(controller);
    let verdict: DecideResponse;
    try {
      verdict = await (this.deps.decideFn ?? decide)({
        candidates: candidateIds,
        candidateDescriptions: descriptions,
        contextText: `${this.deps.contextText()}\nAvailable MCP tools: ${catalog || "none paired"}.` +
          (intent.suggestedTool ? `\nLive suggested tool: ${intent.suggestedTool} (suggestion only, you decide).` : "") +
          (intent.args && Object.keys(intent.args).length
            ? `\nLive filled args: ${JSON.stringify(intent.args).slice(0, 500)}` : ""),
        state: {
          gazeTarget: null, gazePoint: { x: 0.5, y: 0.5 }, dwellMs: 0, blink: "none",
          mouth: { open: 0, smile: 0, speaking: false },
          voice: { transcript: intent.text, isFinal: true, msSinceSpeechEnd: 0 },
          screen: { openApp: "starfall-dispatcher", scrollMode: false, recentActions: [] },
          trigger: `dispatch_${intent.source}`,
        },
      }, this.deps.apiKey(), controller.signal);
    } finally {
      this.inFlight.delete(controller);
    }
    this.deps.onCycles();
    if (gen !== this.generation || controller.signal.aborted) {
      this.emit(intent, "cancelled", "Decision arrived after cancel — dropped.");
      return { cancelled: true };
    }
    const action = verdict.action;
    this.emit(intent, "decided",
      `Decision 2 (${verdict.source}) chose ${action} · intent ${(verdict.intentNow * 100).toFixed(0)}% · safe ${(verdict.safeToProceed * 100).toFixed(0)}% · confidence ${(verdict.confidence * 100).toFixed(0)}% · urgency ${verdict.urgency}`);

    // Decision 2 unavailable: queue, never guess-execute. Demo is the
    // labelled exception (local matcher, safe only).
    if (verdict.source !== "gemini-decision-2" && intent.source !== "demo") {
      this.queued.push(intent);
      this.emit(intent, "queued",
        "Decision 2 unavailable — intent queued, nothing executed. Add/check your free key, then say it again.",
        "I heard you, but my decision brain is offline, so I queued that and did not run anything.");
      return { queued: true };
    }
    if (action === "do_nothing" || action === "wait") {
      this.emit(intent, "waiting", `Decision 2: ${action} — no tool run.`,
        action === "wait" ? "Tell me a little more and I will do it." : undefined);
      return { waiting: true };
    }
    if (action === "internal_confirm") {
      if (this.pendingIntent) return this.confirmPending();
      // App-level pending (forget list / trust-gate bar) handles it.
      return this.executeInternalAction(intent, action, confirmed);
    }
    if (action === "internal_cancel") {
      this.pending = null;
      return this.executeInternalAction(intent, action, confirmed);
    }

    // Safe/confidence gate — parity with the cloud lane (safe < 0.6).
    const chosen = action.startsWith("tool_") ? byId.get(action) : undefined;
    // Demo read-only and forget (its own confirm gate) are exempt from the
    // safe gate; everything else matches the cloud lane exactly.
    const gateExempt = (intent.source === "demo" && chosen?.readOnly)
      || action === "internal_forget" || action === "internal_forget_everything";
    const unsafe = !confirmed && !intent.trusted && !gateExempt && (
      verdict.safeToProceed < SAFE_TO_PROCEED_MIN
      || (verdict.source === "gemini-decision-2" && verdict.confidence < CONFIDENCE_MIN));

    if (action === "ask_confirm" || unsafe) {
      // Park what would have run, so yes executes it — not a dead end.
      const candidate = action.startsWith("tool_")
        ? byId.get(action)
        : tools.find((c) => c.tool === intent.suggestedTool)
          ?? byId.get(Object.entries(verdict.probabilities ?? {})
            .filter(([id]) => id.startsWith("tool_"))
            .sort((a, b) => b[1] - a[1])[0]?.[0] ?? "");
      const internalAction = action.startsWith("internal_") ? action : undefined;
      if (candidate) {
        const filled = fillToolArgs(candidate.inputSchema, intent.args ?? {}, intent.text);
        if (!filled.ok) return this.askForInput(intent, candidate, filled.args, filled.missing, filled.errors);
        this.park({ intent, candidate, args: filled.args, missing: [],
          reason: action === "ask_confirm" ? "Decision 2 asked to confirm" : "safe/confidence gate" });
      } else {
        this.park({ intent, internalAction, args: intent.args ?? {}, missing: [],
          reason: action === "ask_confirm" ? "Decision 2 asked to confirm" : "safe/confidence gate" });
      }
      const ask = `Just to be safe: ${intent.text} — should I go ahead?`;
      this.emit(intent, "needs_confirm",
        `Confirm parked (${action}, safe ${(verdict.safeToProceed * 100).toFixed(0)}%, confidence ${(verdict.confidence * 100).toFixed(0)}%).`, ask);
      return { needs_confirmation: true, message: ask };
    }

    if (action.startsWith("internal_")) {
      return this.executeInternalAction(intent, action, confirmed);
    }
    const candidate = byId.get(action);
    if (!candidate) {
      this.emit(intent, "blocked", `Decision 2 chose unknown candidate ${action} — nothing ran.`,
        "I could not match that to a hand yet. Pair a pod below and try again.");
      return { error: "no candidate" };
    }
    const filled = fillToolArgs(candidate.inputSchema, intent.args ?? {}, intent.text);
    if (!filled.ok) {
      return this.askForInput(intent, candidate, filled.args, filled.missing, filled.errors);
    }
    if (!confirmed && this.needsConfirm(candidate, intent)) {
      this.park({ intent, candidate, args: filled.args, missing: [], reason: "mutating tool" });
      const ask = `Just to be safe: ${intent.text} — should I go ahead?`;
      this.emit(intent, "needs_confirm",
        `Confirm needed (mutating): ${candidate.serverName} ${candidate.tool}`, ask);
      return { needs_confirmation: true, message: ask };
    }
    return this.executeCandidate(intent, candidate, filled.args, confirmed);
  }

  private needsConfirm(candidate: DispatchCandidate, intent: DispatchIntent): boolean {
    if (intent.trusted) return false; // standing pre-confirmation
    const cls = classifyTool(candidate.tool, candidate.annotations);
    return cls.requiresConfirm || candidate.requiresConfirm === true;
  }

  private askForInput(
    intent: DispatchIntent, candidate: DispatchCandidate,
    args: Record<string, unknown>, missing: string[], errors: string[],
  ): Record<string, unknown> {
    this.park({ intent, candidate, args, missing, reason: "missing required args" });
    const need = missing.length ? missing.join(", ") : errors.join("; ");
    const ask = `I need ${need} to ${candidate.tool.replaceAll("_", " ")}. Tell me and I will do it — I will not guess.`;
    this.emit(intent, "needs_input",
      `Missing/invalid args for ${candidate.tool}: ${need}. Nothing executed.`, ask);
    return { needs_input: true, missing, errors, message: ask };
  }

  private async executeInternalAction(
    intent: DispatchIntent, action: string, confirmed: boolean,
  ): Promise<Record<string, unknown>> {
    const gen = this.generation;
    const controller = new AbortController();
    this.inFlight.add(controller);
    try {
      this.emit(intent, "tool_started", `Executor: ${action}`);
      const result = await this.deps.executeInternal(action, intent,
        { signal: controller.signal, confirmed });
      if (gen !== this.generation || controller.signal.aborted) return { cancelled: true };
      if (result.needs_confirmation) {
        this.emit(intent, "needs_confirm", `${action}: ${String(result.message ?? "Confirm?")}`,
          String(result.message ?? "Should I go ahead?"));
        return result;
      }
      const msg = String(result.result ?? result.error ?? "Done.");
      this.emit(intent, result.error ? "blocked" : "done", `${action}: ${msg}`, msg);
      return result;
    } finally {
      this.inFlight.delete(controller);
    }
  }

  private async executeCandidate(
    intent: DispatchIntent, candidate: DispatchCandidate,
    args: Record<string, unknown>, confirmed: boolean,
  ): Promise<Record<string, unknown>> {
    const execute = async (): Promise<Record<string, unknown>> => {
      const gen = this.generation;
      const controller = new AbortController();
      this.inFlight.add(controller);
      try {
        this.emit(intent, "tool_started",
          `Executor calling MCP ${candidate.serverName} · ${candidate.tool} ${JSON.stringify(args).slice(0, 200)}`,
          `Working on it — ${candidate.tool.replaceAll("_", " ")}.`);
        const result = await this.deps.executeTool(candidate, args, intent.text,
          { signal: controller.signal, confirmed });
        if (gen !== this.generation || controller.signal.aborted) {
          this.emit(intent, "cancelled", "Tool finished after cancel — result ignored.");
          return { cancelled: true };
        }
        if (result.needs_confirmation) {
          this.emit(intent, "needs_confirm",
            `Confirm needed: ${candidate.serverName} ${candidate.tool}`,
            String(result.message ?? "Should I go ahead?"));
        } else if (result.error) {
          this.emit(intent, "blocked", `${candidate.tool}: ${String(result.error)}`,
            String(result.error));
        } else {
          this.emit(intent, "done",
            `${candidate.serverName} · ${candidate.tool}: ${String(result.result ?? "Done.").slice(0, 300)}`,
            "Done.");
        }
        return result;
      } finally {
        this.inFlight.delete(controller);
      }
    };
    // Read-only tools run in parallel; mutating writes serialize per hand.
    if (candidate.requiresConfirm || candidate.destructive) {
      const key = candidate.serverId;
      const prior = this.writeChains.get(key) ?? Promise.resolve();
      const next = prior.then(execute, execute);
      this.writeChains.set(key, next.catch(() => undefined));
      return next;
    }
    return execute();
  }
}
