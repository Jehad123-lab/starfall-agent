import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button, type ButtonProps } from "./core/Button";
import { shadeTokens } from "../theme";

export interface MagneticWaterButtonProps extends ButtonProps {
  /** Fine-pointer proximity radius in CSS px around the stationary button center. */
  proximityRadius?: number;
  /** Maximum magnetic translation in CSS px. */
  maxOffset?: number;
  /** Total duration of the #09 feImage ripple displacement in ms. Defaults to 1400ms (snappy voice adaptation of original 5s/3s). */
  waveDurationMs?: number;
}

interface WaveState {
  key: number;
  x: number;
  y: number;
  discSize: number;
  uri: string;
}

const DEFAULT_PROXIMITY_RADIUS = 72;
const DEFAULT_MAX_OFFSET = 6;
// Snappy voice adaptation of Codrops #09 (original: 5s expand, 3s displacement scale -> 1400ms expand, 840ms displacement).
const DEFAULT_WAVE_DURATION_MS = 1400;
const RIPPLE_SCALE_RATIO = 3 / 5; // 840ms when waveDurationMs is 1400ms
const RIPPLE_EXPANSION_RATIO = 600 / 80; // 7.5x disc size, matching original 600px / 80px button
const RIPPLE_MAX_SCALE = 30;
const RIPPLE_MAP_SIZE = 128;
const SCALE_PULSE_DURATION_MS = shadeTokens.Time["4x"] + shadeTokens.Time["1x"] / 2; // 450ms (matches original 0.45s transition)
const SPRING_STIFFNESS = 320;
const SPRING_DAMPING = 24;
const SPRING_MAX_STEP = 0.008;
const LOCK_SCALE = { scale: 1, y: 0 } as const;

const easeOutQuad = (t: number): number => 1 - (1 - t) * (1 - t);

let cachedRippleDataUri: string | null = null;

/**
 * Generates and caches a 128px concentric sine-ring radial displacement map
 * (PNG data URI, R = x disp, G = y disp, neutral 128, radial fade + feathered rim alpha).
 * No external ripple.png asset required.
 */
function getRippleDataUri(): string | null {
  if (cachedRippleDataUri !== null) return cachedRippleDataUri || null;
  if (typeof document === "undefined") return null;

  try {
    const size = RIPPLE_MAP_SIZE;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      cachedRippleDataUri = "";
      return null;
    }

    const img = ctx.createImageData(size, size);
    const data = img.data;
    const half = (size - 1) / 2;
    const maxR = size / 2;

    for (let y = 0; y < size; y++) {
      const dy = y - half;
      for (let x = 0; x < size; x++) {
        const dx = x - half;
        const dist = Math.hypot(dx, dy);
        const r = dist / maxR;
        const i = (y * size + x) * 4;

        if (r >= 1) {
          data[i] = 128;
          data[i + 1] = 128;
          data[i + 2] = 128;
          data[i + 3] = 0;
          continue;
        }

        const ux = dist > 0 ? dx / dist : 0;
        const uy = dist > 0 ? dy / dist : 0;
        // 3 concentric sine cycles with smooth radial envelope fading to 0 at center and rim.
        const wave = Math.sin(r * Math.PI * 6);
        const envelope = Math.sin(Math.pow(r, 0.78) * Math.PI);
        const disp = wave * envelope;

        // Softly feather outer rim alpha for clean feComposite masking.
        const edgeT = r <= 0.82 ? 0 : Math.min(1, (r - 0.82) / 0.18);
        const edgeAlpha = 1 - edgeT * edgeT * (3 - 2 * edgeT);

        data[i] = Math.max(0, Math.min(255, Math.round(128 + ux * disp * 127)));
        data[i + 1] = Math.max(0, Math.min(255, Math.round(128 + uy * disp * 127)));
        data[i + 2] = 128;
        data[i + 3] = Math.round(edgeAlpha * 255);
      }
    }

    ctx.putImageData(img, 0, 0);
    cachedRippleDataUri = canvas.toDataURL("image/png");
    return cachedRippleDataUri;
  } catch {
    cachedRippleDataUri = "";
    return null;
  }
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mq = window.matchMedia(query);
    setMatches(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [query]);

  return matches;
}

/**
 * Primary circle wrapper for Shade-DS Button adding:
 * 1. Ripple click displacement (adapted from Codrops DistortedButtonEffects #09
 *    by Adrien Denat, ripple based on Blake Bowen; reimplemented with no TweenMax
 *    and no external ripple.png): ephemeral SVG feImage + feDisplacementMap +
 *    feComposite filter applied strictly to .mwb-disc (icon stays crisp).
 *    Click point is captured relative to .mwb-anchor (keyboard = center); feImage
 *    expands centered 0 -> 7.5x disc over 1400ms while displacement scale eases
 *    30 -> 0 over 840ms (3:5 ratio matching original 5s/3s). Paired with a 0.45s
 *    transform-only scale pulse (1 -> 1.12 -> 1) on .mwb-scale. Filter DOM & wave
 *    classes are removed as soon as finished (zero idle cost).
 * 2. Magnetic hover proximity: fine mouse pointers within proximityRadius gently
 *    pull the inner mover via rAF damped spring capped at maxOffset. Center is
 *    measured on the stationary anchor to avoid jitter loops or layout shifts.
 * 3. Outer blurry light glow: seamless two-layer vivid-light Gemini halo behind
 *    the disc (.mwb-scale::before wide 16px blur at -12px inset, .mwb-scale::after
 *    nearer 10px blur at -6px inset; explicit Shifat exception to no-idle-shadow
 *    for this button only). No border beam or ring. Uses ONLY light airy vivid
 *    Gemini star tints (never dark/black/deep edges; yellowDeep removed) blended
 *    smoothly in OKLCH with no plateaus or muddy midpoints. Lives inside
 *    .mwb-scale (isolation: isolate, overflow: visible) so magnetic pull and
 *    press/wave scaling carry the glow together unclipped while SVG ripple
 *    displacement stays isolated to .mwb-disc.
 */
export const MagneticWaterButton = React.forwardRef<HTMLButtonElement, MagneticWaterButtonProps>(({
  proximityRadius = DEFAULT_PROXIMITY_RADIUS,
  maxOffset = DEFAULT_MAX_OFFSET,
  waveDurationMs = DEFAULT_WAVE_DURATION_MS,
  className,
  disabled = false,
  onClick,
  onKeyDown,
  onKeyUp,
  children,
  ...rest
}, ref) => {
  const rawId = useId();
  const filterId = `mwb-ripple-${rawId.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  const anchorRef = useRef<HTMLSpanElement>(null);
  const moverRef = useRef<HTMLSpanElement>(null);
  const scaleRef = useRef<HTMLSpanElement>(null);
  const discRef = useRef<HTMLSpanElement>(null);
  const feImageRef = useRef<SVGFEImageElement>(null);
  const dispRef = useRef<SVGFEDisplacementMapElement>(null);

  const waveSeqRef = useRef(0);
  const pointerWaveActiveRef = useRef(false);
  const keyWaveActiveRef = useRef(false);
  const lastKeyUpAtRef = useRef(0);
  const [wave, setWave] = useState<WaveState | null>(null);

  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");
  const finePointer = useMediaQuery("(pointer: fine)");

  const triggerWave = useCallback((clientX?: number, clientY?: number) => {
    if (disabled || reducedMotion) return;
    const uri = getRippleDataUri();
    if (!uri) return;

    const anchor = anchorRef.current;
    const fallbackSize = shadeTokens.Height.L;
    let discSize: number = fallbackSize;
    let x: number = fallbackSize / 2;
    let y: number = fallbackSize / 2;

    if (anchor) {
      const rect = anchor.getBoundingClientRect();
      discSize = rect.width > 0 ? rect.width : fallbackSize;
      const height = rect.height > 0 ? rect.height : fallbackSize;
      if (typeof clientX === "number" && typeof clientY === "number") {
        x = Math.max(0, Math.min(discSize, clientX - rect.left));
        y = Math.max(0, Math.min(height, clientY - rect.top));
      } else {
        x = discSize / 2;
        y = height / 2;
      }
    }

    const seq = ++waveSeqRef.current;
    setWave({ key: seq, x, y, discSize, uri });
  }, [disabled, reducedMotion]);

  // Ephemeral Codrops #09 feImage ripple displacement — mounted only during active click (~1400ms).
  useEffect(() => {
    if (!wave) {
      if (discRef.current) discRef.current.style.filter = "";
      if (scaleRef.current) {
        scaleRef.current.classList.remove("is-waving", "is-waving-a", "is-waving-b");
      }
      return;
    }
    if (reducedMotion || disabled) {
      if (discRef.current) discRef.current.style.filter = "";
      if (scaleRef.current) {
        scaleRef.current.classList.remove("is-waving", "is-waving-a", "is-waving-b");
      }
      setWave(null);
      return;
    }

    const disc = discRef.current;
    const scaleNode = scaleRef.current;
    if (disc) disc.style.filter = `url(#${filterId})`;

    // Restart scale pulse cleanly on rapid re-click by alternating identical keyframe classes.
    const parityClass = wave.key % 2 === 0 ? "is-waving-a" : "is-waving-b";
    if (scaleNode) {
      scaleNode.classList.remove("is-waving", "is-waving-a", "is-waving-b");
      scaleNode.classList.add("is-waving", parityClass);
    }

    const targetSize = wave.discSize * RIPPLE_EXPANSION_RATIO;
    const scaleDuration = waveDurationMs * RIPPLE_SCALE_RATIO;
    const pulseDuration = Math.min(SCALE_PULSE_DURATION_MS, waveDurationMs);

    const initImg = feImageRef.current;
    if (initImg) {
      initImg.setAttribute("x", wave.x.toFixed(2));
      initImg.setAttribute("y", wave.y.toFixed(2));
      initImg.setAttribute("width", "0");
      initImg.setAttribute("height", "0");
    }
    if (dispRef.current) {
      dispRef.current.setAttribute("scale", String(RIPPLE_MAX_SCALE));
    }

    const start = performance.now();
    let rafId = 0;
    let pulseCleared = false;

    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / waveDurationMs);
      const img = feImageRef.current;
      const disp = dispRef.current;

      if (!pulseCleared && elapsed >= pulseDuration) {
        pulseCleared = true;
        if (scaleRef.current) {
          scaleRef.current.classList.remove("is-waving", "is-waving-a", "is-waving-b");
        }
      }

      if (t >= 1) {
        if (disp) disp.setAttribute("scale", "0");
        if (discRef.current) discRef.current.style.filter = "";
        if (scaleRef.current) {
          scaleRef.current.classList.remove("is-waving", "is-waving-a", "is-waving-b");
        }
        setWave(null);
        return;
      }

      const expandSize = targetSize * easeOutQuad(t);
      if (img) {
        img.setAttribute("x", (wave.x - expandSize / 2).toFixed(2));
        img.setAttribute("y", (wave.y - expandSize / 2).toFixed(2));
        img.setAttribute("width", expandSize.toFixed(2));
        img.setAttribute("height", expandSize.toFixed(2));
      }

      const ts = Math.min(1, elapsed / scaleDuration);
      const dispScale = RIPPLE_MAX_SCALE * (1 - easeOutQuad(ts));
      if (disp) disp.setAttribute("scale", dispScale.toFixed(2));

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (discRef.current) discRef.current.style.filter = "";
      if (scaleRef.current) {
        scaleRef.current.classList.remove("is-waving", "is-waving-a", "is-waving-b");
      }
    };
  }, [wave, filterId, waveDurationMs, reducedMotion, disabled]);

  // Magnetic hover proximity — fine mouse pointers only, zero idle rAF loop.
  useEffect(() => {
    const mover = moverRef.current;
    if (!finePointer || reducedMotion || disabled) {
      if (mover) mover.style.transform = "";
      return;
    }

    const pos = { x: 0, y: 0 };
    const vel = { x: 0, y: 0 };
    const target = { x: 0, y: 0 };
    let rafId = 0;
    let lastTime = 0;

    const step = (now: number) => {
      const node = moverRef.current;
      if (!node) {
        rafId = 0;
        return;
      }

      const totalDt = lastTime ? Math.min(0.032, (now - lastTime) / 1000) : 0.016;
      lastTime = now;

      let remaining = totalDt;
      while (remaining > 0) {
        const dt = Math.min(SPRING_MAX_STEP, remaining);
        const ax = (target.x - pos.x) * SPRING_STIFFNESS - vel.x * SPRING_DAMPING;
        const ay = (target.y - pos.y) * SPRING_STIFFNESS - vel.y * SPRING_DAMPING;
        vel.x += ax * dt;
        vel.y += ay * dt;
        pos.x += vel.x * dt;
        pos.y += vel.y * dt;
        remaining -= dt;
      }

      const settled =
        Math.hypot(pos.x - target.x, pos.y - target.y) < 0.04 &&
        Math.hypot(vel.x, vel.y) < 0.04;

      if (settled) {
        pos.x = target.x;
        pos.y = target.y;
        vel.x = 0;
        vel.y = 0;
        rafId = 0;
        lastTime = 0;
        if (target.x === 0 && target.y === 0) {
          node.style.transform = "";
        } else {
          node.style.transform = `translate3d(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px, 0)`;
        }
        return;
      }

      node.style.transform = `translate3d(${pos.x.toFixed(2)}px, ${pos.y.toFixed(2)}px, 0)`;
      rafId = window.requestAnimationFrame(step);
    };

    const ensureLoop = () => {
      if (!rafId) {
        lastTime = 0;
        rafId = window.requestAnimationFrame(step);
      }
    };

    const resetTarget = () => {
      if (target.x !== 0 || target.y !== 0 || pos.x !== 0 || pos.y !== 0) {
        target.x = 0;
        target.y = 0;
        ensureLoop();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;
      const dist = Math.hypot(dx, dy);

      if (dist > 0 && dist < proximityRadius) {
        // C1-smooth radial pull: 0 at center, peaks at maxOffset at radius/2, 0 at boundary.
        const u = dist / proximityRadius;
        const mag = 4 * u * (1 - u) * maxOffset;
        target.x = (dx / dist) * mag;
        target.y = (dy / dist) * mag;
        ensureLoop();
      } else {
        resetTarget();
      }
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", resetTarget);
    window.addEventListener("blur", resetTarget);

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener("pointerleave", resetTarget);
      window.removeEventListener("blur", resetTarget);
      if (rafId) window.cancelAnimationFrame(rafId);
      if (moverRef.current) moverRef.current.style.transform = "";
    };
  }, [finePointer, reducedMotion, disabled, proximityRadius, maxOffset]);

  const handlePointerDownCapture = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (disabled) return;
    if (e.pointerType === "touch" || e.button === 0) {
      pointerWaveActiveRef.current = true;
      triggerWave(e.clientX, e.clientY);
    }
  };

  const handlePointerCancelCapture = () => {
    pointerWaveActiveRef.current = false;
  };

  const handleKeyDownCapture = (e: React.KeyboardEvent<HTMLSpanElement>) => {
    if (disabled || e.repeat) return;
    if (e.key === "Enter" || e.key === " ") {
      keyWaveActiveRef.current = true;
      triggerWave();
    }
  };

  const handleKeyUpCapture = (e: React.KeyboardEvent<HTMLSpanElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      // Space fires click immediately after keyup, so record the timestamp to avoid a double ripple.
      lastKeyUpAtRef.current = performance.now();
      keyWaveActiveRef.current = false;
    }
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!disabled) {
      if (e.detail === 0) {
        const recentKey =
          keyWaveActiveRef.current ||
          (lastKeyUpAtRef.current > 0 && performance.now() - lastKeyUpAtRef.current < 100);
        keyWaveActiveRef.current = false;
        lastKeyUpAtRef.current = 0;
        if (!recentKey) triggerWave();
      } else {
        const fromPointer = pointerWaveActiveRef.current;
        pointerWaveActiveRef.current = false;
        if (!fromPointer) triggerWave(e.clientX, e.clientY);
      }
    }
    onClick?.(e);
  };

  return (
    <span
      ref={anchorRef}
      className="mwb-anchor"
      onPointerDownCapture={handlePointerDownCapture}
      onPointerCancelCapture={handlePointerCancelCapture}
      onKeyDownCapture={handleKeyDownCapture}
      onKeyUpCapture={handleKeyUpCapture}
    >
      {wave && (
        <svg
          className="mwb-svg-defs"
          width="0"
          height="0"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <filter
              id={filterId}
              x="-75%"
              y="-75%"
              width="250%"
              height="250%"
              colorInterpolationFilters="sRGB"
            >
              <feImage
                ref={feImageRef}
                href={wave.uri}
                x={wave.x}
                y={wave.y}
                width={0}
                height={0}
                result="ripple"
                preserveAspectRatio="none"
              />
              <feDisplacementMap
                ref={dispRef}
                in="SourceGraphic"
                in2="ripple"
                scale={RIPPLE_MAX_SCALE}
                xChannelSelector="R"
                yChannelSelector="G"
                result="dm"
              />
              <feComposite operator="in" in="dm" in2="ripple" />
              <feComposite in2="SourceGraphic" />
            </filter>
          </defs>
        </svg>
      )}
      <span ref={moverRef} className="mwb-mover">
        <span ref={scaleRef} className="mwb-scale">
          <span ref={discRef} className="mwb-disc" aria-hidden="true" />
          <Button
            ref={ref}
            variant="tertiary"
            size="L"
            customRadius="full"
            customColor={shadeTokens.Accent.Content[1]}
            className={className ? `mwb-btn ${className}` : "mwb-btn"}
            disabled={disabled}
            whileHover={LOCK_SCALE}
            whileTap={LOCK_SCALE}
            animate={LOCK_SCALE}
            onClick={handleClick}
            onKeyDown={onKeyDown}
            onKeyUp={onKeyUp}
            {...rest}
          >
            {children}
          </Button>
        </span>
      </span>
    </span>
  );
});

MagneticWaterButton.displayName = "MagneticWaterButton";

export default MagneticWaterButton;
