# Settings cognitive-load RCA — 2026-12-21 13:27 Dhaka

Shifat: "Settings have too much cognitive load. Fix"
Before screenshots: `~/workspace/starfall-ux-shots/settings-load-1327-before/`
(mobile 390x844 all 7 sections + tall connectors/memory/schedules/account)

## What a human perceives (root causes)

1. **7 scrolling tab pills, clipped both sides** on every section. Hidden
   sections must be remembered/guessed; Install's selected tab is off-screen.
   The nav itself is the biggest load. ChatGPT/iOS settings = a simple list,
   tap one row, see one thing.
2. **Connectors = 6 identical forms stacked** (Phone/Computer/Browser/Other
   app/Web automation/Files): 6 inputs + 6 Connect + 6 "More options" +
   Add connector + For builders. ~20 choices, all "Not connected".
3. **Memory = everything at once**: 3 unexplained toggles, add-memory form,
   other-device code, other-apps download/upload + 2 toggles + Get/Send,
   Forget everything. ~15 controls, no grouping hierarchy.
4. **Schedules = 4 toggles + form + Automatic** before the user even has one
   schedule. Advanced switches precede the main job (add a schedule).
5. **AI key**: two grey paragraphs before the input; Save above Get free key
   (wrong order for a new user, who has no key yet).
6. **Account (signed out)**: one grey sentence + Sounds, then void. No clear
   primary action. Sounds description orphans "actions." on its own line.
7. **Activity / Install**: near-empty screens with the full tab strip —
   chrome heavier than content.
8. Every section repeats "Settings" title + tabs + grey sub-line + right
   meta ("0 saved", "Not set") — same weight, weak hierarchy. Spacing is
   uniform, so nothing looks more important than anything else.

## Fix direction (Helium codes, Muse orchestrates)

- **List-first settings (mobile)**: `#/settings` = one calm list — icon,
  label, one-line status, chevron — for Connectors, Memory, Schedules,
  AI key, Account, Activity, Install app. Tap row → that section only,
  header = back + section name. No tab strip on mobile (kills clipping).
  Desktop keeps the left rail. Deep links `#/settings/<section>` unchanged;
  `#/settings/hands` compat unchanged; sidebar links unchanged.
- **Connectors**: rows first (name + status + chevron); tap expands that
  one connector's link input + Connect + More options. Only one expanded
  at a time. Connected connectors stay visible with status. Builders
  presets (Web automation, Files) + Add connector + For builders behind
  one "More connectors" disclosure.
- **Memory**: 3 toggles each get a one-line plain description. Add-memory
  form behind "Add a memory" disclosure (or shown only when list empty).
  "Use on another device" and "Other apps" collapsed disclosures.
  Forget everything stays at bottom, quiet.
- **Schedules**: main job first — add-schedule input at top. Toggles
  grouped below under "Always-on" with descriptions; Pause/Notifications
  in same group; Automatic stays collapsed.
- **AI key**: one short line, input, then Get free key (primary for new
  users) / Save. Privacy line shortened, kept honest.
- **Account**: clear primary action when signed out (Sign in with GitHub
  if configured; else plain line), Sounds row copy shortened so no orphan
  wrap ("Tones for talk and actions.").
- **Generous spacing + high contrast hierarchy** (queued 13:15 pass):
  bigger section spacing (Shade Space tokens), title > label > description
  contrast steps, primary action visually first. 1px custom borders only,
  dividers reuse button border token. No plain CSS borders, no idle
  shadows, fade only with blur, English only, Shade-DS Theme.tsx tokens,
  Phosphor icons, familiar ChatGPT patterns.
- Remove low-ROI repetition: drop per-section grey sub-line + right meta
  where the list status already says it; keep honest safety lines.

## Verify

- After screenshots same states (mobile list + each section + desktop),
  tab clipping gone (no mobile tab strip), Sounds no orphan wrap.
- Build passes, push, Vercel deploy, live bundle = local, auth defaults on.
