/**
 * Shared UI primitives — extracted from App.tsx (modular DX refactor
 * 2026-12-21); markup, classes and motion identical.
 * AccordionBody: height only, fully opaque (blur/fade = page transition only).
 */
import type { ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import Accordion from "./core/Accordion";
import { accordionCloseTransition, accordionOpenTransition } from "../motion";
import { isReducedMotion } from "../route-motion";

// Smooth accordion body — height only (Shifat 2026-12-21): content stays
// fully opaque and static while the clip grows/shrinks. No opacity, no
// blur, no masked y-slide, no animateLayout crossfade — blur/fade belongs
// to the page transition only. Height (never scale) = zero distortion.
export function AccordionBody({ open, className = "settings-disclosure-body", children }: {
  open: boolean;
  className?: string;
  children: ReactNode;
}) {
  const reduced = isReducedMotion();
  return (
    <AnimatePresence initial={false}>
      {open && (
        <motion.div
          key="content"
          initial={reduced ? false : { height: 0 }}
          animate={{ height: "auto", transition: accordionOpenTransition }}
          exit={{ height: 0, transition: accordionCloseTransition }}
          transition={reduced ? { duration: 0 } : undefined}
          style={{ overflow: "hidden" }}
        >
          <div className={className}>
            {children}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// Nested connector disclosure ("More options" / actions) — literal Shade-DS
// Accordion (src/components/core/Accordion.tsx), replacing native <details>
// whose instant open/close popped inside the accordion.
export function MoreDisclosure({ label, bodyClassName = "more-body", children }: {
  label: string;
  bodyClassName?: string;
  children: ReactNode;
}) {
  return (
    <Accordion title={label}>
      <div className={bodyClassName}>{children}</div>
    </Accordion>
  );
}

export function LabelSlot({ active, candidates }: { active: string; candidates: string[] }) {
  return (
    <span className="label-slot">
      {candidates.map((text) => (
        <span key={text} className={text === active ? undefined : "is-ghost"} aria-hidden={text !== active || undefined}>
          {text}
        </span>
      ))}
    </span>
  );
}

export function SwitchRow({
  label,
  description,
  checked,
  stateText,
  disabled,
  onToggle,
}: {
  label: string;
  description?: string;
  checked: boolean;
  stateText?: string;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className="switch-row"
      disabled={disabled}
      onClick={onToggle}
    >
      <span className="switch-copy">
        <span className="switch-label">{label}</span>
        {description && <span className="switch-desc">{description}</span>}
      </span>
      <span className="switch-meta">
        {stateText && <span className="switch-state">{stateText}</span>}
        <span className={`switch-track ${checked ? "is-on" : ""}`} aria-hidden="true">
          <span className="switch-thumb" />
        </span>
      </span>
    </button>
  );
}
