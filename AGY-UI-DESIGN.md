# Starfall Agent UI design

Designed by AGY CLI, model `gemini-helium-high` (Gemini Helium High), 2026-12-20.
ChatGPT patterns adapted, no branding/assets copied: conversation thread,
bottom composer, minimal chrome, suggested prompts, quiet status/history.
Shade-DS dark tokens (#121315 family), ROI-first, Talk first, no duplicates,
short humane copy. Memory + 24/7 scheduling on by default per GitHub account.

## Nano Banana image prompt (written by AGY Helium)
Clean, minimal, premium UI empty-state visual for a humane voice agent on a
solid matte Shade-DS dark #121315 background. Centered in the upper third,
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

## Spec (AGY Helium, condensed as implemented)
- Mobile: 52px top bar (logo, name, quiet status), thread/empty state with
  visual + greeting + 3 prompt chips, sticky bottom pill composer
  (Message… + one Talk/Send/Stop button), quiet summary rows below:
  Hands, Memory, Schedules, Voice, Free key, Activity.
- Desktop: same 760px centered thread, minimal chrome.
- States: idle (no status), listening, working, confirm inline, error plain.
- Remove/merge: header pills, hero card, separate Send, setup pair duplicate,
  More wrapper, How-it-works section, repeated explanations.
- Taps: first talk 1, sign in 1, pair paste+1, schedule by voice 1.

## ROI removal rule (Shifat 2026-12-20)
"If ROI is less than expected, remove that — this is our ui design."
Score every element: ROI (talk/act/remember/schedule/trust) vs cost
(space/taps/reading/confusion). Below threshold = remove, not hide.
