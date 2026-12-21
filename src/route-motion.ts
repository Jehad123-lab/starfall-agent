/**
 * Motion capability checks — extracted from App.tsx (2026-12-21).
 * Page transition stays blur fade in/out only; reduced motion disables it.
 */
export function isReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function canUseViewTransition(): boolean {
  return typeof document !== "undefined"
    && typeof document.startViewTransition === "function"
    && !isReducedMotion();
}

