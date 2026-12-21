// PWA plumbing: service worker, install prompt, wake lock.
import { browserStorages, loadPendingOAuth, shouldDeferSwReload } from "./oauth-pending";

let liveSessionActive = false;

/** A deploy must never reload the page out from under a listening session. */
export function setLiveSessionActive(active: boolean): void {
  liveSessionActive = active;
}

export function registerServiceWorker(onUpdate: () => void): void {
  if (!("serviceWorker" in navigator) || import.meta.env.DEV) return;
  let reloading = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // Never reload mid sign-in: the OAuth code is single-use and its exchange
    // may be in flight. Navigation is network-first, so the next open still
    // gets the new bundle.
    let hasPending = false;
    try { hasPending = Boolean(loadPendingOAuth(browserStorages(), Date.now())); } catch { hasPending = false; }
    if (liveSessionActive) return;
    if (shouldDeferSwReload(window.location.search, hasPending)) return;
    // New deploy took control: reload once so nobody stays on a stale bundle.
    if (reloading || sessionStorage.getItem("starfall-sw-reloaded")) return;
    reloading = true;
    sessionStorage.setItem("starfall-sw-reloaded", "1");
    window.location.reload();
  });
  navigator.serviceWorker.register("/sw.js").then((reg) => {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") void reg.update().catch(() => {});
      });
      reg.addEventListener("updatefound", () => {
        const worker = reg.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "installed" && navigator.serviceWorker.controller) onUpdate();
        });
      });
    }).catch(() => { /* offline shell is best effort */ });
}

export interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches
  || (navigator as { standalone?: boolean }).standalone === true;

export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

/** Keep the screen awake while listening — browsers cannot hear with screen off. */
export async function acquireWakeLock(): Promise<{ release: () => void } | null> {
  try {
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    if (!nav.wakeLock) return null;
    const lock = await nav.wakeLock.request("screen");
    return { release: () => { void lock.release().catch(() => {}); } };
  } catch {
    return null;
  }
}
