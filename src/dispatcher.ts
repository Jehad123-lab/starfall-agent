// Decision 2 dispatcher lane — the brain + connectors, in parallel to voice.
//
// Gemini 4 Live is ears + mouth only. When intent needs action, Live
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
import { decide, type DecideResponse } from "./gemini";
import type { ToolCandidate } from "./gemini";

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

export interface DispatchCandidate extends ToolCandidate { destructive: boolean }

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
  apiKey: () => string | undefined;
  candidates: () => DispatchCandidate[];
  contextText: () => string;
  executeTool: (c: DispatchCandidate, args: Record<string, unknown>, why: string) =>
    Promise<Record<string, unknown>>;
  executeInternal: (action: string, intent: DispatchIntent) =>
    Promise<Record<string, unknown>>;
  onEvent: (e: DispatchEvent) => void;
  onCycles: () => void;
}

const INTERNAL: Record<string, string> = {
  internal_remember: "Save a durable fact to memory (remember that, my name is, I prefer)",
  internal_recall: "Recall what Starfall remembers (what do you remember, do you remember)",
  internal_forget: "Forget a remembered fact (forget that)",
  internal_forget_everything: "Forget ALL memories (destructive, needs spoken confirm)",
  internal_schedule: "Create a time/day/date or event schedule or reminder",
  internal_schedules_list: "List schedules and next runs",
  internal_schedule_cancel: "Cancel or pause a schedule",
  internal_confirm: "Person confirms the pending risky action (yes, go ahead)",
  internal_cancel: "Person cancels the pending/current action (stop, cancel, never mind)",
  ask_confirm: "Intent is real but risky or unclear — ask the person to confirm first",
  wait: "Wait — not enough information yet, ask one small question or do nothing yet",
  do_nothing: "No action intended — conversation only",
};

export class Dispatcher {
  private generation = 0;
  private writeChains = new Map<string, Promise<unknown>>();
  private queued: DispatchIntent[] = [];

  constructor(private deps: DispatchDeps) {}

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

  async run(intent: DispatchIntent): Promise<Record<string, unknown>> {
    const gen = this.generation;
    this.emit(intent, "heard", `Heard: “${intent.text}”`);
    const tools = this.deps.candidates().slice(0, 200);
    const descriptions: Record<string, string> = { ...INTERNAL };
    const byId = new Map<string, DispatchCandidate>();
    tools.forEach((c, i) => {
      const id = `tool_${i}`;
      byId.set(id, c);
      descriptions[id] =
        `[${c.serverName}] ${c.tool.replaceAll("_", " ")} — ${c.description || c.tool}` +
        (c.destructive ? " (destructive: send/delete, needs confirm)" : "");
    });
    const candidateIds = Object.keys(descriptions);
    const catalog = tools.map((c) => `${c.serverName}/${c.tool}${c.destructive ? " (destructive)" : ""}`).join(", ");
    const verdict: DecideResponse = await decide({
      candidates: candidateIds,
      candidateDescriptions: descriptions,
      contextText: `${this.deps.contextText()}\nAvailable MCP tools: ${catalog || "none paired"}.` +
        (intent.suggestedTool ? `\nLive suggested tool: ${intent.suggestedTool} (suggestion only, you decide).` : ""),
      state: {
        gazeTarget: null, gazePoint: { x: 0.5, y: 0.5 }, dwellMs: 0, blink: "none",
        mouth: { open: 0, smile: 0, speaking: false },
        voice: { transcript: intent.text, isFinal: true, msSinceSpeechEnd: 0 },
        screen: { openApp: "starfall-dispatcher", scrollMode: false, recentActions: [] },
        trigger: `dispatch_${intent.source}`,
      },
    }, this.deps.apiKey());
    this.deps.onCycles();
    if (gen !== this.generation) {
      this.emit(intent, "cancelled", "Action was stopped before finishing.");
      return { cancelled: true };
    }
    const action = verdict.action;
    const plannedLabel = byId.get(action)?.tool.replaceAll("_", " ")
      ?? action.replace(/^internal_/, "").replaceAll("_", " ");
    this.emit(intent, "decided", `Planned: ${plannedLabel}.`);

    // Decision 2 unavailable: queue, never guess-execute. Demo is the
    // labelled exception (local matcher, safe only) handled by caller
    // marking source "demo".
    if (verdict.source !== "gemini-decision-2" && intent.source !== "demo") {
      this.queued.push(intent);
      this.emit(intent, "queued",
        "Needs your AI key to decide safely — nothing ran yet.",
        "I heard you, but I need your AI key to decide safely, so I did not run anything yet.");
      return { queued: true };
    }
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
      const msg = String(result.result ?? result.error ?? "Done.");
      this.emit(intent, result.error ? "blocked" : "done", `${plannedLabel}: ${msg}`, msg);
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
        candidate, intent.args ?? {}, intent.text);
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
