# Starfall Agent — Visual RCA (2026-12-21 09:52 Dhaka)

Rule (Shifat): "SS & RCA visually. Never touch code until visual understood whats perceived wrong for humans."
Phase 1 screenshots: `~/workspace/starfall-ux-shots/polish-0952-before/` (mobile 390 + desktop 1280, main/composer/panel/thread/settings all routes + measurements.json).
No code was touched before this RCA. Fixes map 1:1 to IDs below, coded by AGY Helium only.

## Composer / textbox trimming
- **RCA-01 (high) Parent size changes on typing.** Empty composer 70px tall; typing 1 line on desktop shrinks parent to 58px, textarea widens 634→646 (mobile 232→244). Cause perceived: Talk button 56px swaps to Send 44px. Human sees the pill jump/shrink when first character typed. Fix: fixed action slot 56×56 always; Send/Stop/Talk same size; parent height only grows by whole text lines.
- **RCA-02 (high) Textbox not optically trimmed.** Placeholder sits low in 70px pill; + icon center, placeholder baseline, mic center form three different optical lines. Textarea 44px inside 70px pill with uneven top/bottom air. Fix: single-line state pill height = action slot + symmetric padding; textarea line-height/padding trimmed so cap-height centers with icons.
- **RCA-03 (med) Focus ring fights the pill.** Thick blue outline doubles border, radius mismatch at corners, looks like error state. Fix: subtle Shade-DS focus (border brighten + soft shadow), same radius, no size change.
- **RCA-04 (med) Multiline top clipping feel.** First line touches top curve; descenders (gyjpq) tight; text column starts far right (73px) leaving dead left column while + floats bottom. Fix: top padding = bottom padding, text inset aligned to + slot, scroll fade not hard clip.
- **RCA-05 (low) Heading/composer group floats high** with huge void below on mobile; optical center is above true center, bottom half empty. Fix: group optically centered (slightly above middle is fine, less extreme), balance top/bottom whitespace.

## Optical alignment
- **RCA-06 (high) Panel "New" centered** while every other row left-aligned; icon+label float mid-panel. Perceived as broken row. Fix: same left inset/icon column as Hands/Memory rows.
- **RCA-07 (med) Panel icon/label baseline drift.** Phosphor icons sit slightly low vs label cap-height; rows look wobbly. Fix: icon box fixed 20px, align center, label line-height trimmed.
- **RCA-08 (med) Settings header cluster.** Back arrow, gear, "Settings" have uneven gaps; gear optically smaller than text; brand row above duplicates. Fix: one header row, consistent 8px gaps, remove duplicate brand in settings (mobile), align back with content inset.
- **RCA-09 (med) Duplicate headings.** "Settings" + tab + section heading ("Hands") = same word 3×. Cognitive duplicate. Fix: section heading removed where tab/rail already names it; keep status count right-aligned.
- **RCA-10 (low) Logo bars vs wordmark** baseline: bars taller than cap height, wordmark sits low. Fix: bars height = cap height, center optically.

## Balance / proportion
- **RCA-11 (high) Pair/Save/toggle pills are ovals.** Shade-DS S button (32px) stretched by min-height/padding to ~56px tall, tiny 11-12px label floating in big white oval. Dominates screen, unbalanced vs 44px inputs. Fix: use M size (44px) with correct label size, width by content + padding, never stretch height.
- **RCA-12 (high) Input text oversized + clipped.** Settings inputs ~20px text, placeholder clipped at right edge ("WhatsAp", "No MCP memory se"), select chevron crowding. Fix: 16px input text, right padding reserved, ellipsis, select full-width rows on mobile instead of squeezed halves.
- **RCA-13 (med) Toggle pills look like primary CTAs.** "Memory on / Cloud on / Auto-remember on" three giant white pills = visual shouting for default-on states. Fix: quiet switch rows (label left, switch right), state color subtle.
- **RCA-14 (med) Monospace hint text** ("Nothing saved yet.", cloud-key note) reads like code/debug, breaks humane voice. Fix: same sans, muted.
- **RCA-15 (med) Tabs cut off right** with half pill visible, no fade/scroll cue; selected tab (Account/Key) off-screen on load. Fix: scroll selected into view, edge fade, smaller tab height.
- **RCA-16 (low) Desktop settings content** left-hugging with large right void; rail "New" centered, X close on persistent rail confusing. Fix: content max-width centered in stage, New left-aligned, no X on desktop persistent rail.
- **RCA-17 (low) Panel too wide + weak scrim** (295/390), bright mic circle peeks and competes. Fix: panel ≤82vw/300px, stronger scrim dim.
- **RCA-18 (low) Thread:** menu button square selected bg vs round language; user bubble radius/padding heavy; assistant text full-bleed left edge vs composer inset mismatch. Fix: align thread inset with composer, bubble padding trimmed.

## Interaction states / layout shift
- **RCA-19 (high) State swaps resize parents** (RCA-01 measured). Also success label, toggle on/off text width, tab selected weight must not reflow. Measured press states: no size change (transform-only OK). Fix: fixed slots, reserved label space, font-weight constant, border-box everywhere, success check overlays not replaces width.
- **RCA-20 (med) Hover/tap scale on full-width rows** would shift neighbors visually. Fix: scale only small buttons; rows use background state layer only.

## Verified OK (do not regress)
- Press states transform-only, zero parent resize measured.
- Settings natural scroll, tap targets ≥44, real GitHub avatar, defaults on.
