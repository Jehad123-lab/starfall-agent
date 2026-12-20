// Shade-DS tokens (dark) — reused from ~/workspace/proactivity/shade-ds-frontend-reference.md
// Base unit Space 4 / Radius 4 / Time 100ms. Dark surface #121212/#1E1E1E/#333,
// content #E0E0E0/#AAA/#777, accent white #f0f0f0. Logo family #121315.
export const theme = {
  bg: "#121315",
  surface: "#1E1E1E",
  surface2: "#26282c",
  border: "#333333",
  text: "#E0E0E0",
  muted: "#AAAAAA",
  faint: "#777777",
  accent: "#f0f0f0",
  focus: "#5b9dff",
  active: "#a78bfa",
  success: "#4ade80",
  warning: "#fbbf24",
  error: "#f87171",
  radius: { s: 8, m: 12, l: 16, full: 999 },
  space: (n: number) => n * 4,
  time: { fast: "100ms", med: "200ms", slow: "400ms" },
  font: {
    display: "'Bebas Neue', 'Inter', system-ui, sans-serif",
    body: "'Inter', system-ui, -apple-system, sans-serif",
    mono: "'JetBrains Mono', ui-monospace, monospace",
  },
} as const;

// Shade-DS Core dark tokens (from shifatmasud/Shade-DS Theme.tsx, MIT)
export const shadeTokens = {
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
  Error: {
    Surface: { 1: "#281718" },
    Content: { 1: "#FF453A" },
  },
  Success: {
    Surface: { 1: "#032a1d" },
    Content: { 1: "#6DD78C" },
  },
  Drop: {
    1: "0 2px 4px rgba(0, 0, 0, 0.1)",
  },
  Space: {
    XS: 4,
    S: 8,
    M: 12,
    L: 16,
    XL: 24,
  },
  Height: {
    XS: 32,
    M: 44,
    L: 56,
  },
  Radius: {
    Full: 9999,
  },
  Label: {
    S: { fontSize: 11, lineHeight: "16px", fontWeight: 500, letterSpacing: "0.02em" },
    M: { fontSize: 12, lineHeight: "16px", fontWeight: 500, letterSpacing: "0.02em" },
    L: { fontSize: 14, lineHeight: "20px", fontWeight: 500, letterSpacing: "0.02em" },
  },
} as const;

export const getBorder1px = (color: string): string =>
  `0 0 1px 0 ${color}, inset 0 0 1px 0 ${color}`;
