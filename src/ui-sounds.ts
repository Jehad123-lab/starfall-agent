/**
 * Subtle, zero-asset UI sounds synthesized via WebAudio.
 *
 * Design rules:
 * - Lazy AudioContext created/resumed only after a real user gesture.
 * - Soft sine/triangle envelopes with smooth attack/release (no DC clicks).
 * - Very low peak gain (strictly <= 0.08).
 * - Respects:
 *   1. Persisted user toggle ("starfall-ui-sounds", default ON).
 *   2. prefers-reduced-motion: reduce (mutes UI sounds).
 *   3. document.hidden (no background audio).
 *   4. Never plays before first interaction.
 *   5. Skips UI sounds while voice listening to avoid mic feedback (except talkStop).
 * - Per-sound cooldown + global minimum gap throttle rapid repeats.
 */

export type UiSoundName =
  | "talkStart"
  | "talkStop"
  | "send"
  | "panelOpen"
  | "panelClose"
  | "success"
  | "error"
  | "chipAdd"
  | "chipRemove"
  | "navigate";

const STORAGE_KEY = "starfall-ui-sounds";
const GLOBAL_MIN_GAP_MS = 35;

const COOLDOWN_MS: Record<UiSoundName, number> = {
  talkStart: 180,
  talkStop: 180,
  send: 160,
  panelOpen: 140,
  panelClose: 140,
  success: 220,
  error: 220,
  chipAdd: 90,
  chipRemove: 90,
  navigate: 120,
};

let cachedEnabled: boolean | null = null;
let audioCtx: AudioContext | null = null;
let userInteracted = false;
let voiceListening = false;
let lastGlobalPlayAt = 0;
const lastPlayedAt: Partial<Record<UiSoundName, number>> = {};

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function getAudioContextCtor(): (typeof AudioContext) | null {
  if (typeof window === "undefined") return null;
  const win = window as Window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext ?? win.webkitAudioContext ?? null;
}

function ensureAudioContext(): AudioContext | null {
  if (!userInteracted || typeof window === "undefined") return null;
  if (!audioCtx) {
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function isSoundsEnabled(): boolean {
  if (cachedEnabled !== null) return cachedEnabled;
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    cachedEnabled = raw !== "off" && raw !== "false" && raw !== "0";
  } catch {
    cachedEnabled = true;
  }
  return cachedEnabled;
}

export function setSoundsEnabled(enabled: boolean): void {
  cachedEnabled = enabled;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    /* ignore storage quota / privacy mode errors */
  }
}

export function unlockUiSounds(): void {
  userInteracted = true;
  if (!isSoundsEnabled() || prefersReducedMotion()) return;
  ensureAudioContext();
}

export function setVoiceListening(listening: boolean): void {
  voiceListening = listening;
}

interface ToneSpec {
  type: OscillatorType;
  fromHz: number;
  toHz: number;
  gain: number;
  delay?: number;
  attack: number;
  duration: number;
}

function scheduleTone(ctx: AudioContext, now: number, spec: ToneSpec): void {
  const startAt = now + (spec.delay ?? 0);
  const stopAt = startAt + spec.duration;
  const peak = Math.min(spec.gain, 0.08);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = spec.type;
  osc.frequency.setValueAtTime(spec.fromHz, startAt);
  if (spec.toHz !== spec.fromHz) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, spec.toHz), stopAt);
  }

  // Smooth attack/release envelope avoids clicks on start and stop.
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.linearRampToValueAtTime(peak, startAt + Math.min(spec.attack, spec.duration * 0.45));
  gain.gain.exponentialRampToValueAtTime(0.0001, stopAt);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(stopAt + 0.02);
}

const SOUND_RECIPES: Record<UiSoundName, ToneSpec[]> = {
  // Gentle rising two-note warmth when voice begins.
  talkStart: [
    { type: "sine", fromHz: 420, toHz: 560, gain: 0.052, attack: 0.012, duration: 0.14 },
    { type: "sine", fromHz: 630, toHz: 660, gain: 0.024, delay: 0.05, attack: 0.014, duration: 0.11 },
  ],
  // Soft falling hush when voice stops (allowed while listening).
  talkStop: [
    { type: "sine", fromHz: 500, toHz: 330, gain: 0.048, attack: 0.01, duration: 0.13 },
  ],
  // Crisp, light upward breath for message send.
  send: [
    { type: "triangle", fromHz: 520, toHz: 740, gain: 0.036, attack: 0.008, duration: 0.09 },
    { type: "sine", fromHz: 740, toHz: 880, gain: 0.022, delay: 0.018, attack: 0.008, duration: 0.075 },
  ],
  // Soft airy rise for sidebar drawer open.
  panelOpen: [
    { type: "sine", fromHz: 250, toHz: 340, gain: 0.03, attack: 0.012, duration: 0.095 },
  ],
  // Soft airy tuck for sidebar drawer close.
  panelClose: [
    { type: "sine", fromHz: 330, toHz: 235, gain: 0.026, attack: 0.01, duration: 0.085 },
  ],
  // Warm subtle C5 -> E5 harmonic interval.
  success: [
    { type: "sine", fromHz: 523.25, toHz: 523.25, gain: 0.045, attack: 0.01, duration: 0.15 },
    { type: "sine", fromHz: 659.25, toHz: 659.25, gain: 0.04, delay: 0.065, attack: 0.012, duration: 0.18 },
  ],
  // Gentle low damped tone (never harsh).
  error: [
    { type: "triangle", fromHz: 240, toHz: 196, gain: 0.052, attack: 0.012, duration: 0.14 },
    { type: "sine", fromHz: 185, toHz: 170, gain: 0.028, delay: 0.075, attack: 0.012, duration: 0.11 },
  ],
  // Tiny bubble tap on attachment add.
  chipAdd: [
    { type: "sine", fromHz: 580, toHz: 720, gain: 0.026, attack: 0.006, duration: 0.055 },
  ],
  // Tiny soft tuck on attachment remove.
  chipRemove: [
    { type: "sine", fromHz: 470, toHz: 360, gain: 0.022, attack: 0.006, duration: 0.05 },
  ],
  // Ultra-subtle whisper tick on route/tab navigation.
  navigate: [
    { type: "sine", fromHz: 360, toHz: 400, gain: 0.018, attack: 0.006, duration: 0.045 },
  ],
};

export function playUiSound(name: UiSoundName): void {
  if (typeof window === "undefined") return;
  if (!isSoundsEnabled()) return;
  if (prefersReducedMotion()) return;
  if (typeof document !== "undefined" && document.hidden) return;
  if (voiceListening && name !== "talkStop") return;
  if (!userInteracted) return;

  const nowMs = Date.now();
  if (nowMs - lastGlobalPlayAt < GLOBAL_MIN_GAP_MS) return;
  const last = lastPlayedAt[name] ?? 0;
  if (nowMs - last < COOLDOWN_MS[name]) return;

  const ctx = ensureAudioContext();
  if (!ctx || ctx.state === "closed") return;

  lastGlobalPlayAt = nowMs;
  lastPlayedAt[name] = nowMs;

  try {
    const startTime = ctx.currentTime;
    const recipe = SOUND_RECIPES[name];
    for (const spec of recipe) {
      scheduleTone(ctx, startTime, spec);
    }
  } catch {
    /* WebAudio playback errors are non-fatal */
  }
}
