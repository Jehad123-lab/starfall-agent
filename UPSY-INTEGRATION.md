# Upsy integration — ready for Helium (quota reset ~14:54 Dhaka 2026-12-21)

Shifat: "Add special upsy sdk integration." + "So anyone can paste api key of upsy to connect to upsy account or ooauth log in"
Both routes. Anyone connects own Upsy account.

## Verified research (2026-12-21)
- Docs: https://upsy.ai/guides/upsy-api , https://upsy.ai/docs
- Public MCP endpoint: https://upsy.ai/connect (Streamable HTTP) — public, safe in code. NEVER any private bridge URL/token.
- OAuth 2.1 PKCE S256, dynamic registration https://upsy.ai/api/oauth/register, authorize https://upsy.ai/oauth/authorize, token https://upsy.ai/api/oauth/token, metadata https://upsy.ai/.well-known/oauth-protected-resource/connect + /.well-known/oauth-authorization-server (both curl-verified 200). Access 15min, refresh 30d.
- API key: Upsy Assistants > Add assistant > Your code, or Settings > API keys. Starts upsy_sk_, shown once, 90d default expiry. SDK @upstash/upsy is server SDK (new Upsy({apiKey}), listTools/call); browser PWA equivalent = MCP client to https://upsy.ai/connect with Authorization Bearer key. Docs warn key not for browser code; Starfall BYOK: user pastes own key in UI, encrypted on-device vault only, honest UI note "Key stays on this device", prefer read-only key.
- Tools: Gmail, Calendar, Drive, Slack, LinkedIn, memory, files, browser, connected apps.

## Helium implement
1. MCP_PRESETS first: Upsy, https://upsy.ai/connect, note "Gmail, Calendar, Drive, Slack, LinkedIn, memory and files in one place."
2. Special Upsy card in Connectors: hide raw URL input, two routes: primary "Sign in with Upsy" (startOAuth, always visible when not connected) + paste API key password input placeholder "Paste Upsy API key (upsy_sk_…)" Connect tests via testMcp. Helper: "Get a key in Upsy: Assistants, Add assistant, Your code. Key stays on this device." Keep Pause/Disconnect/permissions/tools. English only, Shade-DS, 1px custom borders, generous spacing/high contrast, no idle shadow.
3. OAuth fixes: discoverOAuth try path-specific /.well-known/oauth-protected-resource<pathname> first then root; registration grant_types include refresh_token; store refresh+expiry in vault; token exchange include resource; refresh once on 401 if available. Don't break generic connectors.
4. inferScope Upsy names: send_message/slack_send_message/linkedin_post = send ask-first; delete = delete; search_threads/memory_read = read.
5. README Upsy section both routes + on-device note. check-private clean. npm run build pass. Screenshot connectors mobile. Push via established Upsy push_files route, Vercel deploy, live verify bundle contains Upsy preset + Sign in with Upsy.


## Update 2026-12-21 — server-side only, zero split

Shifat: "It should be same server. No need extra cloud. No need client
side." Supersedes the two-route design above: one Connect Upsy tap ->
server OAuth (`api/upsy.ts`, chaining GitHub sign-in if needed), token
encrypted on the server per account, browser speaks MCP to `/api/upsy`
and never holds a credential. No API-key paste, no client OAuth, no
second cloud step. Same grant for live app + 24/7 executor.
