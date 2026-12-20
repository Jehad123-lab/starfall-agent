// Vercel serverless endpoint: POST /api/decide
// GEMINI_API_KEY stays server-side only. Without it, local rules answer.
import { decide, type DecideRequest } from "../server/decide";

export default async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const body = (await req.json().catch(() => null)) as DecideRequest | null;
  if (!body || !Array.isArray(body.candidates)) {
    return Response.json({ error: "candidates[] required" }, { status: 400 });
  }
  const result = await decide(body, process.env.GEMINI_API_KEY);
  return Response.json(result);
}

export const config = { runtime: "edge" };
