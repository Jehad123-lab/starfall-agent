/**
 * Starfall UI sound names mapped onto the exact Shade-DS sound codes
 * (src/services/soundService.ts, copied verbatim from Shade-DS
 * services/soundService.ts — recipes, shimmer, pre-render cache, typing
 * worker and unlock logic untouched).
 *
 * This wrapper only adds Starfall guards around Shade playSound():
 * persisted Sounds toggle, reduced-motion mute, hidden-tab silence,
 * no sound before first gesture, mic-feedback guard while listening,
 * and per-sound cooldowns so rapid state changes never stack.
 */
import { playSound, playTypingSound, setSoundEnabled, type SoundType } from "./services/soundService";

export type UiSoundName =
  | "talkStart" | "talkStop" | "send" | "panelOpen" | "panelClose"
  | "success" | "error" | "chipAdd" | "chipRemove" | "navigate";

const STORAGE_KEY = "starfall-ui-sounds";
const GLOBAL_MIN_GAP_MS = 35;

/** Shade-DS recipe per Starfall moment (calm, quiet, premium).
 *  Voice-button moments use only the soft low Shade recipes — whisper
 *  (breathy lowpass noise, no pitch) and press (dull low knock) — never
 *  the bright tick/release/droplet pings, so clicks never sound like a
 *  robotic high-pitch synth. Recipes themselves are exact Shade-DS. */
const SHADE_SOUND: Record<UiSoundName, { type: SoundType; intensity: number }> = {
  talkStart: { type: "whisper", intensity: 0.45 },
  talkStop: { type: "whisper", intensity: 0.35 },
  send: { type: "press", intensity: 0.4 },
  panelOpen: { type: "whisper", intensity: 0.8 },
  panelClose: { type: "whisper", intensity: 0.6 },
  success: { type: "success", intensity: 1 },
  error: { type: "press", intensity: 1 },
  chipAdd: { type: "tick", intensity: 0.8 },
  chipRemove: { type: "press", intensity: 0.7 },
  navigate: { type: "tick", intensity: 0.45 },
};

const COOLDOWN_MS: Record<UiSoundName, number> = {
  talkStart: 180, talkStop: 180, send: 160, panelOpen: 140, panelClose: 140,
  success: 220, error: 220, chipAdd: 90, chipRemove: 90, navigate: 120,
};

let cachedEnabled: boolean | null = null;
let userInteracted = false;
let voiceListening = false;
let lastGlobalPlayAt = 0;
const lastPlayedAt: Partial<Record<UiSoundName, number>> = {};

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && Boolean(window.matchMedia)
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function isSoundsEnabled(): boolean {
  if (cachedEnabled !== null) return cachedEnabled;
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    cachedEnabled = raw !== "off" && raw !== "false" && raw !== "0";
  } catch { cachedEnabled = true; }
  setSoundEnabled(cachedEnabled);
  return cachedEnabled;
}

export function setSoundsEnabled(enabled: boolean): void {
  cachedEnabled = enabled;
  setSoundEnabled(enabled);
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off"); } catch { /* ignore */ }
}

export function unlockUiSounds(): void {
  userInteracted = true;
  // Shade soundService unlocks its AudioContext on pointerdown/click itself.
  isSoundsEnabled();
}

export function setVoiceListening(listening: boolean): void { voiceListening = listening; }

export function playUiSound(name: UiSoundName): void {
  if (typeof window === "undefined" || !userInteracted) return;
  if (!isSoundsEnabled() || prefersReducedMotion()) return;
  if (typeof document !== "undefined" && document.hidden) return;
  if (voiceListening && name !== "talkStop") return;
  const nowMs = Date.now();
  if (nowMs - lastGlobalPlayAt < GLOBAL_MIN_GAP_MS) return;
  if (nowMs - (lastPlayedAt[name] ?? 0) < COOLDOWN_MS[name]) return;
  lastGlobalPlayAt = nowMs;
  lastPlayedAt[name] = nowMs;
  const { type, intensity } = SHADE_SOUND[name];
  void playSound(type, intensity);
}

/** Shade-DS exact typing sound (soundService playTypingSound + its worker
 *  throttle), with the same Starfall guards as every UI sound. */
export function playTypingUiSound(): void {
  if (typeof window === "undefined") return;
  userInteracted = true; // typing is itself a real user gesture
  if (!isSoundsEnabled() || prefersReducedMotion()) return;
  if (typeof document !== "undefined" && document.hidden) return;
  if (voiceListening) return;
  playTypingSound();
}
