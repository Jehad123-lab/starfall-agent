// Gemini key lives on Starfall's server per GitHub account
// (api/gemini.ts): Decision 2 runs server-side, Live voice gets a
// single-use ephemeral token minted server-side. The browser never
// holds the key once signed in. Guest device key is the only fallback.
import { decide as decideLocal, type DecideRequest, type DecideResponse } from "../server/decide.ts";
import { fetchWithTimeout } from "./connecting.ts";

export type { DecideRequest, DecideResponse };

/** Sentinel: key is on the server; decide there, send no key. */
export const SERVER_KEY = "server";

/**
 * Decision 2: server-side when the key is saved on the server (or no
 * client key), direct only for a guest device key.
 */
export async function decide(
  req: DecideRequest,
  apiKey?: string,
): Promise<DecideResponse> {
  if (apiKey && apiKey !== SERVER_KEY) return decideLocal(req, apiKey);
  try {
    const res = await fetchWithTimeout("/api/decide", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    }, 20_000);
    if (res.ok) return await res.json() as DecideResponse;
  } catch { /* fall through to local rules */ }
  return decideLocal(req, undefined);
}

/** Is a Gemini key saved on the server for this GitHub account? */
export async function serverKeyStatus(): Promise<{ saved: boolean; signedIn: boolean }> {
  try {
    const res = await fetch("/api/gemini", { credentials: "same-origin" });
    if (!res.ok) return { saved: false, signedIn: false };
    const data = await res.json() as { saved?: boolean; signedIn?: boolean };
    return { saved: Boolean(data.saved), signedIn: Boolean(data.signedIn) };
  } catch { return { saved: false, signedIn: false }; }
}

/** Save the key on the server (tested there, encrypted, never returned). */
export async function saveServerKey(key: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetch("/api/gemini", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    });
    const data = await res.json().catch(() => null) as
      { ok?: boolean; message?: string; error?: string } | null;
    return res.ok && data?.ok
      ? { ok: true, message: data.message ?? "Key works. Voice and smart actions are ready." }
      : { ok: false, message: data?.error ?? "Could not save the key on the server." };
  } catch { return { ok: false, message: "Could not reach Starfall server. Try again." }; }
}

export async function removeServerKey(): Promise<void> {
  await fetch("/api/gemini", { method: "DELETE", credentials: "same-origin" })
    .catch(() => undefined);
}

/** Single-use Live voice token minted on the server from the stored key. */
export async function fetchLiveToken(): Promise<string | null> {
  try {
    const res = await fetch("/api/gemini?action=live-token", {
      method: "POST", credentials: "same-origin",
    });
    if (!res.ok) return null;
    const data = await res.json() as { token?: string };
    return data.token ?? null;
  } catch { return null; }
}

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
