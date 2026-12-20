# Starfall Agent — ChatGPT pattern plan (round 3, 2026-12-20)

Verified from real ChatGPT screenshots (browser verified 2026-12-20).
Patterns only — no ChatGPT branding, logo, assets, or trade dress.
Starfall identity: Shade-DS dark `#121315`, two diagonal bars.

## Round 3 browser-verified findings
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
- **Narrow sidebar** (~200px) separated by a faint hairline divider.
- Pills and circles throughout; hierarchy built from **whitespace**, not
  stacked cards and heavy borders.

## Pattern map: ChatGPT -> Starfall (round 3)
| Verified pattern | Starfall adaptation | ROI |
|---|---|---|
| Vast plain empty canvas, single heading directly above composer | Centered group: `"What should I do?"` directly above pill composer, generous whitespace above, quiet rows below fold | First action obvious in <1s |
| Wide rounded pill composer (`+` left, placeholder, filled circle right) | `+` (44px, `aria-label="Pair hands"`) opens Hands; placeholder `"Tell me what to do…"`; right 44px filled accent circle: mic (`aria-label="Talk"`) when empty, arrow-up (`aria-label="Send"`) when typing, square (`aria-label="Stop"`) when listening/working | One control, zero chrome |
| No main top bar | Borderless, transparent frameless header: quiet two-bar mark + `Starfall Agent` left; status dot, `Install`, and GitHub sign-in/avatar right | Removes visual ceiling; canvas breathes |
| Narrow sidebar with hairline divider | Desktop rail narrowed to `200px` with faint `rgba(255,255,255,0.06)` hairline; mobile hides rail | More room for canvas |
| Whitespace hierarchy, fewer dividers/cards | Softened row hairlines, no top rule above rows, flattened `.mcp-server` items (hairline-separated, no boxed card fills) | Lower visual noise |
| Conversation thread | User bubble right; Starfall plain left; inline Allow/Cancel only for risky actions | Reads like conversation |
| Enter sends, Shift+Enter newline | Kept | Familiar |
| Settings/memory/schedules/hands | Kept in quiet collapsible rows (default-on memory + 24/7 scheduling, BYOK key, GitHub OAuth) | All features preserved |

## ROI removals (round 3)
Rule: *"If ROI is less than expected, remove that."*

| Removed / changed | ROI reason |
|---|---|
| Empty-state suggestion chips (3 starter pills + `runExample`) | Added lines of reading, duplicated what the heading + placeholder already teach, and cluttered the empty canvas |
| Empty-state art image (`starfall-empty.webp` render + unused import; asset kept untouched) | Competed with the vast plain canvas and pushed the composer lower; zero functional gain |
| Main top bar background, blur, and bottom border | Created a heavy boxed ceiling over the empty canvas; header stays quiet and frameless in normal flow |
| Text label `"Talk"` wide pill button | Replaced with a 44px filled accent mic circle in the exact send position — stronger affordance, less text, zero width shift between Talk / Send / Stop |
| Boxed `.mcp-server` card fills/borders & heavy row borders | Nested boxes added visual noise without adding clarity; replaced with flat hairline separation |
| Extra 24px desktop rail width (`224px` -> `200px`) | Trimmed dead rail margin to give the centered canvas more air |
| `"Message…"` generic placeholder | Updated to `"Tell me what to do…"` to match the heading naturally |

## Preserved constraints & defaults
- Shade-DS `#121315` dark theme + Starfall two-bar mark.
- Mobile 390px first, all interactive targets >= 44px.
- All features and defaults preserved: Decision 2 parallel dispatcher,
  MCP hands, memory & 24/7 scheduling default on, GitHub OAuth, BYOK
  free key, install prompt, status indicator, confirmation gate.
