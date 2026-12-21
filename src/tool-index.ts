// Local compact tool index — ultra cost-efficient retrieval.
//
// Decision 2 accepts up to 255 choices, but billing is input-token
// based and every candidate card is input. Sending all MCP schemas
// (96 Upsy tools + ~60 internal actions) every turn would be slow and
// expensive, and Decision 2 still could not generate arguments.
// Instead: index every tool locally as a compact card (name, server,
// short description, argument names/types/required, destructive),
// retrieve only the relevant few for Decision 2 advice when ambiguity
// or risk warrants it, and keep full schemas local for the planner /
// Live native declarations. Local retrieval costs zero model tokens.
import { schemaSummary } from "./tool-args.ts";

export interface IndexedTool {
  serverId: string;
  serverName: string;
  tool: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  destructive?: boolean;
}

export interface ToolCard<T extends IndexedTool = IndexedTool> {
  tool: T;
  /** Compact one-line card sent to Decision 2 only when retrieved. */
  card: string;
  /** Local search text; never sent to a model. */
  haystack: string;
}

const SYNONYMS: Record<string, string[]> = {
  search: ["browser", "navigate", "google", "find", "look"],
  google: ["browser", "navigate", "search"],
  open: ["browser", "navigate", "read"],
  website: ["browser", "navigate"],
  page: ["browser", "navigate", "snapshot", "read"],
  files: ["files", "drive", "search", "list"],
  email: ["gmail", "threads", "message", "search"],
  mail: ["gmail", "threads", "message"],
  calendar: ["calendar", "events", "schedule"],
  phone: ["phone", "android", "tap", "click", "screen"],
  computer: ["computer", "files", "run", "command"],
  message: ["send", "slack", "telegram", "gmail"],
};

function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
}

export function buildToolIndex<T extends IndexedTool>(tools: T[]): ToolCard<T>[] {
  return tools.map((tool) => {
    const args = schemaSummary(tool.inputSchema, tool.tool);
    const card =
      `[${tool.serverName}] ${tool.tool} — ` +
      `${(tool.description || tool.tool).slice(0, 110)}; ${args}` +
      (tool.destructive ? " (destructive: needs confirm)" : "");
    return {
      tool,
      card,
      haystack: `${tool.serverName} ${tool.tool} ${tool.description ?? ""} ${args}`
        .toLowerCase(),
    };
  });
}

export function scoreToolCard(
  card: ToolCard,
  intent: string,
  suggestedTool?: string,
): number {
  const intentWords = new Set(words(intent));
  const expanded = new Set(intentWords);
  for (const w of intentWords) {
    for (const synonym of SYNONYMS[w] ?? []) expanded.add(synonym);
  }
  let score = 0;
  if (suggestedTool && card.tool.tool === suggestedTool) score += 100;
  if (intent.toLowerCase().includes(card.tool.tool.replaceAll("_", " "))) score += 20;
  for (const w of card.tool.tool.split("_")) {
    if (w.length > 2 && expanded.has(w)) score += 6;
  }
  for (const w of expanded) {
    if (card.haystack.includes(w)) score += intentWords.has(w) ? 2 : 1;
  }
  // Argument-name match is a strong executability signal: a tool whose
  // required url/query the person clearly supplied should win.
  const args = schemaSummary(card.tool.inputSchema, card.tool.tool).toLowerCase();
  if (args.includes("url") && /\b(https?:|www\.|[a-z0-9-]+\.(com|org|net|io|ai|dev|app))\b/.test(intent.toLowerCase())) {
    score += 8;
  }
  if (args.includes("query") && /\b(search|find|look up)\b/i.test(intent)) score += 4;
  return score;
}

/** Retrieve only the relevant candidate cards, best first. */
export function retrieveTools<T extends IndexedTool>(
  tools: T[],
  intent: string,
  limit: number,
  suggestedTool?: string,
): ToolCard<T>[] {
  return buildToolIndex(tools)
    .map((card, i) => ({ card, i, score: scoreToolCard(card, intent, suggestedTool) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, Math.max(0, limit))
    .map((x) => x.card);
}

/** Rough token estimate (chars/4), labelled as an estimate. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export interface CloudToolIndexCard {
  serverId: string;
  serverName: string;
  tool: string;
  description: string;
  /** Compact argument contract, e.g. "args: url:string (required)". */
  args: string;
  destructive: boolean;
}

/**
 * Compact metadata for the per-GitHub-account cloud index. No URLs,
 * tokens, private endpoints or full schemas ever leave in the index;
 * the server re-sanitizes with a field whitelist before storing.
 */
export function buildCloudToolIndex<T extends IndexedTool>(
  tools: T[], now = Date.now(),
): { updatedAt: number; cards: CloudToolIndexCard[] } {
  return {
    updatedAt: now,
    cards: tools.slice(0, 400).map((t) => ({
      serverId: t.serverId.slice(0, 80),
      serverName: t.serverName.slice(0, 80),
      tool: t.tool.slice(0, 120),
      description: (t.description ?? "").slice(0, 160),
      args: schemaSummary(t.inputSchema, t.tool).slice(0, 240),
      destructive: Boolean(t.destructive),
    })),
  };
}
