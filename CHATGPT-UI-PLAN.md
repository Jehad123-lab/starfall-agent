# Starfall Agent — ChatGPT pattern plan (round 2, 2026-12-20)

Screenshot attempt: headless Chromium to chatgpt.com failed in this VM
(ERR_TUNNEL_CONNECTION_FAILED, same VM network limit as before); signed-in
Muse-browser screenshots need parent browser task. Patterns below verified
from current interface tours/teardowns (sidebar/history, composer with
attach/voice/send→stop, top model bar, suggested prompts, empty state
"Where should we begin?" + one composer). Patterns only — no ChatGPT
branding, logo, assets or trade dress. Starfall identity: Shade-DS
#121315, two diagonal bars.

## Pattern map: ChatGPT -> Starfall
| ChatGPT pattern | Starfall adaptation | ROI |
|---|---|---|
| Left sidebar: new chat, search, history, projects, scheduled, apps, account | Desktop: quiet left rail (New, Hands, Memory, Schedules, Account). Mobile: rail hidden, same items as quiet rows under thread | Everything one tap, nothing competing with Talk |
| Empty state: one question + one composer, almost nothing else | "What should I do?" + small two-bar art + 3 example chips + composer | First talk = 1 tap |
| Bottom pill composer: + tools, text, mic/voice, send arrow | Pill composer: type field, Talk (voice) primary, send arrow when typing, stop square while working/listening | One input for everything |
| Send turns into Stop while answering | Talk/Send -> Stop; barge-in by voice anytime | User always in control |
| Suggested prompts / starter pills | 3 real-task chips (open app, remind, what can you do) | Teaches by example |
| Quiet top bar: model menu left, share/account right | Top bar: two-bar mark + Starfall Agent, right: plain status + GitHub sign-in/avatar | Status at a glance |
| User bubble right, assistant plain left, actions under reply | User bubble right; Starfall plain left, no "Starfall:" prefix; confirm Allow/Cancel inline only when risky | Thread reads like conversation |
| Composer grows, Enter sends | Same; Shift+Enter newline desktop | Familiar |
| History list in sidebar | Activity/recent in rail/rows, latency trail quiet mono | Proof without clutter |
| Settings/personalization/memory in account | Memory + Schedules rows, On (default), toggles inside | Defaults on, opt-out |
| Voice mode entry in composer | Talk button is voice mode; listening pulse dot + plain status | Voice first |

## Rules
ROI-first. Reduce cognitive load + interaction cost. No duplicates:
each fact once. Cleaner humane shorter copy. Mobile M02s first,
44px+ targets. Keep: Decision 2 parallel dispatcher, MCP hands,
memory/scheduling default on, GitHub OAuth, BYOK free key.

## ROI removal rule (Shifat 2026-12-20)
"If ROI is less than expected, remove that — this is our ui design."
Every element/section/copy block scored: expected ROI (helps talk /
act / remember / schedule / trust) vs cost (space, taps, reading,
confusion). Below threshold = REMOVE, not hide. Removed items listed
with ROI reason in report.
