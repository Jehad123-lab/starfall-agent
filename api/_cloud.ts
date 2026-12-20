// Starfall 24/7 cloud automation store — private Vercel Blob database.
//
// Why Blob: Vercel tooling here exposes Blob provisioning only (no Neon /
// Upstash marketplace install tool), so automation records live as JSON
// documents in the private "starfall-memory" Blob store under
// automation/<vault>.json. Same $0 Hobby tier, server-side executor
// reads them even when the PWA/phone is closed.
//
// Security: opt-in per user. MCP tokens/headers and the optional BYOK
// cloud key vault are AES-GCM encrypted at rest with a key derived
// from AUTH_SECRET; plain values exist only in function memory during
// a run, never logged, never returned by any API.
import { del, get, list, put } from "@vercel/blob";
import { readSession, sha256Hex } from "./_auth.js";

export interface CloudSchedule {
  id: string; title: string; actionText: string;
  kind: "time" | "event";
  recurrence: "once" | "daily" | "weekdays" | "weekly" | "monthly";
  time: string; days: number[]; onceAt: number | null; timezone: string;
  enabled: boolean; trusted: boolean; cloud: boolean;
  nextRunAt: number | null; lastRunAt: number | null;
  eventServerId: string; eventTool: string; eventCondition: string;
  pollMinutes: number; deleted?: boolean; updatedAt: number;
}
export interface CloudServer {
  id: string; name: string; url: string;
  tokenEnc?: string; headersEnc?: string;
  scopes: string[]; paused: boolean;
  tools: { name: string; description: string; scope: string; allowed: boolean }[];
}
export interface CloudProfile {
  authHash: string;
  enabled: boolean;
  pauseAll: boolean;
  timezone: string;
  schedules: CloudSchedule[];
  servers: CloudServer[];
  pushSubscription: unknown | null;
  byokEnc: string | null;
  history: { at: number; scheduleId: string; status: string; note: string }[];
  runs: Record<string, string>;
  confirmQueue: { id: string; scheduleId: string; actionText: string; at: number }[];
  updatedAt: number;
}

export const VAULT_RE = /^[a-f0-9]{32,64}$/;

export async function resolveVault(req: Request): Promise<{ vault: string; auth: string } | null> {
  const url = new URL(req.url);
  if (url.searchParams.get("mode") === "github") {
    const user = await readSession(req);
    if (!user) return null;
    return {
      vault: (await sha256Hex(`starfall-vault:github:${user.sub}`)).slice(0, 40),
      auth: await sha256Hex(`starfall-auth:github:${user.sub}`),
    };
  }
  const vault = url.searchParams.get("vault") ?? "";
  const auth = req.headers.get("x-starfall-auth") ?? "";
  if (!VAULT_RE.test(vault) || auth.length < 32 || auth.length > 200) return null;
  return { vault, auth };
}

async function aesKey(): Promise<CryptoKey> {
  const secret = process.env.AUTH_SECRET || "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`starfall-cloud:${secret}`));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}
const b64 = (bytes: Uint8Array) => {
  // Chunked: spreading a large ciphertext into fromCharCode overflows the stack.
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export async function encryptSecret(plain: string): Promise<string> {
  if (!process.env.AUTH_SECRET) throw new Error("AUTH_SECRET not configured");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, await aesKey(), new TextEncoder().encode(plain));
  return `${b64(iv)}.${b64(new Uint8Array(cipher))}`;
}
export async function decryptSecret(stored: string | undefined | null): Promise<string> {
  if (!stored) return "";
  try {
    const [iv, data] = stored.split(".");
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unb64(iv) }, await aesKey(), unb64(data));
    return new TextDecoder().decode(plain);
  } catch { return ""; }
}

export async function readProfile(vault: string): Promise<CloudProfile | null> {
  try {
    const result = await get(`automation/${vault}.json`, { access: "private" });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    return JSON.parse(await new Response(result.stream).text()) as CloudProfile;
  } catch { return null; }
}
export async function writeProfile(vault: string, profile: CloudProfile): Promise<void> {
  profile.updatedAt = Date.now();
  profile.history = profile.history.slice(-100);
  await put(`automation/${vault}.json`, JSON.stringify(profile), {
    access: "private", allowOverwrite: true, addRandomSuffix: false,
    contentType: "application/json", cacheControlMaxAge: 0,
  });
}
export async function deleteProfile(vault: string): Promise<void> {
  await del(`automation/${vault}.json`);
}
export async function listProfiles(): Promise<{ vault: string; profile: CloudProfile }[]> {
  const { blobs } = await list({ prefix: "automation/", limit: 1000 });
  const out: { vault: string; profile: CloudProfile }[] = [];
  for (const blob of blobs) {
    const vault = blob.pathname.replace("automation/", "").replace(".json", "");
    const profile = await readProfile(vault);
    if (profile) out.push({ vault, profile });
  }
  return out;
}
export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
