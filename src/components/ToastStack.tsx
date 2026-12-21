import { AnimatePresence, motion } from "framer-motion";
import { appearTransition, departTransition, gentleSpring } from "../motion";
import { shadeTokens } from "../theme";
import type { ToastItem } from "../toasts";
import { Button } from "./core/Button";

/**
 * Stacked temporary popups, bottom center (Shifat 2026-12-21 18:55).
 * Homepage status (Listening/Connecting/Working) is the same stack
 * (19:03, corrected 19:13): one sticky popup on the Hello homepage
 * only, never chat/Settings, pinned nearest the composer while the
 * state lasts. Never eye-catchy: muted Surface 3, Content 2, no icon, no
 * status color, no shadow, no sound. Motion is appear/departure only
 * (easeOutBack in, easeInBack out, Theme.tsx Time tokens) — no fade,
 * no blur; that pair belongs to page transitions only. Plain notices
 * never block taps (pointer-events none in CSS); only an actionable
 * notice (Retry / Refresh) takes pointer events, and hovering or
 * focusing it pauses its dwell so the action cannot vanish mid-reach.
 */
export function ToastStack({
  toasts,
  aboveComposer,
  reducedMotion,
  onDismiss,
  onPause,
  onResume,
}: {
  toasts: ToastItem[];
  /** Home clears the sticky composer; Settings sits at the true bottom. */
  aboveComposer: boolean;
  reducedMotion: boolean;
  onDismiss: (id: number) => void;
  onPause: (id: number) => void;
  onResume: (id: number) => void;
}) {
  return (
    <div className={`toast-stack${aboveComposer ? " is-above-composer" : ""}`} aria-label="Notifications">
      <AnimatePresence initial={false}>
        {toasts.map((toast) => (
          <motion.div
            key={toast.id}
            layout="position"
            className={`toast${toast.actionLabel ? " has-action" : ""}`}
            role={toast.tone === "error" ? "alert" : "status"}
            aria-live={toast.tone === "error" ? "assertive" : "polite"}
            initial={reducedMotion ? false : { y: shadeTokens.Space.S, scale: 0.98 }}
            animate={{ y: 0, scale: 1, transition: appearTransition }}
            exit={reducedMotion ? { y: 0, scale: 1 } : { y: shadeTokens.Space.S, scale: 0.98, transition: departTransition }}
            onMouseEnter={toast.actionLabel ? () => onPause(toast.id) : undefined}
            onMouseLeave={toast.actionLabel ? () => onResume(toast.id) : undefined}
            onFocus={toast.actionLabel ? () => onPause(toast.id) : undefined}
            onBlur={toast.actionLabel ? () => onResume(toast.id) : undefined}
          >
            <span className="toast-text">{toast.text}</span>
            {toast.actionLabel && toast.onAction && (
              <Button
                transition={gentleSpring}
                type="button"
                variant="tertiary"
                size="M"
                customRadius={shadeTokens.Radius.L - shadeTokens.Space.XS}
                customColor="var(--shade-base-content-1)"
                className="toast-action"
                onClick={() => {
                  const run = toast.onAction;
                  onDismiss(toast.id);
                  run?.();
                }}
              >
                {toast.actionLabel}
              </Button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}
