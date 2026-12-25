# Phase 9 — Jarvis upgrades (Roamies fork)

> **Replaced (21 Dec 2026).** History only. The current plan and its step cards are in `~/Developer/roamies-jarvis/docs/sahaj/plan/` (start with `LOG.md`).

Starts only after phase 8 works. Clone `github.com/KenKaiii/Roamies` into its own folder
next to this one (e.g. `~/Developer/roamies`) — **never inside the vault**. Read Roamies
`AGENTS.md` first; ask Sahaj before forking. Keep changes in clearly marked files so
upstream merges stay possible.

- **Reply panels:** every text answer opens a persistent panel (reuse the draw tool's
  window) anchored top-left; new panels stack downward; close button; "close all" voice
  command. Replaces the 5-second speech bubble.
- **Voice:** speaking rate setting, ~15% slower than now (default ~0.85x; Sahaj tunes).
- **Character:** default bottom-right; draggable; hide/show via menu, hotkey and voice;
  auto-hide when the frontmost app is fullscreen video or a game, reappear after.
- **Evidence tabs:** tool that opens source URLs for research answers (max 5 per answer).
- **Brain folder (B7):** `jarvis-brain/` next to the Roamies clone, with `skills/` (one
  folder per skill, Claude Code skill format), `context/` (who Sahaj is, goals,
  preferences — short files) and `memory/` (dated facts Jarvis learns). Jarvis loads only
  the file index at start and opens a file when the prompt needs it. `snapshot.md` stays
  the daily-state file.
- **Context:** session start loads `snapshot.md` (<=1 page) as a fixed, cache-friendly
  block; deeper data via MCP tools only when needed. Log tokens per request for one week
  before and after; report.
- **Permissions (00-core B1.7):** no limits on the laptop except never handling passwords
  and a one-tap OK before any payment or any message/email sent to someone. Enforce in
  Roamies `safety.mjs` with tests.
- **CMC trades:** tool that searches Gmail for CMC confirmations and proposes `add_lot`
  entries for Sahaj to approve — on Jarvis's first start each day and on request.

**Checks (Sahaj):**
- [ ] answer stays in a top-left panel until closed
- [ ] character hides during a fullscreen video
- [ ] research question opens source tabs
- [ ] token log shows a drop
