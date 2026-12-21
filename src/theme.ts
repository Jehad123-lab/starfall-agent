/**
 * Shade-DS dark tokens — single source of truth for Starfall Agent.
 * Source: https://github.com/shifatmasud/Shade-DS/blob/main/Theme.tsx (MIT, Shifat Masud)
 *
 * Base Units: Space = 4, Radius = 4, Time = 100.
 *
 * Deliberate overrides (documented in AGY-UI-DESIGN.md):
 * - Effect.Shadow.Drop.1/2/3 and Effect.Shadow.Inset.1 are set to "none"
 *   per Shifat's standing rule: no drop shadow ever on idle state.
 * - The getBorder1px box-shadow technique is the custom Shade-DS border system
 *   (not a drop shadow) and is explicitly required everywhere.
 */

export const shadeBaseUnits = {
  Space: 4,
  Radius: 4,
  Time: 100,
} as const;

export const shadeFonts = {
  Readable: "'Inter', system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
  Display: "'Bebas Neue', 'Inter', system-ui, sans-serif",
  Quote: "'Cause', 'Inter', system-ui, sans-serif",
  Data: "'JetBrains Mono', ui-monospace, monospace",
} as const;

const hexToRgba = (hex: string, alpha: number): string => {
  const clean = hex.replace("#", "");
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
};

/** Exact Shade-DS Theme.tsx custom 1px border technique (zero CSS border). */
export const getBorder1px = (color: string) => ({
  border: "none" as const,
  boxShadow: `0 0 1px 0px ${color}, inset 0 0 1px 0px ${color}`,
});

export type BorderEdge = "top" | "right" | "bottom" | "left";

/** Single-edge variant of exact Shade-DS getBorder1px technique (outer + inset 1px blur, ±1px offset, -1px spread for zero corner/side bleed and exact optical weight match to getBorder1px, zero CSS border). */
export const getBorder1pxEdge = (color: string, edge: BorderEdge) => {
  const shadows: Record<BorderEdge, string> = {
    top: `0 -1px 1px -1px ${color}, inset 0 1px 1px -1px ${color}`,
    right: `1px 0 1px -1px ${color}, inset -1px 0 1px -1px ${color}`,
    bottom: `0 1px 1px -1px ${color}, inset 0 -1px 1px -1px ${color}`,
    left: `-1px 0 1px -1px ${color}, inset 1px 0 1px -1px ${color}`,
  };
  return {
    border: "none" as const,
    boxShadow: shadows[edge],
  };
};

/** Custom 1px inner outline technique (Shifat rule 2026-12-21; zero CSS border). */
export const getOutline1px = (color: string) => ({
  border: "none" as const,
  outline: `1px solid ${color}`,
  outlineOffset: "-1px",
});

/**
 * Vivid light-only Google Gemini star palette (high-lightness, clearly saturated
 * hues derived from the 2025+ spark logo — Wikimedia Google_Gemini_icon_2025.svg).
 * Standing rule (Shifat): vivid light star hues with balanced blur — NEVER dark,
 * black, or deep/muddy edges (yellowDeep removed), no border ring, no clipping.
 * Tuned up from washed-out pastels (#FFB3AB/#A9D1FF/#C2DEFF/#8FF2BE/#FFF3A3) per
 * Shifat feedback ("too much blur", "too colorless") and then lightened ~+0.03–0.04
 * OKLCH lightness from (#FF7E72/#6FB1FF/#8FC6FF/#4FE39A/#FFE45C) so hues stay vivid,
 * airy, and readable on the dark Shade-DS UI. Exception to Shade-DS tokens per Shifat's
 * explicit order for the two-layer outer glow around the primary voice button.
 * Positions clockwise from top: red top, blueLight upper-right, blue right,
 * green bottom, yellow left (no plateau, smooth OKLCH transitions).
 */
export const geminiBeamColors = {
  red: "#FF958A",
  blue: "#85BDFF",
  blueLight: "#A6D1FF",
  green: "#5FF0A7",
  yellow: "#FFF272",
} as const;

// Shade-DS Core dark tokens (from shifatmasud/Shade-DS Theme.tsx, MIT)
export const shadeTokens = {
  BaseUnits: shadeBaseUnits,
  Base: {
    Surface: {
      1: "#121212",
      2: "#1E1E1E",
      3: "#333333",
    },
    Content: {
      1: "#E0E0E0",
      2: "#AAAAAA",
      3: "#777777",
    },
  },
  Accent: {
    Surface: { 1: "#f0f0f0" },
    Content: { 1: "#0f0f0f" },
  },
  Success: {
    Surface: { 1: "#032a1d" },
    Content: { 1: "#6DD78C" },
  },
  Warning: {
    Surface: { 1: "#2c1f04" },
    Content: { 1: "#FF9800" },
  },
  Error: {
    Surface: { 1: "#281718" },
    Content: { 1: "#FF453A" },
  },
  Focus: {
    Surface: { 1: "#0D1B2A" },
    Content: { 1: "#64B5F6" },
  },
  Active: {
    Surface: { 1: "#1C062E" },
    Content: { 1: "#D9A7F7" },
  },
  /** Deliberate override: no idle drop shadows in Starfall. */
  Drop: {
    1: "none",
    2: "none",
    3: "none",
  },
  Inset: {
    1: "none",
  },
  Space: {
    "2XS": 2,
    XS: 4,
    S: 8,
    M: 12,
    L: 16,
    XL: 24,
    "2XL": 32,
    "3XL": 40,
    "4XL": 44,
    "5XL": 48,
    "6XL": 56,
    "7XL": 64,
    "8XL": 80,
    "9XL": 100,
    "10XL": 120,
    "11XL": 148,
    "12XL": 200,
    "13XL": 280,
    "14XL": 400,
    Panel: {
      Width: 400,
      Height: 600,
    },
  },
  Radius: {
    S: 4,
    M: 8,
    L: 12,
    XL: 16,
    Full: 9999,
  },
  Time: {
    "1x": 100,
    "2x": 200,
    "3x": 300,
    "4x": 400,
    Subtle: {
      1: 150,
      2: 250,
    },
  },
  Opacity: {
    Subtle: 0.1,
    Light: 0.2,
    Medium: 0.5,
    High: 0.8,
    Disabled: 0.4,
    Hover: 0.08,
    Pressed: 0.12,
  },
  Height: {
    XS: 32,
    S: 40,
    M: 44,
    L: 56,
    XL: 64,
    Half: 180,
  },
  Font: shadeFonts,
  Type: {
    Readable: {
      Title: {
        L: { fontSize: 22, lineHeight: "28px", fontWeight: 600, letterSpacing: "0em", fontFamily: shadeFonts.Readable },
        M: { fontSize: 16, lineHeight: "24px", fontWeight: 600, letterSpacing: "0em", fontFamily: shadeFonts.Readable },
        S: { fontSize: 14, lineHeight: "20px", fontWeight: 600, letterSpacing: "0em", fontFamily: shadeFonts.Readable },
      },
      Body: {
        L: { fontSize: 16, lineHeight: "24px", fontWeight: 400, letterSpacing: "0.01em", fontFamily: shadeFonts.Readable },
        M: { fontSize: 14, lineHeight: "20px", fontWeight: 400, letterSpacing: "0em", fontFamily: shadeFonts.Readable },
        S: { fontSize: 12, lineHeight: "16px", fontWeight: 400, letterSpacing: "0em", fontFamily: shadeFonts.Readable },
      },
      Label: {
        L: { fontSize: 14, lineHeight: "20px", fontWeight: 500, letterSpacing: "0.02em", fontFamily: shadeFonts.Readable },
        M: { fontSize: 12, lineHeight: "16px", fontWeight: 500, letterSpacing: "0.02em", fontFamily: shadeFonts.Readable },
        S: { fontSize: 11, lineHeight: "16px", fontWeight: 500, letterSpacing: "0.02em", fontFamily: shadeFonts.Readable },
      },
    },
    Expressive: {
      Display: {
        L: { fontSize: 52, lineHeight: "52px", fontWeight: 400, letterSpacing: "-0.02em", fontFamily: shadeFonts.Display },
        L_Mobile: { fontSize: 48, lineHeight: "52px", fontWeight: 400, letterSpacing: "-0.02em", fontFamily: shadeFonts.Display },
        M: { fontSize: 40, lineHeight: "40px", fontWeight: 400, letterSpacing: "-0.02em", fontFamily: shadeFonts.Display },
        S: { fontSize: 36, lineHeight: "36px", fontWeight: 400, letterSpacing: "-0.02em", fontFamily: shadeFonts.Display },
      },
      Headline: {
        L: { fontSize: 32, lineHeight: "36px", fontWeight: 400, letterSpacing: "-0.02em", fontFamily: shadeFonts.Display },
        M: { fontSize: 28, lineHeight: "32px", fontWeight: 400, letterSpacing: "-0.02em", fontFamily: shadeFonts.Display },
        S: { fontSize: 24, lineHeight: "28px", fontWeight: 400, letterSpacing: "-0.02em", fontFamily: shadeFonts.Display },
      },
      Quote: {
        fontSize: 24,
        lineHeight: "32px",
        fontWeight: 400,
        letterSpacing: "0em",
        fontFamily: shadeFonts.Quote,
      },
      Data: {
        fontSize: 12,
        lineHeight: "12px",
        fontWeight: 400,
        letterSpacing: "0.03em",
        fontFamily: shadeFonts.Data,
      },
    },
  },
  /** Backward-compatible alias for Type.Readable.Label */
  Label: {
    S: { fontSize: 11, lineHeight: "16px", fontWeight: 500, letterSpacing: "0.02em" },
    M: { fontSize: 12, lineHeight: "16px", fontWeight: 500, letterSpacing: "0.02em" },
    L: { fontSize: 14, lineHeight: "20px", fontWeight: 500, letterSpacing: "0.02em" },
  },
} as const;

/** Convenience export backed strictly by shadeTokens (no invented values). */
export const theme = {
  bg: shadeTokens.Base.Surface[1],
  surface: shadeTokens.Base.Surface[2],
  surface2: shadeTokens.Base.Surface[3],
  border: shadeTokens.Base.Surface[3],
  text: shadeTokens.Base.Content[1],
  muted: shadeTokens.Base.Content[2],
  faint: shadeTokens.Base.Content[3],
  accent: shadeTokens.Accent.Surface[1],
  accentInk: shadeTokens.Accent.Content[1],
  focus: shadeTokens.Focus.Content[1],
  active: shadeTokens.Active.Content[1],
  success: shadeTokens.Success.Content[1],
  warning: shadeTokens.Warning.Content[1],
  error: shadeTokens.Error.Content[1],
  radius: {
    s: shadeTokens.Radius.S,
    m: shadeTokens.Radius.M,
    l: shadeTokens.Radius.L,
    xl: shadeTokens.Radius.XL,
    full: shadeTokens.Radius.Full,
  },
  space: (n: number) => n * shadeBaseUnits.Space,
  time: {
    fast: `${shadeTokens.Time["1x"]}ms`,
    med: `${shadeTokens.Time["2x"]}ms`,
    slow: `${shadeTokens.Time["4x"]}ms`,
  },
  font: {
    display: shadeFonts.Display,
    body: shadeFonts.Readable,
    mono: shadeFonts.Data,
  },
} as const;

/** Generates the full set of --shade-* CSS custom properties from shadeTokens. */
export const getShadeCssVars = (): Record<string, string> => {
  const { Base, Accent, Success, Warning, Error, Focus, Active, Space, Radius, Time, Opacity, Height, Type, Font } = shadeTokens;
  const px = (n: number) => `${n}px`;
  const ms = (n: number) => `${n}ms`;

  return {
    // Colors
    "--shade-base-surface-1": Base.Surface[1],
    "--shade-base-surface-2": Base.Surface[2],
    "--shade-base-surface-3": Base.Surface[3],
    "--shade-base-content-1": Base.Content[1],
    "--shade-base-content-2": Base.Content[2],
    "--shade-base-content-3": Base.Content[3],
    "--shade-accent-surface-1": Accent.Surface[1],
    "--shade-accent-content-1": Accent.Content[1],
    "--shade-success-surface-1": Success.Surface[1],
    "--shade-success-content-1": Success.Content[1],
    "--shade-warning-surface-1": Warning.Surface[1],
    "--shade-warning-content-1": Warning.Content[1],
    "--shade-error-surface-1": Error.Surface[1],
    "--shade-error-content-1": Error.Content[1],
    "--shade-focus-surface-1": Focus.Surface[1],
    "--shade-focus-content-1": Focus.Content[1],
    "--shade-active-surface-1": Active.Surface[1],
    "--shade-active-content-1": Active.Content[1],

    // Derived scrim (Base.Surface.1 at Opacity.High)
    "--shade-scrim": hexToRgba(Base.Surface[1], Opacity.High),

    // Derived AA-safe muted text (Base.Content.2 at Opacity.High: ~5.57:1 on Surface.1, ~5.09:1 on Surface.2)
    // Gives clear primary (Content.1) > secondary (Content.2) > muted hierarchy while keeping small text WCAG AA.
    "--shade-base-content-muted": hexToRgba(Base.Content[2], Opacity.High),

    // Custom border system — exact getBorder1px(color) box-shadow technique
    "--shade-border-1px-surface3": getBorder1px(Base.Surface[3]).boxShadow,
    "--shade-border-1px-content3": getBorder1px(Base.Content[3]).boxShadow,
    "--shade-border-1px-content2": getBorder1px(Base.Content[2]).boxShadow,
    "--shade-border-1px-accent": getBorder1px(Accent.Surface[1]).boxShadow,
    "--shade-border-1px-focus": getBorder1px(Focus.Content[1]).boxShadow,
    "--shade-border-1px-success": getBorder1px(Success.Content[1]).boxShadow,
    "--shade-border-1px-error": getBorder1px(Error.Content[1]).boxShadow,

    // Single-edge custom border variants — getBorder1pxEdge(color, edge) (±1px offset, -1px spread, zero corner/side bleed, exact pixel weight match to getBorder1px)
    // Primary divider/line tokens reuse the exact button border color (Base.Content.3) so dividers and button borders match visually.
    "--shade-border-1px-top-content3": getBorder1pxEdge(Base.Content[3], "top").boxShadow,
    "--shade-border-1px-bottom-content3": getBorder1pxEdge(Base.Content[3], "bottom").boxShadow,
    "--shade-border-1px-right-content3": getBorder1pxEdge(Base.Content[3], "right").boxShadow,
    "--shade-border-1px-top-surface3": getBorder1pxEdge(Base.Surface[3], "top").boxShadow,
    "--shade-border-1px-bottom-surface3": getBorder1pxEdge(Base.Surface[3], "bottom").boxShadow,
    "--shade-border-1px-right-surface3": getBorder1pxEdge(Base.Surface[3], "right").boxShadow,

    // Custom focus outline — 1px inner outline (Shifat rule 2026-12-21)
    "--shade-outline-1px-focus": getOutline1px(Focus.Content[1]).outline,
    "--shade-outline-offset": getOutline1px(Focus.Content[1]).outlineOffset,

    // Shadows (deliberate override: none on idle state)
    "--shade-drop-1": shadeTokens.Drop[1],
    "--shade-drop-2": shadeTokens.Drop[2],
    "--shade-drop-3": shadeTokens.Drop[3],
    "--shade-inset-1": shadeTokens.Inset[1],

    // Space
    "--shade-space-2xs": px(Space["2XS"]),
    "--shade-space-xs": px(Space.XS),
    "--shade-space-s": px(Space.S),
    "--shade-space-m": px(Space.M),
    "--shade-space-l": px(Space.L),
    "--shade-space-xl": px(Space.XL),
    "--shade-space-2xl": px(Space["2XL"]),
    "--shade-space-3xl": px(Space["3XL"]),
    "--shade-space-4xl": px(Space["4XL"]),
    "--shade-space-5xl": px(Space["5XL"]),
    "--shade-space-6xl": px(Space["6XL"]),
    "--shade-space-7xl": px(Space["7XL"]),
    "--shade-space-8xl": px(Space["8XL"]),
    "--shade-space-9xl": px(Space["9XL"]),
    "--shade-space-10xl": px(Space["10XL"]),
    "--shade-space-11xl": px(Space["11XL"]),
    "--shade-space-12xl": px(Space["12XL"]),
    "--shade-space-13xl": px(Space["13XL"]),
    "--shade-space-14xl": px(Space["14XL"]),
    "--shade-panel-width": px(Space.Panel.Width),
    "--shade-panel-height": px(Space.Panel.Height),

    // Radius
    "--shade-radius-s": px(Radius.S),
    "--shade-radius-m": px(Radius.M),
    "--shade-radius-l": px(Radius.L),
    "--shade-radius-xl": px(Radius.XL),
    "--shade-radius-full": px(Radius.Full),

    // Time
    "--shade-time-1x": ms(Time["1x"]),
    "--shade-time-2x": ms(Time["2x"]),
    "--shade-time-3x": ms(Time["3x"]),
    "--shade-time-4x": ms(Time["4x"]),
    "--shade-time-subtle-1": ms(Time.Subtle[1]),
    "--shade-time-subtle-2": ms(Time.Subtle[2]),

    // Opacity
    "--shade-opacity-subtle": String(Opacity.Subtle),
    "--shade-opacity-light": String(Opacity.Light),
    "--shade-opacity-medium": String(Opacity.Medium),
    "--shade-opacity-high": String(Opacity.High),
    "--shade-opacity-disabled": String(Opacity.Disabled),
    "--shade-opacity-hover": String(Opacity.Hover),
    "--shade-opacity-pressed": String(Opacity.Pressed),

    // Height
    "--shade-height-xs": px(Height.XS),
    "--shade-height-s": px(Height.S),
    "--shade-height-m": px(Height.M),
    "--shade-height-l": px(Height.L),
    "--shade-height-xl": px(Height.XL),
    "--shade-height-half": px(Height.Half),

    // Font families
    "--shade-font-readable": Font.Readable,
    "--shade-font-display": Font.Display,
    "--shade-font-quote": Font.Quote,
    "--shade-font-data": Font.Data,

    // Readable type scale
    "--shade-title-l-size": px(Type.Readable.Title.L.fontSize),
    "--shade-title-l-lh": Type.Readable.Title.L.lineHeight,
    "--shade-title-l-weight": String(Type.Readable.Title.L.fontWeight),
    "--shade-title-m-size": px(Type.Readable.Title.M.fontSize),
    "--shade-title-m-lh": Type.Readable.Title.M.lineHeight,
    "--shade-title-m-weight": String(Type.Readable.Title.M.fontWeight),
    "--shade-title-s-size": px(Type.Readable.Title.S.fontSize),
    "--shade-title-s-lh": Type.Readable.Title.S.lineHeight,
    "--shade-title-s-weight": String(Type.Readable.Title.S.fontWeight),

    "--shade-body-l-size": px(Type.Readable.Body.L.fontSize),
    "--shade-body-l-lh": Type.Readable.Body.L.lineHeight,
    "--shade-body-l-weight": String(Type.Readable.Body.L.fontWeight),
    "--shade-body-l-ls": Type.Readable.Body.L.letterSpacing,
    "--shade-body-m-size": px(Type.Readable.Body.M.fontSize),
    "--shade-body-m-lh": Type.Readable.Body.M.lineHeight,
    "--shade-body-m-weight": String(Type.Readable.Body.M.fontWeight),
    "--shade-body-s-size": px(Type.Readable.Body.S.fontSize),
    "--shade-body-s-lh": Type.Readable.Body.S.lineHeight,
    "--shade-body-s-weight": String(Type.Readable.Body.S.fontWeight),

    "--shade-label-l-size": px(Type.Readable.Label.L.fontSize),
    "--shade-label-l-lh": Type.Readable.Label.L.lineHeight,
    "--shade-label-l-weight": String(Type.Readable.Label.L.fontWeight),
    "--shade-label-l-ls": Type.Readable.Label.L.letterSpacing,
    "--shade-label-m-size": px(Type.Readable.Label.M.fontSize),
    "--shade-label-m-lh": Type.Readable.Label.M.lineHeight,
    "--shade-label-m-weight": String(Type.Readable.Label.M.fontWeight),
    "--shade-label-m-ls": Type.Readable.Label.M.letterSpacing,
    "--shade-label-s-size": px(Type.Readable.Label.S.fontSize),
    "--shade-label-s-lh": Type.Readable.Label.S.lineHeight,
    "--shade-label-s-weight": String(Type.Readable.Label.S.fontWeight),
    "--shade-label-s-ls": Type.Readable.Label.S.letterSpacing,

    // Expressive Headline size/line-height tokens (for high-contrast Settings heading hierarchy)
    "--shade-headline-s-size": px(Type.Expressive.Headline.S.fontSize),
    "--shade-headline-s-lh": Type.Expressive.Headline.S.lineHeight,
    "--shade-headline-m-size": px(Type.Expressive.Headline.M.fontSize),
    "--shade-headline-m-lh": Type.Expressive.Headline.M.lineHeight,

    // Expressive Data (mono) token
    "--shade-data-size": px(Type.Expressive.Data.fontSize),
    "--shade-data-lh": Type.Expressive.Data.lineHeight,
    "--shade-data-weight": String(Type.Expressive.Data.fontWeight),
    "--shade-data-ls": Type.Expressive.Data.letterSpacing,

    // Gemini light-only outer blurry glow stops (exception to Shade-DS; light airy pastel star tints only, never dark/black/deep)
    "--gemini-red": geminiBeamColors.red,
    "--gemini-blue": geminiBeamColors.blue,
    "--gemini-blue-light": geminiBeamColors.blueLight,
    "--gemini-green": geminiBeamColors.green,
    "--gemini-yellow": geminiBeamColors.yellow,
  };
};

/** Injects all Shade-DS CSS custom properties onto the target element (default :root) before render. */
export const applyShadeTokens = (root: HTMLElement = document.documentElement): void => {
  const vars = getShadeCssVars();
  for (const [name, value] of Object.entries(vars)) {
    root.style.setProperty(name, value);
  }
};
