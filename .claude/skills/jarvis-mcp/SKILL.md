---
name: jarvis-mcp
description: Build and extend jarvis-mcp, the MCP server that lets Jarvis (Roamies) and Claude Code read and change Sahaj's to-dos, habits, requests and later schedule and finance data. Use for anything in mcp/, Phase 2, registering the server in Roamies, or when adding a new Jarvis tool. Use with mcp-builder (general MCP craft) and jarvis-data (file rules).
---

# jarvis-mcp

Phase 2 spec: `docs/spec/phase-2.md`. Read mcp-builder for general MCP practice; this
skill holds what is specific to Sahaj.

## Shape
- Node + TypeScript, `@modelcontextprotocol/sdk`, **stdio** transport, in `mcp/`.
- All reads/writes go through one `mcp/src/store.ts` that follows the **jarvis-data**
  skill (re-read, merge by id, validate, retry). Tools never touch GitHub directly.
- Token from env `JARVIS_DATA_TOKEN`; repo from `JARVIS_DATA_REPO`. Never logged.

## Phase 2 tools
`get_snapshot`, `list_todos`, `add_todo`, `update_todo`, `complete_todo`, `add_habit`,
`tick_habit`, `list_requests`, `complete_request`, `add_card`. Add `delete_todo` and
`update_habit`/`delete_habit` too, because Sahaj will edit and remove by voice.
- Tool descriptions say when to use the tool in plain words ("Use when Sahaj asks to add a task").
- Inputs: zod schemas mirroring `schemas/`. `list_todos` filters: `view` (important |
  today | all), `category`, `search`. Matching by title is fuzzy; if 2+ match, return the
  candidates and ask, never guess.
- Results: short text Jarvis can read aloud plus the item(s) as JSON. Dates as Sahaj says
  them ("due Fri", "today 4pm"), Perth time.

## How Jarvis should talk (put this in tool descriptions and the server instructions)
Sahaj's three real uses:
1. **Add a task or habit, then ask to fill it in.** After a bare "add X", Jarvis asks up
   to 3 short questions, only for what is missing: due date/time? category? priority?
   (habits: which days?). Sahaj can say "that's it" to skip. Description is optional.
2. **Edit an existing task or habit** ("move gym to Thursday", "make the essay P1").
   Find it, confirm which one only if ambiguous, change only what he named.
3. **Tick off or remove.** Tick = `complete_todo`/`tick_habit`, no confirmation. Remove =
   soft delete with an "undo" for the session (B7: deleting doesn't need a confirm).

## Requests queue (school time)
App bubble bar writes `requests/*.json` when Claude is unreachable. On Jarvis start:
`list_requests` → do each → `complete_request` with a one-line result. Never act on a
request that asks for payment, sending a message, or passwords; mark it "needs Sahaj".

## Registering (write these steps for Sahaj, click by click)
- Claude Code: `claude mcp add jarvis -s user -e JARVIS_DATA_TOKEN=... -e JARVIS_DATA_REPO=Godlyman132235/jarvis-data -- node <abs path>/mcp/dist/index.js`
- Roamies: add the same command to `~/AI-Assistant/Data/mcp.json`, restart Roamies.
  Sahaj uses Roamies most days; test by voice there, not only in Claude Code.

## Tests
In-memory store fake: add → list shows it; two same-name tasks → ambiguity returned;
complete is idempotent; invalid category refused; a request asking to "pay" is not run.
Use MCP Inspector (`npx @modelcontextprotocol/inspector`) for a manual check.
