import type { CSSProperties, ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { shadeTokens } from "../theme";

const MORPH_EASE_IN = [0.22, 1, 0.36, 1] as const;
const MORPH_EASE_OUT = [0.4, 0, 1, 1] as const;
const MORPH_IN_S = shadeTokens.Time["2x"] / 1000;
const MORPH_OUT_S = shadeTokens.Time.Subtle[1] / 1000;

export interface MorphIconProps {
  /** Unique key identifying the current icon state; changing it triggers a morph. */
  iconKey: string | number;
  /** Fixed square slot size in CSS px so parent layout never shifts. */
  size: number;
  /** Peak blur radius in px paired with opacity during enter/exit. */
  blur?: number;
  /** Subtle rotation angle in degrees during enter/exit. */
  rotate?: number;
  /** Optional class name for the fixed slot wrapper. */
  className?: string;
  /** Optional inline style overrides for the fixed slot wrapper. */
  style?: CSSProperties;
  children: ReactNode;
}

/**
 * Fixed-size icon slot that morphs between icon states using transform + blur-paired opacity.
 * Parent dimensions never change; reduced-motion swaps instantaneously with zero filters.
 */
export function MorphIcon({
  iconKey,
  size,
  blur = 5,
  rotate = 14,
  className,
  style,
  children,
}: MorphIconProps) {
  const reducedMotion = useReducedMotion();

  const slotStyle: CSSProperties = {
    position: "relative",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flex: "none",
    width: size,
    height: size,
    ...style,
  };

  const layerStyle: CSSProperties = {
    position: "absolute",
    inset: 0,
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    pointerEvents: "none",
  };

  if (reducedMotion) {
    return (
      <span className={className} style={slotStyle} aria-hidden="true">
        <span style={layerStyle}>{children}</span>
      </span>
    );
  }

  return (
    <span className={className} style={slotStyle} aria-hidden="true">
      <AnimatePresence mode="sync" initial={false}>
        <motion.span
          key={iconKey}
          style={layerStyle}
          initial={{ opacity: 0, scale: 0.55, rotate: -rotate, filter: `blur(${blur}px)` }}
          animate={{
            opacity: 1,
            scale: 1,
            rotate: 0,
            filter: "blur(0px)",
            transition: { duration: MORPH_IN_S, ease: MORPH_EASE_IN },
          }}
          exit={{
            opacity: 0,
            scale: 0.55,
            rotate,
            filter: `blur(${blur}px)`,
            transition: { duration: MORPH_OUT_S, ease: MORPH_EASE_OUT },
          }}
        >
          {children}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
