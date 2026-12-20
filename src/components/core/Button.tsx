/**
 * Button — cloned from Shade-DS components/Core/Button.tsx, MIT, Shifat Masud.
 * Adapted to Starfall Agent: no soundService, no ThemeProvider dependency
 * (uses shadeTokens / getBorder1px from src/theme.ts), and CSS spring transitions
 * + pointer state in place of framer-motion.
 */
import {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { getBorder1px, shadeTokens } from "../../theme";

export type ButtonVariant = "primary" | "secondary" | "tertiary" | "outline" | "destructive";
export type ButtonSize = "S" | "M" | "L";

export interface ButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "style" | "onClick" | "disabled" | "type" | "children"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  label?: string;
  successLabel?: string;
  icon?: string | ReactNode;
  customFill?: string;
  customColor?: string;
  customRadius?: number | string;
  disabled?: boolean;
  onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  style?: CSSProperties;
  enableSuccess?: boolean;
  children?: ReactNode;
  type?: "button" | "submit" | "reset";
}

const STYLE_ELEMENT_ID = "shade-ds-core-button-styles";

// Spring stiffness 400 / damping 30 (zeta = 0.75) approximated with cubic-bezier.
const SPRING_EASE = "cubic-bezier(0.34, 1.32, 0.64, 1)";

const BUTTON_STYLES = `
:where(.shade-btn) {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  padding: 0;
  margin: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font-family: 'Inter', system-ui, -apple-system, sans-serif;
  text-decoration: none;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;
  isolation: isolate;
  overflow: visible;
  outline: none;
}

:where(.shade-btn[data-size="S"]) { height: ${shadeTokens.Height.XS}px; }
:where(.shade-btn[data-size="M"]) { height: ${shadeTokens.Height.M}px; }
:where(.shade-btn[data-size="L"]) { height: ${shadeTokens.Height.L}px; }

:where(.shade-btn:disabled) {
  opacity: 0.4;
  cursor: not-allowed;
}

:where(.shade-btn:focus-visible) .shade-btn__surface {
  outline: 2px solid #7cb2ff;
  outline-offset: 2px;
}

:where(.shade-btn__surface) {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: inherit;
  gap: ${shadeTokens.Space.S}px;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  border-radius: var(--shade-btn-radius, ${shadeTokens.Radius.Full}px);
  overflow: hidden;
  isolation: isolate;
  white-space: nowrap;
  font-family: inherit;
  background: var(--shade-btn-bg, transparent);
  color: var(--shade-btn-color, ${shadeTokens.Base.Content[1]});
  box-shadow: var(--shade-btn-shadow, none);
  transform: translate3d(0, 0, 0) scale(1);
  transition:
    transform 280ms ${SPRING_EASE},
    box-shadow 220ms ease,
    background-color 160ms ease,
    color 160ms ease;
  will-change: transform;
}

:where(.shade-btn[data-size="S"]) .shade-btn__surface {
  height: ${shadeTokens.Height.XS}px;
  padding: 0 ${shadeTokens.Space.M}px;
  font-size: ${shadeTokens.Label.S.fontSize}px;
  line-height: ${shadeTokens.Label.S.lineHeight};
  font-weight: ${shadeTokens.Label.S.fontWeight};
  letter-spacing: ${shadeTokens.Label.S.letterSpacing};
}

:where(.shade-btn[data-size="M"]) .shade-btn__surface {
  height: ${shadeTokens.Height.M}px;
  padding: 0 ${shadeTokens.Space.L}px;
  font-size: ${shadeTokens.Label.M.fontSize}px;
  line-height: ${shadeTokens.Label.M.lineHeight};
  font-weight: ${shadeTokens.Label.M.fontWeight};
  letter-spacing: ${shadeTokens.Label.M.letterSpacing};
}

:where(.shade-btn[data-size="L"]) .shade-btn__surface {
  height: ${shadeTokens.Height.L}px;
  padding: 0 ${shadeTokens.Space.XL}px;
  font-size: ${shadeTokens.Label.L.fontSize}px;
  line-height: ${shadeTokens.Label.L.lineHeight};
  font-weight: ${shadeTokens.Label.L.fontWeight};
  letter-spacing: ${shadeTokens.Label.L.letterSpacing};
}

:where(.shade-btn[data-icon-only="true"]) .shade-btn__surface {
  padding: 0;
  gap: 0;
}

/* Variants */
:where(.shade-btn[data-variant="primary"]) {
  --shade-btn-bg: ${shadeTokens.Accent.Surface[1]};
  --shade-btn-color: ${shadeTokens.Accent.Content[1]};
  --shade-btn-shadow: ${shadeTokens.Drop[1]};
}
:where(.shade-btn[data-variant="secondary"]) {
  --shade-btn-bg: ${shadeTokens.Base.Surface[2]};
  --shade-btn-color: ${shadeTokens.Base.Content[1]};
  --shade-btn-shadow: none;
}
:where(.shade-btn[data-variant="tertiary"]) {
  --shade-btn-bg: transparent;
  --shade-btn-color: ${shadeTokens.Base.Content[1]};
  --shade-btn-shadow: none;
}
:where(.shade-btn[data-variant="outline"]) {
  --shade-btn-bg: transparent;
  --shade-btn-color: ${shadeTokens.Base.Content[1]};
  --shade-btn-shadow: ${getBorder1px(shadeTokens.Base.Content[3])};
}
:where(.shade-btn[data-variant="destructive"]) {
  --shade-btn-bg: ${shadeTokens.Error.Surface[1]};
  --shade-btn-color: ${shadeTokens.Error.Content[1]};
  --shade-btn-shadow: 0 0 1px 0 ${shadeTokens.Error.Content[1]}, ${shadeTokens.Drop[1]};
}

/* Motion states (mirrors framer-motion spring 400 / 30) */
:where(.shade-btn[data-hovered="true"]:not(:disabled):not([data-pressed="true"]):not([data-clicking="true"])) .shade-btn__surface {
  transform: translate3d(0, -1px, 0) scale(1.02);
}
:where(.shade-btn[data-pressed="true"][data-touch="false"]:not(:disabled)) .shade-btn__surface {
  transform: translate3d(0, 1px, 0) scale(0.95);
  transition-duration: 140ms;
}
:where(.shade-btn[data-pressed="true"][data-touch="true"]:not(:disabled)) .shade-btn__surface {
  transform: translate3d(0, -2px, 0) scale(1.05);
  transition-duration: 160ms;
}
:where(.shade-btn[data-clicking="true"]:not(:disabled):not([data-touch="true"])) .shade-btn__surface {
  transform: translate3d(0, 1px, 0) scale(0.95);
  transition-duration: 140ms;
}

:where(.shade-btn[data-success="true"]:not(:disabled)) .shade-btn__surface {
  box-shadow:
    0 0 24px ${shadeTokens.Success.Surface[1]},
    0 0 6px ${shadeTokens.Success.Content[1]};
}

/* Background / interaction layers */
.shade-btn__bg-layer,
.shade-btn__state-layer,
.shade-btn__ripple-layer,
.shade-btn__success-layer {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
}

.shade-btn__bg-layer {
  z-index: 0;
}

.shade-btn__state-layer {
  z-index: 1;
  background: currentColor;
  opacity: 0;
  transition: opacity 150ms ease;
}

:where(.shade-btn[data-hovered="true"]:not(:disabled)) .shade-btn__state-layer {
  opacity: 0.08;
}

.shade-btn__ripple-layer {
  z-index: 1;
  background: radial-gradient(
    circle at var(--shade-ripple-x, 50%) var(--shade-ripple-y, 50%),
    currentColor 0%,
    currentColor 38%,
    transparent 78%
  );
  opacity: 0;
  transform: scale(0.6);
  transition: opacity 180ms ease, transform 280ms ${SPRING_EASE};
}

:where(.shade-btn[data-pressed="true"]:not(:disabled)) .shade-btn__ripple-layer,
:where(.shade-btn[data-clicking="true"]:not(:disabled)) .shade-btn__ripple-layer {
  opacity: 0.12;
  transform: scale(1.8);
}

.shade-btn__success-layer {
  z-index: 3;
  display: inline-flex;
  align-items: center;
  justify-content: inherit;
  gap: ${shadeTokens.Space.S}px;
  padding: inherit;
  background: ${shadeTokens.Success.Surface[1]};
  color: ${shadeTokens.Success.Content[1]};
  clip-path: inset(0 100% 0 0);
  opacity: 0;
  transition: clip-path 320ms ${SPRING_EASE}, opacity 180ms ease;
}

:where(.shade-btn[data-success="true"]) .shade-btn__success-layer {
  clip-path: inset(0 0% 0 0);
  opacity: 1;
}

.shade-btn__content {
  position: relative;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  justify-content: inherit;
  gap: inherit;
  width: 100%;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.shade-btn__content > svg {
  flex-shrink: 0;
}

:where(.shade-btn[data-icon-only="true"]) .shade-btn__content {
  justify-content: center;
  overflow: visible;
}

.shade-btn__content:not(:has(> :nth-child(2))) {
  justify-content: inherit;
}

.shade-btn__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 1.2em;
  line-height: 1;
  flex-shrink: 0;
}

@media (prefers-reduced-motion: reduce) {
  :where(.shade-btn__surface),
  .shade-btn__state-layer,
  .shade-btn__ripple-layer,
  .shade-btn__success-layer {
    transition: none !important;
  }
  :where(.shade-btn) .shade-btn__surface {
    transform: none !important;
  }
}
`;

let stylesInjected = false;
function ensureButtonStyles(): void {
  if (stylesInjected || typeof document === "undefined") return;
  if (document.getElementById(STYLE_ELEMENT_ID)) {
    stylesInjected = true;
    return;
  }
  const el = document.createElement("style");
  el.id = STYLE_ELEMENT_ID;
  el.textContent = BUTTON_STYLES;
  document.head.appendChild(el);
  stylesInjected = true;
}

function normalizeRadius(customRadius?: number | string): string | undefined {
  if (customRadius === undefined) return undefined;
  if (typeof customRadius === "number") return `${customRadius}px`;
  if (customRadius === "full") return `${shadeTokens.Radius.Full}px`;
  return customRadius;
}

function renderIcon(icon: string | ReactNode): ReactNode {
  if (typeof icon === "string") {
    const cls = icon.includes("ph-")
      ? icon
      : `ph-bold ph-${icon}`;
    return (
      <span className="shade-btn__icon" aria-hidden="true">
        <i className={cls} style={{ fontSize: "1.2em", lineHeight: 1 }} />
      </span>
    );
  }
  return (
    <span className="shade-btn__icon" aria-hidden="true">
      {icon}
    </span>
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "primary",
    size = "M",
    label,
    successLabel,
    icon,
    customFill,
    customColor,
    customRadius,
    disabled = false,
    onClick,
    style,
    enableSuccess = false,
    children,
    type = "button",
    className,
    onPointerEnter,
    onPointerLeave,
    onPointerDown,
    onPointerUp,
    onPointerCancel,
    ...rest
  },
  ref,
) {
  ensureButtonStyles();

  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [isTouch, setIsTouch] = useState(false);
  const [clicking, setClicking] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [rippleOrigin, setRippleOrigin] = useState<{ x: string; y: string }>({
    x: "50%",
    y: "50%",
  });

  const clickTimerRef = useRef<number | null>(null);
  const successTimerRef = useRef<number | null>(null);

  useEffect(() => {
    ensureButtonStyles();
    return () => {
      if (clickTimerRef.current !== null) window.clearTimeout(clickTimerRef.current);
      if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
    };
  }, []);

  const updateRippleOrigin = useCallback((e: PointerEvent<HTMLButtonElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const x = ((e.clientX - rect.left) / rect.width) * 100;
      const y = ((e.clientY - rect.top) / rect.height) * 100;
      setRippleOrigin({ x: `${Math.max(0, Math.min(100, x))}%`, y: `${Math.max(0, Math.min(100, y))}%` });
    }
  }, []);

  const handlePointerEnter = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      if (!disabled && e.pointerType !== "touch") setHovered(true);
      onPointerEnter?.(e);
    },
    [disabled, onPointerEnter],
  );

  const handlePointerLeave = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      setHovered(false);
      setPressed(false);
      onPointerLeave?.(e);
    },
    [onPointerLeave],
  );

  const handlePointerDown = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      if (!disabled) {
        setIsTouch(e.pointerType === "touch");
        setPressed(true);
        updateRippleOrigin(e);
      }
      onPointerDown?.(e);
    },
    [disabled, onPointerDown, updateRippleOrigin],
  );

  const handlePointerUp = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      setPressed(false);
      onPointerUp?.(e);
    },
    [onPointerUp],
  );

  const handlePointerCancel = useCallback(
    (e: PointerEvent<HTMLButtonElement>) => {
      setPressed(false);
      onPointerCancel?.(e);
    },
    [onPointerCancel],
  );

  const handleClick = useCallback(
    (e: MouseEvent<HTMLButtonElement>) => {
      if (disabled) {
        e.preventDefault();
        return;
      }
      setClicking(true);
      if (clickTimerRef.current !== null) window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = window.setTimeout(() => setClicking(false), 140);

      if (enableSuccess) {
        setShowSuccess(true);
        if (successTimerRef.current !== null) window.clearTimeout(successTimerRef.current);
        successTimerRef.current = window.setTimeout(() => setShowSuccess(false), 2000);
      }

      onClick?.(e);
    },
    [disabled, enableSuccess, onClick],
  );

  const resolvedRadius = normalizeRadius(customRadius);
  const customVars: CSSProperties = {
    ...(customFill !== undefined ? { ["--shade-btn-bg" as string]: customFill } : {}),
    ...(customColor !== undefined ? { ["--shade-btn-color" as string]: customColor } : {}),
    ...(resolvedRadius !== undefined ? { ["--shade-btn-radius" as string]: resolvedRadius } : {}),
    ["--shade-ripple-x" as string]: rippleOrigin.x,
    ["--shade-ripple-y" as string]: rippleOrigin.y,
    ...style,
  };

  const hasTextContent = Boolean(label) || (children !== undefined && children !== null && children !== false);
  const isIconOnly = !hasTextContent && Boolean(icon);
  const isChildIconOnly =
    !label &&
    Boolean(rest["aria-label"]) &&
    children !== undefined &&
    children !== null &&
    typeof children !== "string" &&
    typeof children !== "number" &&
    !Array.isArray(children);

  const content = (
    <>
      {icon !== undefined && renderIcon(icon)}
      {label !== undefined ? <span>{label}</span> : children}
    </>
  );

  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled}
      className={className ? `shade-btn ${className}` : "shade-btn"}
      data-variant={variant}
      data-size={size}
      data-hovered={hovered && !disabled ? "true" : "false"}
      data-pressed={pressed && !disabled ? "true" : "false"}
      data-touch={isTouch ? "true" : "false"}
      data-clicking={clicking && !disabled ? "true" : "false"}
      data-success={showSuccess && !disabled ? "true" : "false"}
      data-icon-only={isIconOnly || isChildIconOnly ? "true" : "false"}
      style={customVars}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onClick={handleClick}
      {...rest}
    >
      <span className="shade-btn__surface">
        <span className="shade-btn__bg-layer" aria-hidden="true" />
        <span className="shade-btn__state-layer" aria-hidden="true" />
        <span className="shade-btn__ripple-layer" aria-hidden="true" />
        <span className="shade-btn__content">{content}</span>
        {enableSuccess && (
          <span className="shade-btn__success-layer" aria-hidden={!showSuccess}>
            {successLabel ?? label ?? children}
          </span>
        )}
      </span>
    </button>
  );
});

export default Button;
