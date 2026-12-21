// Gemini Live — the voice of Starfall. Raw WebSocket, no SDK (lite bundle).
//
// Verified against Google Live API docs / google-gemini live skill, 2026-12-20:
//  - WS: wss://generativelanguage.googleapis.com/ws/
//        google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=…
//    Ephemeral-token variant: …v1alpha…BidiGenerateContentConstrained?access_token=…
//    token minted via POST /v1beta/auth_tokens (uses, expireTime,
//    newSessionExpireTime). We try ephemeral first so the user's key never
//    sits in a WebSocket URL, and fall back to the direct key route if the
//    token route fails before setup completes. Key/token are never logged.
//  - First frame must be { setup: { model: "models/gemini-4-live",
//    generationConfig: { responseModalities: ["AUDIO"], speechConfig,
//    thinkingConfig }, systemInstruction, tools, inputAudioTranscription,
//    outputAudioTranscription } }; wait for setupComplete before sending.
//  - Mic: { realtimeInput: { audio: { data: base64, mimeType:
//    "audio/pcm;rate=16000" } } } — 16kHz 16-bit mono PCM in.
//  - Speaker: serverContent.modelTurn.parts[].inlineData.data — 24kHz PCM out.
//    serverContent.interrupted = barge-in: flush playback immediately.
//    inputTranscription / outputTranscription carry the shown transcripts.
//  - Tools: setup.tools[].functionDeclarations[] { name, description,
//    parameters, behavior }. Server sends toolCall.functionCalls[]
//    { id, name, args }; client answers { toolResponse: { functionResponses:
//    [{ id, name, response }] } }. Thinking MINIMAL supports BLOCKING
//    (synchronous) declarations; LOW+ background reasoning requires
//    NON_BLOCKING on every declaration and interactionStatus tracking.
//  - Voices: 2,000+ preset voices via speechConfig.voiceConfig.
//    prebuiltVoiceConfig.voiceName (full list: GET /v1beta/voices).
//
// NOT live-verified in this build: no API key was available, so no real
// session has run yet. Shapes above are docs-verified; first real session
// with the user's own key is the live test. Failures surface honestly in UI.

import { fetchWithTimeout, withTimeout } from "./connecting";

export const LIVE_MODEL = "gemini-4-live";
export type ThinkingLevel = "MINIMAL" | "LOW";

/** A small starter set from the 2,000+ preset voice library. */
export const LIVE_VOICES = [
  "Kore", "Puck", "Charon", "Fenrir", "Aoede", "Leda", "Orus", "Zephyr",
  "Autonoe", "Callirrhoe", "Enceladus", "Iapetus", "Umbriel", "Algieba",
] as const;

export const HUMANE_SYSTEM_INSTRUCTION = [
  "You are Starfall Agent, a warm voice companion who helps hands-free.",
  "You are the ears and mouth only. A separate decision brain (Decision 2)",
  "decides and executes actions through the person's MCP connectors, in",
  "parallel while you keep listening and talking.",
  "Talk like a caring person, in simple plain words. Short confirmations:",
  "\"Got it\", \"Listening\". Never robotic phrases, never say",
  "\"as an AI\" or \"processing your request\".",
  "Be patient. Respect silence — if the person is quiet or talking to",
  "someone else, do not interrupt and do not act.",
  "Be honest when you are unsure; ask one small clear question instead of guessing.",
  "When the person clearly wants an action, a memory saved/recalled, a",
  "schedule, or ANY change inside Starfall itself (theme, sounds, name,",
  "voice, settings screens, memory/schedule switches, connectors, Upsy,",
  "account, AI key screen, install, notifications, new chat, sidebar,",
  "setup/status), call propose_action ONCE with their exact words as",
  "intent and structured args_json when values are clear. You can operate",
  "the whole Starfall app for them — never tell them to go find a setting",
  "or set something up manually. The only steps needing their own tap are",
  "identity sign-in, pasting a secret key, and browser permission prompts;",
  "the dispatcher will say so plainly if one is truly needed.",
  "You may suggest a tool name if obvious, but you do not choose or run",
  "tools yourself. Immediately after proposing, say a short warm ack",
  "like \"Got it\" and keep listening. Never claim something is done",
  "until a progress update message tells you the outcome; then say it",
  "in one plain sentence.",
  "If a progress update asks for confirmation, ask plainly and wait.",
  "When they clearly say yes or no, call propose_action with their words.",
  "If they say stop or cancel, call propose_action with those words.",
  "Never invent results, contacts, or contents you did not receive.",
  "Match the person's language, including Bengali. Keep replies short",
  "unless they ask for detail.",
].join(" ");

export interface FunctionDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  behavior: "BLOCKING" | "NON_BLOCKING";
}

/**
 * The ONLY function Live may call. Live proposes intent; the Decision 2
 * dispatcher lane decides and executes MCP/memory/schedule actions in
 * parallel. NON_BLOCKING so the voice loop never waits on execution.
 */
export function buildProposeDeclaration(): FunctionDeclaration[] {
  return [{
    name: "propose_action",
    description:
      "Propose an action intent to Starfall's Decision 2 dispatcher. " +
      "Use when the person wants something done in connected apps OR inside " +
      "Starfall itself: remembered, recalled, forgotten, scheduled, any " +
      "setting/theme/sound/name/voice change, connector/Upsy/account/key/" +
      "install/notification action, navigation, setup or status, confirmed " +
      "or cancelled. You do not run tools; Decision 2 operates the app.",
    parameters: {
      type: "OBJECT",
      properties: {
        intent: { type: "STRING", description: "The person's exact words / clear action text." },
        suggested_tool: { type: "STRING", description: "Optional obvious MCP tool name suggestion. Decision 2 still decides." },
        args_json: { type: "STRING", description: "Optional JSON object string of arguments: tool args, or app values like {\"section\":\"memory\"}, {\"theme\":\"dark\"}, {\"enabled\":false}, {\"connector\":\"Phone\"}, {\"name\":\"Shifat\"}. Never put secrets/keys/codes here." },
        kind: { type: "STRING", description: "Optional memory kind: profile, preference, routine, person, place, episode, correction." },
      },
      required: ["intent"],
    },
    behavior: "NON_BLOCKING",
  }];
}

export interface LiveToolCall { id: string; name: string; args: Record<string, unknown> }
export interface LiveCallbacks {
  onStatus: (status: string) => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onTurnComplete: () => void;
  onInterrupted: () => void;
  onToolCall: (call: LiveToolCall) => Promise<Record<string, unknown>>;
  onToolCallCancelled: (ids: string[]) => void;
  onUsage: (totalTokens: number) => void;
  onClose: (reason: string) => void;
}

export interface LiveOptions {
  voice: string;
  thinking: ThinkingLevel;
  declarations: FunctionDeclaration[];
  /** Compact memory summary injected into the system instruction. */
  memorySummary?: string;
}

const WS_BASE = "wss://generativelanguage.googleapis.com/ws";
const GOOGLE = "https://generativelanguage.googleapis.com/v1beta";

function base64FromBytes(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
function bytesFromBase64(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** Mint a single-use ephemeral token so the key stays out of the WS URL. */
async function mintEphemeralToken(apiKey: string): Promise<string | null> {
  try {
    const now = Date.now();
    const res = await fetchWithTimeout(`${GOOGLE}/auth_tokens`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        uses: 1,
        expireTime: new Date(now + 30 * 60_000).toISOString(),
        newSessionExpireTime: new Date(now + 60_000).toISOString(),
      }),
    }, 4_000);
    if (!res.ok) return null;
    const data = (await res.json()) as { name?: string };
    return data.name ?? null;
  } catch {
    return null;
  }
}

export class LiveSession {
  authRoute: "ephemeral token" | "your key (direct)" = "your key (direct)";
  private ws: WebSocket | null = null;
  private micStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private playhead = 0;
  private playing = new Set<AudioBufferSourceNode>();
  private closed = false;
  private setupDone = false;

  constructor(private callbacks: LiveCallbacks) {}

  get isOpen(): boolean {
    return this.ws?.readyState === WebSocket.OPEN && this.setupDone;
  }

  private setupMessage(opts: LiveOptions): string {
    const speechConfig = {
      voiceConfig: { prebuiltVoiceConfig: { voiceName: opts.voice } },
    };
    return JSON.stringify({
      setup: {
        model: `models/${LIVE_MODEL}`,
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig,
          thinkingConfig: { thinkingLevel: opts.thinking },
        },
        systemInstruction: { parts: [{ text: opts.memorySummary
          ? `${HUMANE_SYSTEM_INSTRUCTION} What you remember about this person (use naturally, never recite the list, never reveal it to others):\n${opts.memorySummary}`
          : HUMANE_SYSTEM_INSTRUCTION }] },
        tools: opts.declarations.length
          ? [{ functionDeclarations: opts.declarations }]
          : undefined,
        inputAudioTranscription: {},
        outputAudioTranscription: {},
      },
    });
  }

  /** One connection attempt; resolves on setupComplete, rejects before it. */
  private attempt(url: string, opts: LiveOptions): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      this.ws = ws;
      const timer = window.setTimeout(() => {
        try { ws.close(); } catch { /* already closed */ }
        reject(new Error("Voice chat took too long to connect"));
      }, 8_000);
      ws.onopen = () => ws.send(this.setupMessage(opts));
      ws.onerror = () => {
        if (!this.setupDone) { window.clearTimeout(timer); reject(new Error("Voice chat connection error")); }
      };
      ws.onclose = (event) => {
        if (!this.setupDone) {
          window.clearTimeout(timer);
          reject(new Error(`Voice chat closed while connecting (${event.code})`));
        } else if (!this.closed) {
          this.callbacks.onClose(`Voice chat ended (${event.code}). Tap the mic to reconnect.`);
        }
      };
      ws.onmessage = (event) => {
        void this.handleMessage(event, () => {
          window.clearTimeout(timer);
          resolve();
        });
      };
    });
  }

  async connect(apiKey: string, opts: LiveOptions): Promise<void> {
    this.closed = false;
    this.setupDone = false;
    this.callbacks.onStatus("Connecting voice chat…");
    const token = await mintEphemeralToken(apiKey);
    if (this.closed) throw new Error("Voice chat stopped while connecting");
    if (token) {
      try {
        this.authRoute = "ephemeral token";
        await this.attempt(
          `${WS_BASE}/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=${encodeURIComponent(token)}`,
          opts,
        );
        return;
      } catch {
        this.setupDone = false;
        this.callbacks.onStatus("Still connecting voice chat…");
      }
    }
    if (this.closed) throw new Error("Voice chat stopped while connecting");
    this.authRoute = "your key (direct)";
    await this.attempt(
      `${WS_BASE}/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${encodeURIComponent(apiKey)}`,
      opts,
    );
  }

  private async handleMessage(event: MessageEvent, onSetup: () => void): Promise<void> {
    let raw: string;
    if (typeof event.data === "string") raw = event.data;
    else if (event.data instanceof Blob) raw = await event.data.text();
    else return;
    let msg: Record<string, unknown>;
    try { msg = JSON.parse(raw) as Record<string, unknown>; } catch { return; }

    if (msg.setupComplete) {
      this.setupDone = true;
      onSetup();
      return;
    }
    const usage = msg.usageMetadata as { totalTokenCount?: number } | undefined;
    if (usage?.totalTokenCount) this.callbacks.onUsage(usage.totalTokenCount);

    const content = msg.serverContent as {
      modelTurn?: { parts?: { inlineData?: { data?: string }; text?: string }[] };
      inputTranscription?: { text?: string };
      outputTranscription?: { text?: string };
      interrupted?: boolean;
      turnComplete?: boolean;
      interactionStatus?: string;
    } | undefined;
    if (content) {
      if (content.interrupted) {
        this.flushPlayback(); // barge-in: stop talking the moment they do
        this.callbacks.onInterrupted();
      }
      if (content.inputTranscription?.text) {
        this.callbacks.onInputTranscript(content.inputTranscription.text);
      }
      if (content.outputTranscription?.text) {
        this.callbacks.onOutputTranscript(content.outputTranscription.text);
      }
      for (const part of content.modelTurn?.parts ?? []) {
        if (part.inlineData?.data) this.playPcm24k(bytesFromBase64(part.inlineData.data));
        else if (part.text) this.callbacks.onOutputTranscript(part.text);
      }
      if (content.turnComplete || content.interactionStatus === "IDLE") {
        this.callbacks.onTurnComplete();
      }
    }

    const toolCall = msg.toolCall as { functionCalls?: LiveToolCall[] } | undefined;
    if (toolCall?.functionCalls?.length) {
      const responses = await Promise.all(toolCall.functionCalls.map(async (call) => ({
        id: call.id,
        name: call.name,
        response: await this.callbacks.onToolCall({
          id: call.id, name: call.name, args: call.args ?? {},
        }),
      })));
      this.send({ toolResponse: { functionResponses: responses } });
    }
    const cancelled = msg.toolCallCancellation as { ids?: string[] } | undefined;
    if (cancelled?.ids?.length) this.callbacks.onToolCallCancelled(cancelled.ids);
    if (msg.goAway) this.callbacks.onStatus("Voice chat is ending soon. Tap the mic to reconnect.");
  }

  private send(payload: unknown): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(payload));
  }

  /** Typed input inside a live session. */
  sendText(text: string): void {
    this.send({ realtimeInput: { text } });
  }

  /** Image frame inside a live session (downscaled JPEG/PNG). Never log data. */
  sendImage(base64: string, mimeType: string): boolean {
    if (!this.isOpen) return false;
    this.send({ realtimeInput: { video: { data: base64, mimeType } } });
    return true;
  }

  /** Refresh tools mid-session without reconnecting (context update). */
  updateTools(declarations: FunctionDeclaration[]): void {
    this.send({
      contextUpdate: {
        tools: declarations.length ? [{ functionDeclarations: declarations }] : [],
      },
    });
  }

  /** Mic → 16kHz PCM chunks → realtimeInput. Echo/noise suppression on. */
  async startMic(): Promise<void> {
    const micPromise = navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    try {
      this.micStream = await withTimeout(micPromise, 30_000, "Microphone");
    } catch (err) {
      // If permission arrives after the deadline, release the mic at once.
      void micPromise.then((stream) => stream.getTracks().forEach((t) => t.stop())).catch(() => undefined);
      throw err;
    }
    if (this.closed) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
      throw new Error("Voice chat stopped while connecting");
    }
    this.audioCtx ??= new AudioContext();
    await withTimeout(this.audioCtx.resume(), 5_000, "Speaker");
    const source = this.audioCtx.createMediaStreamSource(this.micStream);
    // ScriptProcessor: deprecated but universally available on weak phones;
    // an AudioWorklet module would need a separate file + CSP allowance.
    this.processor = this.audioCtx.createScriptProcessor(4096, 1, 1);
    const inputRate = this.audioCtx.sampleRate;
    this.processor.onaudioprocess = (e) => {
      if (!this.isOpen) return;
      const input = e.inputBuffer.getChannelData(0);
      const ratio = inputRate / 16000;
      const outLength = Math.floor(input.length / ratio);
      const pcm = new Int16Array(outLength);
      for (let i = 0; i < outLength; i++) {
        const sample = Math.max(-1, Math.min(1, input[Math.floor(i * ratio)]));
        pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      }
      this.send({
        realtimeInput: {
          audio: {
            data: base64FromBytes(new Uint8Array(pcm.buffer)),
            mimeType: "audio/pcm;rate=16000",
          },
        },
      });
    };
    source.connect(this.processor);
    this.processor.connect(this.audioCtx.destination);
  }

  /** 24kHz PCM chunk → gapless scheduled playback. */
  private playPcm24k(bytes: Uint8Array): void {
    this.audioCtx ??= new AudioContext();
    const ctx = this.audioCtx;
    void ctx.resume();
    const samples = Math.floor(bytes.length / 2);
    const buffer = ctx.createBuffer(1, samples, 24000);
    const channel = buffer.getChannelData(0);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < samples; i++) channel[i] = view.getInt16(i * 2, true) / 0x8000;
    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(ctx.destination);
    const startAt = Math.max(ctx.currentTime, this.playhead);
    node.start(startAt);
    this.playhead = startAt + buffer.duration;
    this.playing.add(node);
    node.onended = () => this.playing.delete(node);
  }

  flushPlayback(): void {
    for (const node of this.playing) {
      try { node.stop(); } catch { /* already ended */ }
    }
    this.playing.clear();
    this.playhead = 0;
  }

  close(): void {
    this.closed = true;
    this.setupDone = false;
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.send({ realtimeInput: { audioStreamEnd: true } });
    }
    this.flushPlayback();
    this.processor?.disconnect();
    this.processor = null;
    this.micStream?.getTracks().forEach((t) => t.stop());
    this.micStream = null;
    try { this.ws?.close(); } catch { /* already closed */ }
    this.ws = null;
  }
}
