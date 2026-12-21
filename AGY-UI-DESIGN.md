# Starfall Agent UI design

Designed by AGY CLI, model `gemini-helium-high` (Gemini Helium High), 2026-12-20.
Shade-DS `Theme.tsx` token & custom-border alignment completed 2026-12-21.
ChatGPT patterns adapted, no branding/assets copied: conversation thread,
bottom composer, minimal chrome, suggested prompts, quiet status/history.
Memory + 24/7 scheduling on by default per GitHub account.

## Single source of truth (Shade-DS `Theme.tsx`)
Source: `https://github.com/shifatmasud/Shade-DS/blob/main/Theme.tsx` (MIT, Shifat Masud).

- **Base units**: `Space = 4`, `Radius = 4`, `Time = 100`.
- **Injection mechanism**: `src/theme.ts` defines `shadeTokens`, `theme`, `getBorder1px`, `getBorder1pxEdge`, `getOutline1px`, `getShadeCssVars()`, and `applyShadeTokens()`. `src/main.tsx` calls `applyShadeTokens()` before React renders, injecting all `--shade-*` CSS custom properties onto `:root` directly from `src/theme.ts`.
- `src/styles.css` consumes only `var(--shade-...)` tokens (zero `:root` hex/rgba palette definitions).
- `src/components/core/sub-components/theme-shim.ts` delegates colors, space, radius, height, time, opacity, type, `getBorder1px`, and `getOutline1px` directly to `src/theme.ts`.

## Token mapping table (previous Starfall var → Shade-DS `Theme.tsx` token → value)

### Colors (dark)
| Previous Starfall var / hex | Shade-DS `Theme.tsx` token | Value |
| --- | --- | --- |
| `--bg` (`#121315`) | `Base.Surface.1` (`--shade-base-surface-1`) | `#121212` |
| `--rail-bg` (`#101113`) | `Base.Surface.1` (`--shade-base-surface-1`) | `#121212` |
| `--surface` (`#1b1c1f`) | `Base.Surface.2` (`--shade-base-surface-2`) | `#1E1E1E` |
| `--bubble` (`#26282c`) | `Base.Surface.2` (`--shade-base-surface-2`) | `#1E1E1E` |
| `--surface-2` (`#24262b`), `--border` (`#26282c`), `#232529` | `Base.Surface.3` (`--shade-base-surface-3`) | `#333333` |
| `--hairline`, `--border-strong` (`rgba(255,255,255,.08/.14)`) | Surfaces/buttons/pills via `getBorder1px(Base.Content.3)` (`#777777`), focus-within/active via `Base.Content.2` (`#AAAAAA`); single-edge dividers/lines reuse the exact button border token via `getBorder1pxEdge(Base.Content.3)` (`±1px` offset, `-1px` spread) | `#777777` / `#AAAAAA` |
| `--text` (`#e4e6ea`) | `Base.Content.1` (`--shade-base-content-1`) | `#E0E0E0` |
| `--text-2` (`#b0b4bc`) | `Base.Content.2` (`--shade-base-content-2`) | `#AAAAAA` |
| `--text-muted` (`#9499a3`) — secondary / small text | `Base.Content.2` (`--shade-base-content-2`) | `#AAAAAA` (8.06:1 on `#121212`; `Content.3` `#777777` fails AA small at 4.18:1) |
| Muted tertiary metadata (hints, timestamps, sizes, summary meta) | Derived: `Base.Content.2` @ `Opacity.High` (`--shade-base-content-muted`) | `rgba(170, 170, 170, 0.8)` (5.57:1 on `#121212`, 5.09:1 on `#1E1E1E` — WCAG AA) |
| Idle dot / decorative / quiet 1px border | `Base.Content.3` (`--shade-base-content-3`) | `#777777` |
| `--accent` (`#f0f0f0`), brand logo/text (`#f4f4f1`) | `Accent.Surface.1` (`--shade-accent-surface-1`) | `#f0f0f0` |
| `--accent-ink` (`#121315`) | `Accent.Content.1` (`--shade-accent-content-1`) | `#0f0f0f` |
| `--ok` (`#6dd78c`) / `--ok-surface` (`#1c3325`) | `Success.Content.1` / `Success.Surface.1` | `#6DD78C` / `#032a1d` |
| `--warn` (`#fbbf24`) | `Warning.Content.1` / `Warning.Surface.1` | `#FF9800` / `#2c1f04` |
| `--err` (`#f87171`) | `Error.Content.1` / `Error.Surface.1` | `#FF453A` / `#281718` |
| `--link` (`#7cb2ff`), `--focus-ring` | `Focus.Content.1` / `Focus.Surface.1` | `#64B5F6` / `#0D1B2A` |
| `theme.active` (`#a78bfa`) | `Active.Content.1` / `Active.Surface.1` | `#D9A7F7` / `#1C062E` |
| `.panel-scrim` (`rgba(0,0,0,.72)`) | Derived: `Base.Surface.1` @ `Opacity.High` (`0.8`) | `rgba(18, 18, 18, 0.8)` (`--shade-scrim`) |
| Gradients (`rgba(18,19,21,0)`) | `color-mix(in srgb, var(--shade-base-surface-1) 0%, transparent)` | Fade to transparent without sRGB gray dip |
| `favicon.svg` / `generate-icons.mjs` / `theme-color` | `Accent.Surface.1` on `Base.Surface.1` | `#f0f0f0` on `#121212` |

### Radius, Space, Height, Motion, Opacity
| Category | Shade-DS `Theme.tsx` tokens | Key Starfall mappings |
| --- | --- | --- |
| **Radius** | `S` 4, `M` 8, `L` 12, `XL` 16, `Full` 9999 | Composer `34px` → `Full`; user bubble `18/6px` → `XL`/`S`; avatars/dots/thumbs/pills `50%`/`999px` → `Full`; cards/inputs/rail-items → `L`; thumbnails/tool rows → `M` |
| **Space** | `2XS` 2, `XS` 4, `S` 8, `M` 12, `L` 16, `XL` 24, `2XL` 32, `3XL` 40, `4XL` 44, `5XL` 48, `6XL` 56, `7XL` 64, `8XL` 80, `9XL` 100, `10XL` 120, `11XL` 148, `12XL` 200, `13XL` 280, `14XL` 400, `Panel.Width` 400, `Panel.Height` 600 | Off-scale `3/5/6/10/14px` snapped to `2/4/8/12/16px`. Preserved: composer add slot `44×56` (`Height.M` × `Height.L`), composer action slot `104×56` (`Height.M + Space.XS + Height.L`), Talk/Send/Stop `56×56`, textarea `56px` height & constant width |
| **Height** | `XS` 32, `S` 40, `M` 44, `L` 56, `XL` 64, `Half` 180 | Tap targets ≥ `Height.M` (`44px`); settings tab pill & mobile starter chip `Height.S` (`40px`); primary composer slot `Height.L` (`56px`) |
| **Time** | `1x` 100ms, `2x` 200ms, `3x` 300ms, `4x` 400ms, `Subtle.1` 150ms, `Subtle.2` 250ms | `120ms` → `1x` (`100ms`), `140/160ms` → `Subtle.1` (`150ms`), `200ms` → `2x` (`200ms`), `220ms` → `Subtle.2` (`250ms`), status dot pulse `950ms` → `calc(var(--shade-time-4x) * 2)` (`800ms`) |
| **Opacity** | `Subtle` .1, `Light` .2, `Medium` .5, `High` .8, `Disabled` .4, `Hover` .08, `Pressed` .12 | Streaming message & rail icons `High` (`0.8`); disabled rows/buttons `Disabled` (`0.4`); Button hover/pressed layers `Hover`/`Pressed` |

### Typography
| Role | Shade-DS `Theme.tsx` token | Value |
| --- | --- | --- |
| Empty state heading, Settings title | `Readable.Title.L` | Inter `22px / 28px / 600` (snapped from `26/28/19px`) |
| Brand name, Account profile name | `Readable.Title.M` | Inter `16px / 24px / 600` (snapped from `15px`) |
| Subsection title | `Readable.Title.S` | Inter `14px / 20px / 600` (snapped from `13px`) |
| Messages, empty subline, composer textarea, inputs/selects | `Readable.Body.L` | Inter `16px / 24px / 400 / 0.01em` (keeps `16px` to prevent iOS zoom) |
| Body, banners, inline status, confirm bar, section sub, activity text, tool rows | `Readable.Body.M` | Inter `14px / 20px / 400` (snapped from `13px`) |
| Hints, switch descriptions, activity timestamps | `Readable.Body.S` | Inter `12px / 16px / 400` |
| Rail items, button `BTN_M_STYLE`, tab pills, switch labels, disclosure summaries, top status | `Readable.Label.L` | Inter `14px / 20px / 500 / 0.02em` |
| Pills, summary meta, switch state, attachment names, mobile starter chips, Button `size="M"` | `Readable.Label.M` | Inter `12px / 16px / 500 / 0.02em` (snapped from `12.5/13px`) |
| Rail hints, tab hints, attachment sizes | `Readable.Label.S` | Inter `11px / 16px / 500 / 0.02em` |
| Code identifiers, tool names, key masks (`.mono`) | `Expressive.Data` | JetBrains Mono `12px / 16px* / 400 / 0.03em` (`*`wrapped line-height note below) |

`Expressive.Display` (Bebas Neue) and `Expressive.Quote` (Cause) are defined in `src/theme.ts` for token parity, but their webfont files are not loaded while unused to avoid unnecessary font downloads.

## Custom border system (zero plain CSS borders)
Plain CSS `border`, `border-top/right/bottom/left`, and `border-color` declarations are prohibited across `src/` (only `border: none;` resets inside the custom technique and `border-radius` tokens are used).

1. **Exact `getBorder1px(color)`** (from `Theme.tsx`):
   ```ts
   { border: "none", boxShadow: `0 0 1px 0px ${color}, inset 0 0 1px 0px ${color}` }
   ```
   Injected as CSS vars: `--shade-border-1px-surface3`, `--shade-border-1px-content3`, `--shade-border-1px-content2`, `--shade-border-1px-accent`, `--shade-border-1px-focus`, `--shade-border-1px-success`, `--shade-border-1px-error`.
   Applied to: `.composer` (`Content.3`), `.composer:focus-within` (`Content.2`), `.composer:has(textarea:focus-visible)` (`Focus.Content.1`), `.banner`, `.confirm-bar`, `.msg-attach-chip`, `.attach-chip`, `.settings-tab-pill` (`Content.3`), `.settings-tab-active-bg` (`Content.2`), `.switch-track` (`Success.Content.1` when on), `.pill`, `input`, `select`, `.account-avatar`, `.account-profile-avatar`, and `Button` `secondary`/`outline`/`destructive` variants.
   - **Optical contrast & spacing pass (2026-12-21)**: `getBorder1px(Base.Surface.3)` (`#333333`) rendered at ~Δ+3 RGB on `#121212` due to `1px` blur falloff, making borders on inputs/composer/tabs nearly invisible; stepped surface borders up one token to `Base.Content.3` (`#777777`, ~Δ+10, matching starter chips) and focus-within/active up to `Base.Content.2` (`#AAAAAA`). Stepped single-edge dividers up from `Base.Surface.3 @ Opacity.Medium` to full `Base.Surface.3` (`#333333`, CR 1.48:1). Added 1px `Content.3` custom border to `Button` `secondary` and changed Connectors `Connect` to `variant={server.url.trim() ? "primary" : "secondary"}` (matching Memory/AI key) so empty URL rows stay calm instead of three dominant white buttons. Removed `.rail-icon` `opacity: 0.8` so sidebar icons match label contrast (`Content.2` inactive, `Content.1` active) and added AA-safe `--shade-base-content-muted` (`Content.2 @ Opacity.High`) for tertiary metadata (`.rail-hint`, `.settings-tab-hint`, `.summary-meta`, `.activity-time`, `.attach-size`). Snapped spacing rhythm: `.empty-state` `gap: Space.M` (`12px`), `.starter-chips` `margin-top: Space.XL` (`24px`, `padding: 0`), `.section-head` `margin-bottom: Space.S` (`8px`), `.mcp-server` `padding: Space.L 0 Space.S; margin-bottom: 0`, `details.more` `margin-top: Space.XS` (`4px`).
   - **Bug fix in `Button.tsx`**: `getButtonShadow()` previously returned `'none'` and was passed to Framer Motion's `animate={{ boxShadow: getButtonShadow() }}`, overwriting `getBorder1px`'s `boxShadow` at runtime. Updated `getButtonShadow()` to return the exact `getBorder1px` `boxShadow` for `secondary`, `outline`, and `destructive` variants (and `'none'` for `primary`/`tertiary`).
2. **Single-edge `getBorder1pxEdge(color, edge)`** (single-edge variant of exact `getBorder1px` — outer + inset `1px` blur with `±1px` offset and `-1px` spread, zero corner/side bleed, zero CSS border, exact pixel weight match to `getBorder1px`):
   ```ts
   // top:    0 -1px 1px -1px ${color}, inset 0 1px 1px -1px ${color}
   // right:  1px 0 1px -1px ${color}, inset -1px 0 1px -1px ${color}
   // bottom: 0 1px 1px -1px ${color}, inset 0 -1px 1px -1px ${color}
   // left:   -1px 0 1px -1px ${color}, inset 1px 0 1px -1px ${color}
   ```
   Injected as primary divider CSS vars reusing the exact button border color token `Base.Content[3]` (`#777777`):
   - `--shade-border-1px-right-content3`: `1px 0 1px -1px #777777, inset -1px 0 1px -1px #777777` (`.rail`, desktop `.rail`)
   - `--shade-border-1px-top-content3`: `0 -1px 1px -1px #777777, inset 0 1px 1px -1px #777777` (`.rail-bottom`, `.switch-list`)
   - `--shade-border-1px-bottom-content3`: `0 1px 1px -1px #777777, inset 0 -1px 1px -1px #777777` (`.settings-tabs-wrap`, `.section-head`, `.switch-row`, `.activity-item`, `.mcp-server`)
   - Surface.3 edge vars (`--shade-border-1px-{top,bottom,right}-surface3`) also inherit the `±1px` offset fix.
   - **Why `±1px` offset replaced `±2px`**: Measured in `mobile-account.png`, `±2px` offset with `-1px` spread and `#333333` drew a solid 2px bar + 1px fringe (`[47,47,47]`, `[51,51,51]`, `[22,22,22]`, ~3.3× heavier than the button border's `[28,28,28]`/`[28,28,28]` hairline). Changing offset to `±1px` and color to `Base.Content[3]` aligns the outer and inset half-Gaussians directly on the edge, matching `Button` borders pixel-for-pixel with zero perpendicular bleed.
   - **Settings > Account mobile optical RCA fix (2026-12-21)**:
     1. *Tabs*: Moved inline `Space.L` padding inside `.settings-tabs` (with `scroll-padding-inline`), narrowed edge fades to `Space.XL` (`24px`) without an opaque `18%` wall, only show fades when actually scrollable (`maxScroll > 2`), scroll selected tab into view without unnecessarily clipping the first tab, increased `.settings-tabs` bottom padding to `Space.M`, and stepped active tab text/icon to `Accent.Surface.1` (`#f0f0f0`) vs `Base.Content.2` (`#AAAAAA`) inactive.
     2. *Heading row*: Matched `.settings-back` icon contrast to `Base.Content.1`, bumped `.settings-title-icon` (GearSix) to `22px` in `Base.Content.1`, set `.settings-header` `gap: 0` so the `44px` back button's inner `12px` padding gives balanced `12px` back→gear and `8px` gear→Settings spacing.
     3. *Status row*: Shortened Account status copy to avoid awkward wrapping, moved `"Signed in"` to a quiet `.pill` aligned right inside `.account-profile`, switched `.section-head` to `align-items: flex-start` with matching `20px` line-height and stepped `.summary-meta` up to `Base.Content.2`. Removed duplicate top divider when `.switch-list` immediately follows `.section-head` (fixes empty double-line strip when signed out / Memory / Schedules).
     4. *Dividers*: Unified all dividers/lines to exact button border token (`--shade-border-1px-{top,bottom,right}-content3`, corrected `±1px` offset).
     5. *Profile row*: Bumped avatar to `44px` (`Height.M`), wrapped `<img>` in `.account-profile-avatar` with `::after` `getBorder1px(Base.Content.3)` ring so it stays visible over dark photos, tightened name/handle gap to `Space.2XS` (`2px`), removed `.hint` margins, and set handle to `Base.Content.2`.
     6. *Buttons*: Equal-width 2-up row (`Sign out` / `Sync now`, `flex: 1 1 0`) with `Space.S` gap; `Delete account data` spans the same full width rhythm below with a `Trash` icon. Updated `Button` `destructive` variant to quiet destructive: `transparent` background, `Error.Content.1` text/icon, standard `getBorder1px(Base.Content.3)` border (replaces heavy `#281718` red slab and neon red ring).
     7. *Sounds row*: Snapped `.switch-row` horizontal padding flush (`padding: Space.L 0`), bumped label to `Title.S` (`14px / 600`), description `Body.S` (`Base.Content.2`), `gap: Space.XS`, optically centered `.switch-state` (`line-height: 1`).
     8. *Section rhythm*: Unified `Space`-token vertical rhythm (`16px` header→tabs, `12px` tabs→divider, `16px` divider→status, `16px` status→divider, `24px` divider→profile, `16px` profile→actions, `24px` actions→Sounds), zero filler, consistent outer padding/max-width.
3. **Custom `getOutline1px(color)`** (Shifat rule 2026-12-21 — 1px custom border, divider, and outline everywhere; replaces Shade-DS `getOutline2px`):
   ```ts
   { border: "none", outline: `1px solid ${color}`, outlineOffset: "-1px" }
   ```
   Applied globally via `:where(:not(.shade-btn)):focus-visible` using `--shade-outline-1px-focus` (`1px solid #64B5F6`) and `--shade-outline-offset` (`-1px`).

## Documented exceptions
1. **No idle drop shadows (deliberate override)**: Shade-DS `Theme.tsx` defines `Effect.Shadow.Drop.1/2/3` and `Effect.Shadow.Inset.1`. All are overridden to `"none"` per Shifat's standing rule (no shadow ever on idle state). The `getBorder1px` box-shadow technique is the border system, not a drop shadow. *Only exception*: the soft two-layer outer blurry light glow around the primary voice button (see item 10 below).
2. **`Base.Content.3` (`#777777`) contrast rule**: Fails WCAG AA (4.5:1) for small text on `#121212` (~4.2:1). Used strictly for non-text/decorative elements (idle status dot, composer focus-within border swap, `Button` outline border). All small muted text uses `Base.Content.2` (`#AAAAAA`).
3. **Shade-DS `Button` spring physics & layer timing tuning**: `{ type: 'spring', stiffness: 400, damping: 30 }` in `src/components/core/Button.tsx` is preserved as-is (with `useReducedMotion()` disabling hover/tap scale offsets and using `{ duration: 0 }`). Sub-component timings are tuned faster than the upstream Shade-DS clone defaults per Shifat's rule ("state layer grow shrink must be faster"):
   - `StateLayer.tsx`: default `1.05s easeInOut` replaced with Shade-DS tokens — grow `Time.Subtle.1` (`150ms`, ease `[0.22, 1, 0.36, 1]`), shrink `Time.1x` (`100ms`, ease `[0.4, 0, 1, 1]`), `forced` spring `{ stiffness: 600, damping: 34 }` (was `300/30`), reduced-motion `{ duration: 0 }`.
   - `RippleLayer.tsx`: default spring `{ stiffness: 180, damping: 26 }` (was `40/20`), opacity + blur duration `Time.3x` (`300ms`, was `0.7s`), `forced` spring `{ stiffness: 600, damping: 34 }`, skipped under reduced-motion.
   - `SuccessLayer.tsx`: `clipPath` circle spring `{ stiffness: 220, damping: 26, mass: 0.9 }` (was `80/24/1`), `{ duration: 0 }` under reduced-motion.
   - `AnimatedCheckIcon.tsx`: `opacity` (`150ms`) paired with `filter: blur(4px) -> blur(0px)` (`150ms`), static SVG under reduced-motion.
4. **Shade-DS `RippleLayer.tsx` internal CSS border animation**: Cloned verbatim from Shade-DS `RippleLayer.tsx`; animates expanding circular `borderWidth: 0 → 80` with `borderStyle: 'solid'` for the tap ripple burst inside `Button`. Not a UI surface border.
5. **Alpha mask `#000`**: `.composer-input-wrap.has-scroll-fade textarea` uses `#000` inside `mask-image` (and `-webkit-mask-image`) strictly as an alpha opacity channel, not a painted color.
6. **Inline SVG data URI fill on `select` chevron**: CSS `var()` cannot interpolate inside `url("data:image/svg+xml,...")`. Uses literal `%23AAAAAA` matching `Base.Content.2` (`#AAAAAA`).
7. **Layout widths & optical sizes**:
   - `.app` `max-width: 780px`, `.stage-canvas` `max-width: 760px`, `.settings-page` `max-width: 640px`, `.rail` mobile `min(300px, 82vw)` / desktop `240px`, `.empty-sub` `max-width: 420px`, `.msg.user` `max-width: min(82%, 500px)`, `.attach-chip` `max-width: min(260px, 100%)`, `.composer textarea` `max-height: 152px` (5 lines × 24px + 32px padding).
   - `.brand-star` `23×23px` with `transform: translate(-1px, 0.8px)` — measured optical vertical/column center alignment against Inter cap-height.
   - `.rail-icon-box` / `.rail-icon` / `.settings-title-icon` / checkbox `20×20px` — Phosphor glyph / native checkbox size.
   - `.composer-add-slot` `padding-bottom: calc((var(--shade-height-l) - var(--shade-height-m)) / 2)` (`6px`) — derived mathematically from tokens to center the `44px` `+` button inside the `56px` slot.
   - `.mono` keeps `line-height: var(--shade-body-s-lh)` (`16px` instead of `Data`'s `12px`) so wrapped long tool names/identifiers do not collide vertically.
8. **Status pulse animation**: `calc(var(--shade-time-4x) * 2)` (`800ms`), derived from `Time.4x` for calm ambient breathing motion.
9. **Empty-state webp asset**: `src/assets/starfall-empty.webp` is generated via `scripts/generate-empty.mjs` and untouched here.
10. **Gemini vivid-light outer glow — balanced blur tune (Shifat-ordered exception to Shade-DS tokens and no-idle-shadow rule, voice button only)**: No border beam or ring — outer glow only behind the white disc. Standing rules (Shifat): balanced blur, vivid light hues, NEVER dark/black/deep/muddy edges (`yellowDeep` removed entirely), no ring, no clipping. Tuned from washed-out pastel/over-blurred state (`#FFB3AB`/`#C2DEFF`/`#A9D1FF`/`#8FF2BE`/`#FFF3A3`; `-40px` inset / `48px` blur / `0.3` opacity + `-20px` inset / `28px` blur / `0.2` opacity) after Shifat feedback ("Too much blur now", "Too colorless"), then lightened ~+0.03–0.04 OKLCH lightness from `#FF7E72`/`#8FC6FF`/`#6FB1FF`/`#4FE39A`/`#FFE45C` (keeping vivid chroma and readable hues). High-lightness, clearly saturated Gemini star hues (clockwise from top): `#FF958A` (`--gemini-red`, top `0deg`/`360deg`, OKLCH L `0.779`, C `0.129`), `#A6D1FF` (`--gemini-blue-light`, upper-right `75deg`, OKLCH L `0.846`, C `0.079`), `#85BDFF` (`--gemini-blue`, right `100deg`, OKLCH L `0.785`, C `0.111`), `#5FF0A7` (`--gemini-green`, bottom `180deg`, OKLCH L `0.858`, C `0.163`), `#FFF272` (`--gemini-yellow`, left `270deg`, OKLCH L `0.947`, C `0.149`) — defined in `geminiBeamColors` in `src/theme.ts` and injected via `getShadeCssVars()`. Old dark/deep stops (`indigo`/`purple`/`pink`/`yellowDeep`) remain removed. Smooth continuous blending uses intermediate `color-mix(in oklch, ...)` stops and `conic-gradient(... in oklch, ...)` (with plain `var(--gemini-*)` fallback for older WebViews) so there are no plateaus or dark/muddy midpoints. The two-layer outer glow (`.mwb-scale::before` wide `-12px` inset / `16px` blur / `0.55` opacity + `.mwb-scale::after` nearer `-6px` inset / `10px` blur / `0.5` opacity) is explicitly allowed for this button only and must not be clipped by composer or `overflow: visible` ancestors. All spacing, radius, opacity, and duration values on the glow use Shade-DS tokens.
11. **Codrops DistortedButtonEffects #09 exact timing/transition (Shifat-ordered exception to Shade-DS `Time` tokens, voice button only)**: Preserves exact original `#09` transition (`transition: all 0.45s ease-out;`) on `.mwb-visual` and exact GSAP `TweenLite` ripple durations (`5s` image expansion, `3s` displacement scale) using the exact original `ripple.png` bytes embedded as a base64 `<image>` in the text SVG `src/assets/ripple.svg` (`512×512`, `217980` bytes, sha256 `bc35b6f5b892a421892cde50ab6b3c97be3f2a3429738d61d9404fb4ff2bf3d5` — byte-identical runtime asset, emitted by Vite as a separate cached asset file instead of JS to avoid JS bundle bloat; replaced binary `src/assets/ripple.png` due to text-only push corruption and replaced `src/assets/ripple.ts` because inlining base64 doubled JS gzip 224k → 444k) and `gsap@3.13.0` (`TweenLite`). Attribution: Codrops *DistortedButtonEffects* **#09** by Adrien Denat, ripple based on Blake Bowen, `TweenLite`/GSAP by Jack Doyle/GreenSock (Codrops/MIT license: integrate/build upon, not redistribute as-is).

## Nano Banana image prompt (written by AGY Helium)
Clean, minimal, premium UI empty-state visual for a humane voice agent on a
solid matte Shade-DS dark #121212 background. Centered in the upper third,
two crisp diagonal white rounded bars are aligned to suggest a sleek abstract
S/Z logo motif, floating inside a soft diffused violet and green ambient
voice glow. Smooth subtle halos fade gently into vast negative space, keeping
the lower two-thirds calm, uncluttered, and legible on low-end phone screens.
Simple high-contrast geometry, refined silky gradients, understated modern
design, gentle warmth.

Negative: text, letters, words, typography, watermark, ChatGPT, OpenAI
branding, human faces, people, robot, android, clutter, harsh neon, noise,
grain, heavy 3D chrome.

Image generated with the environment image tool (model name not disclosed by
the tool, so Nano Banana use is unverified), optimized to
`src/assets/starfall-empty.webp` via build script (720px, 2.5 kB, empty-state only).

## Primary circle feel (`MagneticWaterButton`)
Wraps Shade-DS `Button` as a single persistent instance in `.composer-action-slot` (so Send→Talk and Talk→Stop state swaps never clip an active ripple or drop focus). Zero layout shift, zero idle drop shadows, zero plain CSS borders.

- **Watery click — exact Codrops #09 `feImage` ripple** (mouse, touch tap, keyboard Enter/Space): Exact original effect from Codrops *DistortedButtonEffects* **#09** by Adrien Denat (ripple based on Blake Bowen), driven by real `TweenLite` from `gsap@3.13.0` (Jack Doyle/GreenSock; Codrops/MIT license: integrate/build upon, not redistribute as-is) and the exact original `ripple.png` bytes (`512×512`, `217980` bytes, sha256 `bc35b6f5b892a421892cde50ab6b3c97be3f2a3429738d61d9404fb4ff2bf3d5`) embedded as a base64 `<image>` in the text SVG `src/assets/ripple.svg` (byte-identical runtime asset, emitted by Vite as a separate cached asset file instead of inlined JS to avoid JS bundle bloat; replaced binary `src/assets/ripple.png` due to text-only push corruption and replaced `src/assets/ripple.ts` because inlining base64 doubled JS gzip 224k → 444k). Uses `.mwb-svg-filters` (`position: absolute; visibility: hidden; width: 1px; height: 1px;`) containing `<filter id="filter-ripple-2-{reactId}">` with **default filter region** (no `x`/`y`/`width`/`height` attributes) and exact primitive chain:
  1. `<feImage href={ripplePng} x="30" y="20" width="0" height="0" result="ripple" />`
  2. `<feDisplacementMap xChannelSelector="R" yChannelSelector="G" colorInterpolationFilters="sRGB" in="SourceGraphic" in2="ripple" scale="20" result="dm" />`
  3. `<feComposite operator="in" in2="ripple" />` (implicit `in` from previous result `dm`)
  4. `<feComposite in2="SourceGraphic" />` (implicit `in` from previous result)
  The filter is always applied (`filter: url(#filter-ripple-2-...)`, unless disabled or `prefers-reduced-motion: reduce`) to `.mwb-visual`, wrapping **disc + icon together** like the original whole button. Triggers on `click`: on `pointerdown`, captures normalized local `offsetX`/`offsetY` relative to the `.mwb-visual` rect (with transform-scale normalization: `scaleX = rect.width / visual.offsetWidth`, `offsetX = (clientX - rect.left) / scaleX`, same for `Y`, guarded against zero) along with a timestamp in `lastPointerDownRef`. When `click` fires within `1000ms`, it uses those stored `offsetX`/`offsetY` directly instead of recomputing from stored client coordinates against a possibly-moved rect, so touch ripples originate at the exact touch-down spot despite scroll, magnetic pull, or layout motion. Fallback clicks (no recent `pointerdown`) normalize `click` `clientX`/`clientY` against the current `.mwb-visual` rect using the same scale normalization; keyboard `e.detail === 0` uses center `28, 28`. Runs exact original `initBt9` tween timings with the Starfall coordinate-origin fix:
  - `TweenLite.set(turb, { attr: { x: offsetX, y: offsetY, width: 0, height: 0 } })`
  - `TweenLite.to(turb, 5, { attr: { x: "-=300", y: "-=300", width: 600, height: 600 } })`
  - `TweenLite.fromTo(dm, 3, { attr: { scale: 30 } }, { attr: { scale: 0 } })`
  **Coordinate-origin fix (why `+20` was removed)**: Original Codrops #09 adds `+20` to `feImage` `x`/`y` for non-Firefox browsers to match its original outer-ring geometry. Starfall's filtered `.mwb-visual` origin is its own border box (no outer-ring geometry), so keeping `+20` shifted the ripple center +20px right and +20px down from the tap (measured: center tap `28, 28` → ripple origin `48, 48`; top-left tap `15.7, 15.7` → `36, 36`). Removing `+20` for all browsers aligns the ripple origin with the exact touch/click point while keeping the ripple asset, filter chain, `TweenLite` durations, and `0.45s` transition identical to effect #09. Uses GSAP's default `TweenLite` ease. Previous tweens are killed before starting new ones on rapid re-click (matching original `TweenLite` default overwrite behavior) and cleaned up on unmount, disable, or reduced motion. `.mwb-visual` keeps exact original `transition: all 0.45s ease-out;` and circular radius; custom `1.12` scale pulse, `is-waving*` classes, and hover/active scaling are removed. Voice button adaptation keeps Starfall's `56px` size, white disc (`Accent.Surface.1`), dark icon (`Accent.Content.1`), and unfiltered Gemini outer glow.
- **Magnetic hover proximity** (`pointer: fine` mouse only): Listens passively on `window` and measures the stationary `.mwb-anchor` center (preventing jitter loops). Within `72px` radius, translates `.mwb-mover` via a `requestAnimationFrame` damped spring (`stiffness: 320, damping: 24`) capped at `6px` (`4u(1-u)` smooth radial curve so edges never snap), stopping the loop when settled and clearing `transform` at rest. Touch pointers are unaffected.
- **Outer blurry light glow** (`.mwb-scale::before`, `.mwb-scale::after`): Outer light glow only behind the white `56px` disc — no border ring or mask, balanced blur, vivid light hues (never dark/deep, `yellowDeep` removed, no blue plateau). Stops are defined via `--mwb-gemini-stops` on `.mwb-scale` with plain `var(--gemini-*)` fallback, upgraded via `@supports` to 14-stop `color-mix(in oklch, ...)` blending and native `conic-gradient(... in oklch, ...)` so midpoints stay bright and saturated with zero muddy sRGB dips. Inside `.mwb-scale` (`isolation: isolate`), a **two-layer vivid-light glow** defines clear color around the disc while feathering softly into `#121212` with zero hard edge or dark fringe (spread tightened from `-16px/20px` and `-8px/12px`, opacities unchanged): `.mwb-scale::before` (wide outer halo: `inset: calc(-1 * var(--shade-space-m))` = `-12px`, `filter: blur(var(--shade-space-l))` = `16px`, `opacity: calc(var(--shade-opacity-medium) + var(--shade-opacity-subtle) / 2)` = `0.55`, `z-index: -1`) and `.mwb-scale::after` (nearer halo: `inset: calc(-1 * var(--shade-space-m) / 2)` = `-6px`, `filter: blur(calc(var(--shade-space-s) + var(--shade-space-2xs)))` = `10px`, `opacity: var(--shade-opacity-medium)` = `0.5`, `z-index: -1`). **No clipping**: `.composer`, `.composer-action-slot`, `.mwb-anchor`, `.mwb-mover`, and `.mwb-scale` all use `overflow: visible`, keeping the two-layer glow unclipped while the anchor stays `56px` and parent/composer layout never changes. Both layers rotate slowly and together via GPU compositor-only `transform: rotate(360deg)` (`mwb-glow-spin`, `calc(var(--shade-time-4x) * 20)` = `8000ms` linear infinite) with no per-frame gradient repaints. Lives outside `.mwb-visual` so the glow stays completely unfiltered while magnetic pull carries everything seamlessly. Pauses and dims gently when disabled (both layers to `calc(var(--shade-opacity-subtle) / 2)` = `0.05`).
- **Reduced motion**: Under `prefers-reduced-motion: reduce`, the SVG ripple filter, `TweenLite` ripple click animation, and magnetic proximity listeners are disabled, and `animation: none !important` stops glow rotation (`.mwb-scale::before` + `.mwb-scale::after` remain a static two-layer outer glow).

## Motion & UI sounds
- **APIs & tree-shaking**: Imported `animateView` and `animateLayout` from `framer-motion/dom` (re-exporting `motion-dom` from `framer-motion@15.0.3`, already bundled by Shade-DS `Button`), with `flushSync` from `react-dom` for synchronous DOM snapshots. Zero new dependencies. All animations use Shade-DS `Time` tokens (`1x` = 100ms, `Subtle.1` = 150ms, `2x` = 200ms, `Subtle.2` = 250ms, `3x` = 300ms) with ease `[0.22, 1, 0.36, 1]`.
- **Standing rule — No fade without blur (Shifat, Pass 2)**: Any animated `opacity` change MUST be paired with an animated `blur(...)` (`filter` or `backdrop-filter`) in the same transition or keyframes. Plain opacity-only fades are prohibited. Static `opacity` states (`.rail-icon` `0.8`, `.msg.streaming` `0.8`, disabled `0.4`, `.mwb-scale::before/::after` resting/disabled layers, off-screen clipboard textarea, placeholder `opacity: 1`) remain static and unchanged.
  - `animateView` (`main <-> settings` and `settings/a -> settings/b`): `old` pairs `opacity: [1, 0]` with `filter: ["blur(0px)", "blur(6px)"]`; `new` pairs `opacity: [0, 1]` with `filter: ["blur(6px)", "blur(0px)"]` alongside existing `translateY`/`scale` morphs.
  - `.panel-scrim`: pairs `opacity: 0 <-> 1` with `backdrop-filter: blur(0px) <-> blur(4px)` (and `-webkit-backdrop-filter`) over `Time.2x` (`200ms`).
  - `@keyframes chip-enter`: pairs `opacity: 0 -> 1` with `filter: blur(5px) -> blur(0)` alongside `translateY(6px) scale(0.96) -> 0 / 1`.
  - `.settings-tabs-wrap::before/::after` scroll edge fades: pair `opacity: 0 <-> 1` with `filter: blur(6px) <-> blur(0)` over `Time.Subtle.1` (`150ms`).
  - `@keyframes pulse`: pairs `opacity: 0.8 <-> 1` with `filter: blur(1.5px) <-> blur(0)` alongside `scale(0.92 <-> 1.12)`.
  - `RippleLayer.tsx` (`initial`/`animate`/`exit` and `forced`), `StateLayer.tsx` (`forced`), `AnimatedCheckIcon.tsx`: every animated `opacity` is paired with `filter: blur(...)`.
- **Icon morphs (`src/components/MorphIcon.tsx`, Shifat Pass 2)**: Reusable `MorphIcon` using `framer-motion` `AnimatePresence mode="sync" initial={false}` + `motion.span` absolutely centered inside a fixed-size `position: relative; flex: none` square slot so parent dimensions never shift. Outgoing icon scales down (`0.55`), rotates subtly (`+rotate`), and blurs out (`Time.Subtle.1` = `150ms`, ease `[0.4, 0, 1, 1]`); incoming scales up from `0.55`, rotates from `-rotate`, and unblurs to `blur(0px)` (`Time.2x` = `200ms`, ease `[0.22, 1, 0.36, 1]`). Under `prefers-reduced-motion: reduce`, swaps instantaneously without `AnimatePresence` or filters. `pointer-events: none` keeps hit targets intact; `aria-hidden="true"` leaves button accessible labels unchanged.
  - Composer primary action (`MagneticWaterButton`): `Microphone` ↔ `ArrowUp` (Send) ↔ `Stop` (`20px` slot, `MagneticWaterButton` effect #9 filter/glow/touch untouched).
  - Assistant message copy action: `Copy` ↔ `Check` (`16px` slot).
  - Sidebar toggle buttons (`.menu-btn` & `.panel-close`): `SidebarSimple` morphs `regular` ↔ `fill` on `panelOpen` (`20px` slot, `rotate={10}`, `blur={4}`).
  - Settings navigation icons (mobile `.settings-tabs` `16px` & desktop `.rail-nav`/`.rail-bottom` `20px`): morph `regular` ↔ `fill` active state (`blur={4}`, `rotate={8}`).
  - Connectors & Schedules pause/resume buttons: `Play` ↔ `Pause` (`16px` slot).
  - Composer add button (`.composer-add`): symmetric `90deg * attachments.length` spring rotation (`stiffness: 520, damping: 28`, gentle `1.06` scale when files attached, `weight="regular"` kept constant so `+` never snaps or looks like `X`).
  - Attachment chip remove button (`.attach-remove svg`): active press morph (`rotate(90deg) scale(0.8)` over `Time.1x` `100ms`).
- **`animateView` page & section morphs**:
  - `main <-> settings`: crossfade with subtle translate/scale (`old` 250ms out, `new` 300ms in, `interrupt: "immediate"`). On desktop (`>= 881px`), `.rail` is isolated via `.add(".rail").crop(false).group(false).layout({ duration: 0 })` so the persistent sidebar stays motionless. Composer and `.mwb-anchor` are never `.add()`-ed so the voice outer glow is never clipped.
  - `settings/a -> settings/b`: scoped to `.add(".settings-body").crop(false).group(false)` so the header, tabs bar, and sidebar stay crisp while only section content crossfades.
  - Hash routing preserves back/forward (`popstate` + `hashchange`), deep links (`#/settings/<section>` and legacy `#/settings/hands` → Connectors), focus restoration (settings heading / composer), and panel close. `navigate()` uses `history.pushState` to avoid double-triggering `hashchange`.
- **`animateLayout` micro-morphs**:
  - **Settings tab active pill** (mobile): shared `data-layout-id="settings-tab-pill"` on dedicated `.settings-tab-active-bg` behind `.settings-tab-inner` so the active pill glides smoothly between tabs without distorting icons/labels.
  - **Sidebar active indicator** (desktop): shared `data-layout-id="rail-active-bg"` on `.rail-active-bg` inside `.rail-nav` and `.rail-bottom` links (z-index behind icons/labels/avatar).
  - **Attachment chips**: `data-layout="position"` on `.attach-chip` inside `.attach-strip` (above the composer, so composer height/width never jump) FLIP-animates remaining chips on add/remove (`> 1` remaining on remove), paired with GPU-only `@keyframes chip-enter` (`Subtle.1` 150ms) when adding the first chip.
- **UI sounds (`src/ui-sounds.ts`)**: WebAudio-synthesized, zero assets, soft sine/triangle envelopes with smooth attack/release (no clicks), peak gain strictly `<= 0.08`, per-sound cooldowns + 35ms global gap. Lazy `AudioContext` created/resumed only after the first real user gesture (`pointerdown`/`keydown`).
  - Wired to real call sites: `talkStart`, `talkStop`, `send` (`sendTyped`/`sendStarter`), `panelOpen`, `panelClose` (button/scrim/Escape), `chipAdd`/`chipRemove`, subtle `navigate`, `success` (connector connected, key saved, memory saved, cloud sync, always-on schedules updated, copy ok), and `error` (live connect fail, connector fail, key fail, upload/send image fail, sync/schedule fail, copy fail).
- **Mute, reduced motion & safety guards**:
  - Persisted **Sounds** switch in Settings → **Account** (default ON, `localStorage` key `starfall-ui-sounds`, using existing `SwitchRow`).
  - `prefers-reduced-motion: reduce` disables `animateView`, `animateLayout`, CSS keyframes, AND UI sounds (Account switch honestly shows "Muted").
  - Falls back to instant synchronous route/state updates when `document.startViewTransition` is unavailable.
  - Silent when `document.hidden` is true, before first user interaction, and while voice listening (`liveState === "live" || demoListening`) except `talkStop` to prevent mic feedback loops.
- **Bundle delta**: Baseline main JS gzip `224,448` bytes; post-change main JS gzip `235,782` bytes (`+11,334`, `+5.0%`, animateView/animateLayout from framer-motion/dom; CSS gzip `5,711`).

## ROI removal rule (Shifat 2026-12-20)
"If ROI is less than expected, remove that — this is our ui design."
Score every element: ROI (talk/act/remember/schedule/trust) vs cost
(space/taps/reading/confusion). Below threshold = remove, not hide.
