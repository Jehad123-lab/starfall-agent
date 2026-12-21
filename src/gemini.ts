// Direct browser calls to Google with the user's own key (BYOK).
// One free key powers Gemini Live 1 (voice agent) and Decision 2
// (fast safety gate). The key is only ever sent to
// generativelanguage.googleapis.com and is never logged.
import { decide, type DecideRequest, type DecideResponse } from "../server/decide.ts";
import { fetchWithTimeout } from "./connecting.ts";

export type { DecideRequest, DecideResponse };
export { decide };

const GOOGLE = "https://generativelanguage.googleapis.com/v1beta";

/** Harmless key check: list one model. Never logs the key. */
export async function testGeminiKey(apiKey: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetchWithTimeout(`${GOOGLE}/models?pageSize=1`, {
      headers: { "x-goog-api-key": apiKey },
    }, 8_000);
    if (res.ok) {
      return { ok: true, message: "Key works. Voice and smart actions are ready." };
    }
    if (res.status === 400 || res.status === 403) {
      return { ok: false, message: "Google did not accept that key. Check that you copied the whole key." };
    }
    return { ok: false, message: `Google answered HTTP ${res.status}. Try again in a moment.` };
  } catch {
    return { ok: false, message: "Could not reach Google. Check your connection and try again." };
  }
}

export interface ToolCandidate {
  serverId: string;
  serverName: string;
  tool: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/**
 * No-key demo only: keyword-match a typed/spoken goal against paired tools.
 * Clearly labelled demo in the UI — with a key, Gemini Live does this
 * properly through function calling. Returns null when nothing matches;
 * never invents a tool.
 */
export function matchToolLocally(goal: string, tools: ToolCandidate[]): ToolCandidate | null {
  const words = goal.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const scored = tools.map((t) => {
    const hay = `${t.tool} ${t.description}`.toLowerCase();
    return { t, score: words.filter((w) => hay.includes(w)).length };
  }).sort((a, b) => b.score - a.score);
  return scored[0] && scored[0].score > 0 ? scored[0].t : null;
}
