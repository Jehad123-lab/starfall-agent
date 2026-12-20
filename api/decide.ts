// Vercel serverless endpoint: POST /api/decide
// GEMINI_API_KEY stays server-side only. Without it, local rules answer.
import { decide, type DecideRequest } from "../server/decide";

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** decide() dereferences state.voice/mouth/screen/gazePoint unguarded. */
function validState(state: unknown): boolean {
  if (!isRecord(state)) return false;
  const voice = state.voice, mouth = state.mouth;
  const screen = state.screen, gaze = state.gazePoint;
  return isRecord(voice) && typeof voice.transcript === "string"
    && isRecord(mouth) && typeof mouth.open === "number"
    && isRecord(screen) && Array.isArray(screen.recentActions)
    && isRecord(gaze) && typeof gaze.x === "number" && typeof gaze.y === "number";
}

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const body = (await req.json().catch(() => null)) as DecideRequest | null;
  if (!body || !Array.isArray(body.candidates)) {
    return Response.json({ error: "candidates[] required" }, { status: 400 });
  }
  if (!validState(body.state)) {
    return Response.json({ error: "state{voice,mouth,screen,gazePoint} required" }, { status: 400 });
  }
  const result = await decide(body, process.env.GEMINI_API_KEY);
  return Response.json(result);
}

export const config = { runtime: "edge" };
