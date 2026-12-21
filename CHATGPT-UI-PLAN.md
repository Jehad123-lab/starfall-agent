# Starfall Agent — ChatGPT pattern plan (round 4, 2026-12-21)

Verified from real ChatGPT screenshots (browser verified 2026-12-20).
Principle (Shifat): *"Study chatgpt patterns first. Users are familiar with chatgpt. So they need familiar ui + ixd."*
Patterns only — no ChatGPT branding, logo, assets, or trade dress.
Starfall identity: Shade-DS dark `#121315`, two diagonal bars.

## Verified findings (2026-12-20)
- Empty state is a **vast plain canvas**: one calm heading sitting directly
  above a wide rounded pill composer as a single centered group, with
  generous whitespace above.
- **No suggestion chips** in the empty state.
- **No decorative illustration** competing with the canvas.
- Composer anatomy: quiet `+` button on the left, plain placeholder,
  and a **filled voice circle** on the right as the strongest visual
  accent occupying the send position.
- **No main top bar**: no background bar, no bottom border; only quiet
  floating labels/controls.
- **Narrow sidebar** separated by a faint hairline divider.
- Pills and circles throughout; hierarchy built from **whitespace**, not
  stacked cards and heavy borders.
- Enter sends, Shift+Enter adds a newline.

## Familiar-pattern table: ChatGPT -> Starfall
| Familiar ChatGPT pattern | Starfall adaptation | Familiar? | Deviation & plain reason |
|---|---|---|---|
| Vast plain empty canvas, single heading directly above composer | Centered group: `"What should I do?"` directly above pill composer, balanced whitespace above/below, no suggestion chips or decorative art | Yes | None |
| Wide pill composer with `+` left (opens attach menu / file picker) | 44×44px `+` (`aria-label="Add files"`, `title="Add files"`) opens native multi-file picker (`image/*`, text/md/csv/json, PDF/Word, audio); placeholder `"Tell me what to do…"`; Enter sends, Shift+Enter newline | Yes | Opens file picker directly instead of a dropdown menu — Starfall has one local attach action today, so a 1-item menu would add an extra tap |
| Attached files as chips above composer with thumbnail + remove `X` | `.attach-strip` directly above `.composer`; image thumbnails (`40×40`) or Phosphor file icons, name + size, 44×44px remove `X` button (`aria-label="Remove <name>"`) | Yes | Local privacy limits: text read locally (20k char cap), images sent only when Gemini Live is open, audio/docs shown as un-read metadata |
| Right action circle: voice when empty, send arrow when content present, stop square when active | Fixed 56×56px filled accent circle: mic (`aria-label="Talk"`) when empty, arrow-up (`aria-label="Send"`) when text or files present, stop square (`aria-label="Stop"`) when listening/connecting/working | Yes | Fixed slot prevents composer width/height jump between Talk, Send, and Stop |
| Voice circle -> listening state with stop square | Tapping Talk starts Gemini Live (or browser voice demo fallback without key); action circle swaps to Stop square and quiet header shows `"Listening"` / `"Connecting"` / `"Working"` with pulsing dot | Yes | None |
| Sidebar with New chat + nav/history + account at bottom | Mobile slide-in drawer (`min(300px, 82vw)` with scrim); desktop sticky `240px` rail with faint hairline divider; `New` button at top, section links in middle, GitHub account row with real avatar (or `Sign in` / `Local mode`) at bottom | Mostly | Direct section links (`Hands`, `Memory`, `Schedules`, `Free key`, `Activity`, conditional `Install`) replace a chat history list — Starfall currently keeps a single live conversation (`New` resets it) and surfaces its agent capabilities directly; rail is `240px` instead of `200px` for comfortable 44px tap targets and labels |
| Settings as separate page opened from sidebar/profile | Dedicated `#/settings/<section>` page with back arrow, mobile horizontal scrollable tabs (with edge fade), desktop reusing the left rail; covers Hands, Memory, Schedules, Free key, Account, Activity, Install | Yes | None |
| Conversation thread: user bubble right, assistant plain left | User bubble right (`--bubble`, rounded pill corners) with attachment previews; Starfall assistant replies plain on left; streaming text shown live | Yes | Inline `Allow` / `Cancel` confirmation bar appears for risky MCP hand actions so real-world actions never run without user consent |
| Message action: Copy under assistant replies | Quiet Shade-DS tertiary `Button` (44×44px target, Phosphor `Copy` icon, `aria-label="Copy"`) under assistant messages; swaps briefly to `Check` icon with zero layout shift; uses `navigator.clipboard` with `execCommand` fallback and plain error status if blocked | Yes | None |
| Message action: Regenerate / Retry on last assistant reply | **Skipped** | No (deviation) | Starfall runs Decision 2 actions (MCP hands, memory, schedules) with real-world side effects; automatically retrying the last turn could duplicate an action (e.g., send a message or create a schedule twice). Users can ask again explicitly instead |
| Model / status quiet in header, no heavy top bar | Transparent borderless header (no background, no bottom border); mobile shows menu + two-bar mark + `Starfall Agent`; right shows pulsing dot + quiet `"Listening"` / `"Connecting"` / `"Working"` label only when active | Mostly | No model switcher — Starfall pairs Gemini Live 1 (voice) and Decision 2 (parallel action brain) automatically with no user-facing model choice to clutter the header |

## ROI removals (round 3)
Rule: *"If ROI is less than expected, remove that."*

| Removed / changed | ROI reason |
|---|---|
| Empty-state suggestion chips (3 starter pills + `runExample`) | Added lines of reading, duplicated what the heading + placeholder already teach, and cluttered the empty canvas |
| Empty-state art image (`starfall-empty.webp` render + unused import; asset kept untouched) | Competed with the vast plain canvas and pushed the composer lower; zero functional gain |
| Main top bar background, blur, and bottom border | Created a heavy boxed ceiling over the empty canvas; header stays quiet and frameless in normal flow |
| Text label `"Talk"` wide pill button | Replaced with a 44–56px filled accent mic circle in the exact send position — stronger affordance, less text, zero width shift between Talk / Send / Stop |
| Boxed `.mcp-server` card fills/borders & heavy row borders | Nested boxes added visual noise without adding clarity; replaced with flat hairline separation |
| `"Message…"` generic placeholder | Updated to `"Tell me what to do…"` to match the heading naturally |
| Regenerate / Retry button on last assistant reply | Skipped to avoid duplicate real-world MCP/memory/schedule execution |

## Preserved constraints & defaults
- Shade-DS `#121315` dark theme + Starfall two-bar mark.
- Mobile 390px first, all interactive targets >= 44px.
- Zero layout shift on interaction/state swaps (fixed composer slots, 44px icon buttons, transform-only press feedback).
- All features and defaults preserved: Decision 2 parallel dispatcher, MCP hands, memory & 24/7 scheduling default on, GitHub OAuth, BYOK free key, install prompt, status indicator, confirmation gate, local composer attachments (`src/attachments.ts`).
