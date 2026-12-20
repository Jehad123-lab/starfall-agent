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
