// Background Live guard — keep Gemini Live 1 listening when Starfall is
// on another tab or the browser is minimized, on phone and PC.
//
// How: mic capture runs in an AudioWorklet (audio rendering thread, not
// throttled main-thread timers), Live's voice plays through a real media
// element + Media Session (so the OS treats Starfall as playing media and
// shows lock-screen/notification controls), suspended audio auto-resumes,
// and the screen wake lock is reacquired whenever the page is visible.
//
// Honest limits: no web API can guarantee mic access with the screen off.
// The operating system or browser may still suspend or kill a background
// page (especially iOS), and closing the tab or browser always stops
// listening. Installed-PWA Chrome on Android and desktop Chrome/Edge are
// the strongest background paths.

export const BACKGROUND_LIVE_LIMITS =
  "Starfall keeps listening on another tab or minimized. Closing the tab " +
  "or browser stops it, and the operating system may still suspend a " +
  "background page on some phones.";

export function backgroundLiveStatus(
  hidden: boolean,
  active: boolean,
): string | null {
  if (!active) return null;
  return hidden ? "Listening in background…" : "Listening…";
}

export function shouldResumeBackgroundAudio(
  state: string,
  closed: boolean,
): boolean {
  return !closed && (state === "suspended" || state === "interrupted");
}

export function shouldReacquireWakeLock(
  hidden: boolean,
  active: boolean,
  closed: boolean,
): boolean {
  return active && !hidden && !closed;
}

/**
 * AudioWorklet processor source. Accumulates mic frames on the audio
 * thread and posts 4096-sample chunks to the main thread for PCM encoding.
 * Inline Blob module: no extra file, no build plugin, works in the PWA.
 */
export function micWorkletSource(): string {
  return `
class StarfallMic extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(4096);
    this.filled = 0;
  }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      let offset = 0;
      while (offset < channel.length) {
        const take = Math.min(channel.length - offset, 4096 - this.filled);
        this.buffer.set(channel.subarray(offset, offset + take), this.filled);
        this.filled += take;
        offset += take;
        if (this.filled === 4096) {
          const chunk = this.buffer;
          this.buffer = new Float32Array(4096);
          this.filled = 0;
          this.port.postMessage(chunk, [chunk.buffer]);
        }
      }
    }
    return true;
  }
}
registerProcessor("starfall-mic", StarfallMic);
`;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
  addEventListener?: (type: "release", listener: () => void) => void;
}

export interface BackgroundLiveGuardOptions {
  /** Resume AudioContext + media element playback. */
  onResume: () => void;
  /** Person paused/stopped from OS media controls. */
  onStop: () => void;
  /** Visibility changed while listening (for plain status copy). */
  onVisibility?: (hidden: boolean) => void;
}

/**
 * Owns Media Session, wake-lock reacquisition, and resume listeners for
 * one Live session. start() once the mic is open; stop() on close.
 */
export class BackgroundLiveGuard {
  private options: BackgroundLiveGuardOptions;
  private active = false;
  private wakeLock: WakeLockSentinelLike | null = null;
  private readonly onVisibilityChange = () => {
    this.options.onVisibility?.(document.hidden);
    if (!document.hidden) {
      this.options.onResume();
      void this.acquireWakeLock();
    }
  };
  private readonly onResumeEvent = () => {
    this.options.onResume();
    void this.acquireWakeLock();
  };

  constructor(options: BackgroundLiveGuardOptions) {
    this.options = options;
  }

  start(): void {
    if (this.active) return;
    this.active = true;
    document.addEventListener("visibilitychange", this.onVisibilityChange);
    window.addEventListener("pageshow", this.onResumeEvent);
    window.addEventListener("focus", this.onResumeEvent);
    window.addEventListener("online", this.onResumeEvent);
    this.setupMediaSession();
    void this.acquireWakeLock();
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;
    document.removeEventListener("visibilitychange", this.onVisibilityChange);
    window.removeEventListener("pageshow", this.onResumeEvent);
    window.removeEventListener("focus", this.onResumeEvent);
    window.removeEventListener("online", this.onResumeEvent);
    const lock = this.wakeLock;
    this.wakeLock = null;
    void lock?.release().catch(() => undefined);
    try {
      const session = navigator.mediaSession;
      if (session) {
        session.playbackState = "none";
        session.metadata = null;
        for (const action of ["play", "pause", "stop"] as const) {
          try { session.setActionHandler(action, null); } catch { /* unsupported */ }
        }
      }
    } catch { /* Media Session is best effort */ }
  }

  private setupMediaSession(): void {
    try {
      const session = navigator.mediaSession;
      if (!session) return;
      if (typeof MediaMetadata !== "undefined") {
        session.metadata = new MediaMetadata({
          title: "Starfall is listening",
          artist: "Starfall Agent",
          artwork: [
            { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
            { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          ],
        });
      }
      session.playbackState = "playing";
      const handlers: Record<string, () => void> = {
        play: () => this.options.onResume(),
        pause: () => this.options.onStop(),
        stop: () => this.options.onStop(),
      };
      for (const [action, handler] of Object.entries(handlers)) {
        try {
          session.setActionHandler(action as MediaSessionAction, handler);
        } catch { /* action unsupported on this browser */ }
      }
    } catch { /* Media Session is best effort */ }
  }

  private async acquireWakeLock(): Promise<void> {
    if (!shouldReacquireWakeLock(document.hidden, this.active, false)) return;
    if (this.wakeLock) return;
    try {
      const nav = navigator as Navigator & {
        wakeLock?: { request: (type: "screen") => Promise<WakeLockSentinelLike> };
      };
      if (!nav.wakeLock) return;
      const lock = await nav.wakeLock.request("screen");
      if (!this.active) {
        void lock.release().catch(() => undefined);
        return;
      }
      this.wakeLock = lock;
      // The OS releases the lock when the page hides; reacquire on return
      // so a visible listening page never falls asleep mid-conversation.
      lock.addEventListener?.("release", () => {
        if (this.wakeLock === lock) this.wakeLock = null;
        void this.acquireWakeLock();
      });
    } catch { /* wake lock is best effort; background audio carries on */ }
  }
}
