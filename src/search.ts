// Starfall global search — one box for everything the person owns here:
// memories, reminders, paired tools and the app's own pages. Local and
// deterministic (no model call, works offline on a weak phone), ranked
// so exact words beat fuzzy ones. Deleted memories and tools the person
// disallowed are never indexed: search must not resurrect what they
// removed or switched off.
import { MEMORY_KINDS, visibleRecords, type MemoryRecord, type ScheduleRecord } from "./memory";
import type { McpServerConfig } from "./mcp";

export type SearchType = "memory" | "schedule" | "tool" | "page";

export interface SearchItem {
  id: string;
  type: SearchType;
  title: string;
  subtitle: string;
  keywords: string;
}

export interface SearchResult extends SearchItem { score: number }

export const SEARCH_PAGES: SearchItem[] = [
  { id: "page:talk", type: "page", title: "Talk", subtitle: "Speak or type to Starfall", keywords: "voice speak ask home" },
  { id: "page:memory", type: "page", title: "Memory", subtitle: "What Starfall remembers", keywords: "remember facts forget profile" },
  { id: "page:schedules", type: "page", title: "Schedules", subtitle: "Reminders and routines", keywords: "reminder routine alarm clock time" },
  { id: "page:connectors", type: "page", title: "Connectors", subtitle: "Paired hands and tools", keywords: "mcp phone computer pair hands tools" },
  { id: "page:activity", type: "page", title: "Activity", subtitle: "What Starfall did", keywords: "history log done actions" },
  { id: "page:keys", type: "page", title: "Keys", subtitle: "Your free Gemini key", keywords: "api key byok gemini" },
  { id: "page:settings", type: "page", title: "Settings", subtitle: "Appearance and preferences", keywords: "theme dark light appearance" },
];

export function buildSearchIndex(input: {
  records?: MemoryRecord[];
  schedules?: ScheduleRecord[];
  servers?: McpServerConfig[];
  pages?: SearchItem[];
}): SearchItem[] {
  const items: SearchItem[] = [...(input.pages ?? SEARCH_PAGES)];
  for (const r of visibleRecords(input.records ?? [])) {
    const kind = MEMORY_KINDS.find((k) => k.id === r.kind)?.label ?? r.kind;
    items.push({
      id: `memory:${r.id}`, type: "memory", title: r.text,
      subtitle: kind, keywords: `${r.kind} ${kind}`,
    });
  }
  for (const s of input.schedules ?? []) {
    if (s.deleted) continue;
    items.push({
      id: `schedule:${s.id}`, type: "schedule", title: s.title,
      subtitle: s.kind === "event" ? `When ${s.eventCondition}` : `${s.recurrence} ${s.time}${s.enabled ? "" : " · paused"}`,
      keywords: `${s.actionText} ${s.recurrence} reminder routine`,
    });
  }
  for (const server of input.servers ?? []) {
    if (server.paused) continue;
    for (const tool of server.tools ?? []) {
      if (!tool.allowed) continue;
      items.push({
        id: `tool:${server.id}:${tool.name}`, type: "tool",
        title: tool.name.replaceAll("_", " "),
        subtitle: `${server.name} · ${tool.scope}`,
        keywords: `${tool.name} ${tool.description} ${server.name}`,
      });
    }
  }
  return items;
}

const tokens = (text: string): string[] =>
  text.toLowerCase().split(/[^a-z0-9\u0980-\u09FF]+/).filter(Boolean);

/** Typo tolerance without a fuzzy library: query chars in order. */
function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (const ch of haystack) if (ch === needle[i]) i++;
  return i >= needle.length;
}

function scoreItem(item: SearchItem, queryTokens: string[], phrase: string): number {
  const title = item.title.toLowerCase();
  const hay = `${title} ${item.subtitle.toLowerCase()} ${item.keywords.toLowerCase()}`;
  const hayTokens = new Set(tokens(hay));
  let score = 0;
  if (title === phrase) score += 100;
  else if (title.startsWith(phrase)) score += 60;
  else if (title.includes(phrase)) score += 40;
  for (const q of queryTokens) {
    if (hayTokens.has(q)) score += 25;
    else if ([...hayTokens].some((t) => t.startsWith(q))) score += 15;
    else if (hay.includes(q)) score += 8;
    else if (q.length >= 3 && [...hayTokens].some((t) => isSubsequence(q, t))) score += 4;
    else return 0; // every query word must land somewhere
  }
  // The person's own data outranks app chrome at equal relevance.
  score += item.type === "memory" ? 6 : item.type === "schedule" ? 5 : item.type === "tool" ? 3 : 0;
  return score;
}

/**
 * Ranked results for one query. Empty query returns the pages (the
 * command-palette home state) instead of dumping private data.
 */
export function searchStarfall(index: SearchItem[], query: string, limit = 20): SearchResult[] {
  const phrase = query.trim().toLowerCase();
  if (!phrase) {
    return index.filter((i) => i.type === "page")
      .map((i) => ({ ...i, score: 0 })).slice(0, limit);
  }
  const queryTokens = tokens(phrase);
  if (!queryTokens.length) return [];
  return index
    .map((item) => ({ ...item, score: scoreItem(item, queryTokens, phrase) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, limit);
}
