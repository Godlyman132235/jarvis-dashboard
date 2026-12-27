# Phase 2 — Jarvis connection

`jarvis-mcp` tools: `get_snapshot`, `list_todos`, `add_todo`, `update_todo`,
`complete_todo`, `add_habit`, `tick_habit`, `list_requests`, `complete_request`,
`add_card`. Register in Claude Code and `~/AI-Assistant/Data/mcp.json`.

**Ask Jarvis bar (B7, overrides the old thin bar):** a small floating rounded "bubble"
search bar at the **bottom of the screen** (like the Claude iPhone widget), on both Mac
and phone. When Claude is unreachable (school network, offline) it saves the ask to
`requests/`.

Snapshot script v1 (to-dos + habits) → `snapshot.md`.

**Checks (Sahaj):**
- [ ] "Jarvis, add 'back up photos' to AI" appears in the app
- [ ] a request typed in the app gets done when Jarvis next starts

**Built 25 Nov 2026 (decisions from the vault Phase 2 Plan, section 6):**
- 25 Dec 2026 (J02): what you send from the bar also shows in a quick chat above it (`app/src/ask/QuickChat.tsx`,
  saved as an ordinary chat). Until a brain is connected (`connectBrain` in `chat/store.ts`) it still files a request
  as below; once one is, the brain answers in the chat and no request is filed.
- `requests/<id>.json` = `{id, text, created, device, status: pending|done, doneAt, result}`, one file
  per ask (schema `schemas/requests.request.schema.json`). The app always files a request; it never
  calls Claude.
- `jarvis-mcp` lives in `mcp/` (MCP SDK v2, stdio), token from the macOS Keychain item
  `jarvis-mcp`/`github`. Read-only: `get_snapshot`, `list_todos`, `list_requests`. Every write is
  validated against `schemas/` and re-reads before writing. Snapshot: `jobs/snapshot.ts`; write
  tools refresh `snapshot.md`.
- Cards: `docs/spec/cards.md`, validator `mcp/src/cards.ts`.
- Deleting (J102, his answer 26 Dec): `delete_todo`, `delete_habit`, `delete_block` take two calls. The first
  changes nothing and names what would go; the second carries the `ok` from that answer, after his yes. One item
  each time. In Jarvis chats a delete is a proposal with its own two taps (`docs/chat-protocol.md`, version 2).
- Roamies picks up requests when told "Jarvis, check my requests" (skill
  `~/AI-Assistant/Skills/jarvis-requests`). Automatic pickup at start needs the Phase 9 fork.
