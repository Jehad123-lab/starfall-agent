# Starfall Agent

**Talk, and it helps. Free on your weak phone — no cloud rent, no robot talk.**

Live: https://starfall-agent.vercel.app · Repo: https://github.com/shifatmasud/starfall-agent

(Old https://starfall-voice.vercel.app kept as alias if Vercel domain alias remains.)

Starfall Agent is a **humane voice agent** and an installable **PWA**. Voice
alone is sufficient; eye/mouth helpers are optional and deferred.
You can speak Bengali or English to it, and it matches your language
while it helps.

## Formula

**Gemini Decision 2 + Gemini 4 Live + MCP SDK client/host +
Time/Date/Event Scheduling System + GitHub OAuth + Cloud Persistent
Portable Memory on Vercel = Starfall Agent**

## Two lanes, in parallel

```
YOU SPEAK ──► GEMINI 4 LIVE (ears + mouth) ──► talks back, barge-in
                    │ propose_action (intent only)
                    ▼
              DECISION 2 (brain + hands dispatcher)  ∥ runs in parallel
                    │ choice / noul / score:
                    │ act now · ask confirm · wait · do nothing
                    ▼
              EXECUTOR ──► MCP functions: DroidPod · WinPod · BrowserPod
                    │      any MCP server · memory · scheduling
                    └──► progress events ──► Live speaks: "Got it… Done."
```

- **Gemini 4 Live (`gemini-4-live`) is ears + mouth only.** It listens,
  talks back like a person, shows transcripts, and can be interrupted
  mid-sentence. When you want action, it emits one `propose_action`
  intent. It never executes tools itself.
- **Gemini Decision 2 (`gemini-decision-2`) decides and executes, in
  parallel to the voice loop.** It receives your intent, a compact
  memory summary, schedule/event context, and the available MCP tool
  catalog, then decides with choice/noul/score: act now, ask confirm,
  wait, or do nothing. The executor API then calls the chosen
  functions/MCPs. Read-only tools run in parallel; writes serialize
  per hand. Progress events stream back and Live speaks short humane
  updates without blocking listening. Say stop/cancel anytime —
  Decision 2 re-decides.
- **Latency trail:** the activity feed timestamps heard → decided →
  tool started → done → spoken, so parallelism is visible, not claimed.
- **Honest fallback:** if Decision 2 is unavailable, intent is queued
  and Starfall says so plainly. Risky tools never run on a guess.
  No-key demo mode uses a labelled local matcher, safe tools only.

**Hands are your existing pods, already MCP servers — no rebuild:**
DroidPod (Android) · BrowserPod (browser) · WinPod (Windows), any
remote MCP server you paste by HTTPS address (for example
`https://your-mcp.example.com/mcp`), Playwright MCP, Filesystem MCP
read-only. Pair in the UI with endpoint + token, scopes, allowlist,
pause/revoke, log. Private MCP addresses stay on your device — never
in this repo.

Built to kill OpenAI Skydive where it cannot go: weak Android phones,
anyone who cannot pay premium plans, and anyone who does not want
their whole desktop streamed to the cloud. (Skydive reached Windows
on 18 Dec 2026 — it is strong, and expensive.)

## Why this wins

- **Real voice, humane:** barge-in, natural turn-taking, 2,000+ preset
  voices, transcripts shown, short confirmations, never robotic.
- **Decision brain:** Decision 2 (~120–170ms claimed, $0.10/1M input,
  $0 output, free tier) picks and validates every action before it runs.
- **$0 to start:** bring your own free Gemini key from AI Studio.
  Live paid tier is about **$0.005/min in + $0.018/min out**; the free
  tier covers starting. No key = labelled demo mode at $0.
- **Weak devices welcome:** lite installable PWA, MCP SDK lazy-loads
  on first pairing, no camera by default, no desktop streaming.
- **Trust control:** allowlist + scopes first, Decision 2 decides,
  destructive send/delete/pay needs your spoken yes — never silent.

## Memory — cloud persistent portable (Vercel)

Starfall remembers what helps: profile, preferences, routines, people,
places, approved summaries, corrections. See, edit, forget, export or
import anytime. Secrets are refused; transcripts are never stored.

**Memory lives in your Vercel cloud, encrypted. Only your devices can
read it.** Local IndexedDB cache syncs ciphertext to a private Vercel
Blob store through `/api/memory`; a sync code derives the vault and
key on-device. Same code on another device joins the same memory.
Optional extra sync through your own MCP memory server. Before each
Live session a compact summary joins the voice context, and Decision 2
gets memory context for every dispatch.

## Scheduling + 24/7 cloud automation

Say "every weekday 9am open WhatsApp", "tomorrow 7pm remind me to
call home", or set event schedules that poll a paired read tool
(new mail, notifications, calendar).

- **On device:** schedules run while Starfall is open/installed.
- **24/7 cloud (opt-in):** turn on "24/7 cloud automation", mark
  schedules "24/7 cloud", and the Vercel executor runs them every
  ~5 minutes (GitHub Actions OIDC cron + Vercel daily backup) even
  when the app or phone is closed. Web Push notifies you. The same
  Decision 2 dispatcher decides server-side when you opt into the
  encrypted cloud key vault; without it, safe actions only —
  reminders push, read-only tools may run, risky steps queue a push
  confirm. Quiet hours 21:30–06:30 hold reminders. Pause-all,
  idempotency keys, run history, and per-schedule opt-in included.
  MCP tokens for cloud runs are AES-GCM encrypted at rest in your
  Vercel store, never logged or returned.
- Honest limit: ~5-minute granularity, push needs notification
  permission, and a closed browser still cannot speak — it pushes.

## GitHub OAuth + Starfall Agent as MCP host

Sign in with GitHub (`read:user` only, state + PKCE, httpOnly signed
session, access token discarded after profile read) so memory and
schedules follow your account. GitHub finds your vault; the sync code
is still the key that can read it.

Starfall Agent is also an MCP server at `/api/mcp-server` (memory
recall/remember, schedule create/list, speak/confirm queue), so other
agents can use Starfall Agent. MCP SDK client + host, both ways.

## BYOK + privacy

- One free Gemini key powers Live + Decision 2. Paste it in the UI
  only — encrypted on-device, sent only to Google, ephemeral token
  tried first so the key stays out of the voice connection address.
- **Free Gemini key: $0, but Google may use free-tier data to improve
  its products. Paid key: Google does not use that data to improve
  its products.**
- Mic audio streams only while a session is open. Camera is never
  asked for in this version. No secrets in the repo; a guard script
  (`scripts/check-private.mjs`) fails the build on private-URL or
  secret patterns.

## Install + test

1. Open https://starfall-agent.vercel.app on your phone, install it.
2. Get a free key at https://aistudio.google.com/apikey — paste in
   the UI only, never in chat.
3. Pair DroidPod (its HTTPS MCP address + token), tap **Talk to
   Starfall**, say one safe thing: "What can you do?" then one real
   phone action. Watch the activity feed latency trail.
4. Optional: generate a sync code (cloud memory), sign in with
   GitHub, turn on 24/7 cloud automation for a test reminder.

```bash
npm install
npm run dev        # demo mode works immediately
npm run build      # production build (includes private-pattern guard)
```

Deploy: import the repo to Vercel. HTTPS is required for install,
mic, push, and service worker. Env: `AUTH_SECRET`, `CRON_SECRET`,
`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, Blob store
token, and GitHub OAuth `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`
(callback `https://starfall-agent.vercel.app/api/auth/callback`; keep the old starfall-voice callback registered too if that alias stays).

## Honest limits

- First real Live session + DroidPod pairing are the live test — the
  shapes are docs-verified, failures surface plainly, never fake success.
- Live sessions are time-boxed by Google (~10 min); tap talk to reconnect.
- PWA cannot tap other apps alone — pods do that. No screen-off listening;
  24/7 cloud pushes instead of speaking.
- Cloud automation granularity is ~5 minutes; event polling is
  best-effort. Decision 2 server dispatch needs the opt-in cloud key vault.

## Roadmap

1. Eye/mouth intent helpers as optional secondary signals into Decision 2.
2. Session resumption + context compression for long Live sessions.
3. Full 2,000+ voice browser via the Voices API.
