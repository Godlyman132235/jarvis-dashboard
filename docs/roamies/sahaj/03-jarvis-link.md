# 03 Jarvis link (Roamies <-> Jarvis dashboard)

Status: **Decided 9 Dec 2026: Option A now, Option B later** (replaces his 26 Nov "bar stays a plain queue" decision).
The "malleable" dashboard part below still needs his yes before any code.

## What exists today (dashboard repo, merged)
- `jarvis-mcp` (dashboard `mcp/`): tools Roamies already uses through `~/Roamies/Data/mcp.json`:
  get_snapshot, list/add/update/complete_todo, add/tick_habit, snooze_alerts, list/complete_request, add_card,
  list/add/move/delete_block, find_free_time, get_quote, get_stats, watch_ticker, add_lot, get_map_events, get_hotspots.
- The dashboard's bottom "Ask Jarvis" bar saves each ask as `requests/<id>.json` in the private `jarvis-data` repo
  (`status: pending|done`, `result`). It never calls an AI itself.
- Roamies does those requests only when told "Jarvis, check my requests".

## Goal
Type in the dashboard's bottom bar and have Roamies do things only it can do (use the Mac, open apps, research,
run jobs), with the answer showing back in the dashboard. Plus a more "malleable" dashboard (below).

## Options for the bar -> Roamies (all free)
**A. Auto-pickup queue (recommended).** Keep the request files. The fork checks `jarvis-data/requests` every minute
while it runs (and at start), does each pending ask, and writes the answer back with `complete_request`.
The bar shows "Jarvis is on it" then the answer. Works from the iPhone and at school too (the ask waits until the Mac
is on). Small change in Roamies (a timer + the existing MCP tools), almost none in the dashboard.
Cost: up to ~1 minute delay; only works while the Mac and Roamies are on.

**B. Fast lane on the Mac.** The fork opens a private local address (only this Mac can reach it, with a secret key)
that the dashboard's Mac app calls directly, so the answer comes back in seconds. Mac app only, not the iPhone.
More code and more to secure. Best added later on top of A.

**C. Command-line hand-off.** The dashboard's Mac app starts `Roamies --ask "..."`. Upstream's `--ask` only opens
the typing box and doesn't pass text, so it needs fork changes, and answers can't come back to the dashboard.
Not recommended.

Rules for any option: the approvals in 02-behaviour-rules.md still apply (payments, messages to others, deletes ask
first). Asks from the bar are treated as typed by Sahaj only when they come from his own jarvis-data repo.

## "Malleable" dashboard (add, analyse, remove)
What it would mean, so Sahaj can confirm:
- A `layout.json` in jarvis-data lists the home sections and pages (order, shown/hidden, size).
- New jarvis-mcp tools: `get_layout`, `add_section`, `hide_section` (removing = hiding, always undoable, data kept),
  `move_section`, `add_page` (a new page built from cards, charts, lists and tables).
- The app draws only from a fixed set of safe building blocks. Jarvis picks blocks and fills them with data;
  it never writes code into the app (dashboard rule: "cards are data, no model-written code in the app").
- "Analyse": Jarvis reads the snapshot and what Sahaj uses most, then suggests changes as a card; he taps OK.
- A Settings -> Layout page shows the history with an Undo button.

## Recommended path
1. Option A queue auto-pickup in the fork.
2. Layout tools + layout.json in the dashboard (Phase 9 work).
3. Option B only if the 1-minute wait annoys him.
