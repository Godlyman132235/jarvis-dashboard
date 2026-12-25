---
name: roamies-upgrade
description: Change Sahaj's Jarvis (a fork of Roamies) in Phase 9 - persistent memory between sessions, far fewer Allow prompts, lower token use for small jobs, casual-mate voice, reply panels, character and evidence tabs. Use for any work in the Roamies fork, jarvis-brain/, Roamies safety.mjs, or Jarvis's prompts.
---

# Roamies upgrade (Jarvis)

**Current plan (from 21 Dec 2026): `~/Developer/roamies-jarvis/docs/sahaj/plan/LOG.md`. Read it first. It wins over anything below
that differs; its step tracker shows what is already built, and `steps/` holds a card for each step still to do. The list below is the older
Phase 9 plan: most of it is built, and there is no `jarvis-brain/` folder (memory, profile and skills live in `~/AI-Assistant/`).**

Spec: `docs/spec/phase-9.md`. Start by reading Roamies `AGENTS.md`. Fork lives next to the
app code (never in the vault). Keep changes in clearly marked files so upstream updates merge.
Sahaj uses Roamies most days and can describe problems but not fixes: explain every change
in plain words and give him a click-by-click test.

## Fix his 3 complaints first (in this order)
1. **"It can't retain context."** Add `jarvis-brain/`:
   - `context/` short files: who Sahaj is, goals, preferences (≤1 page total).
   - `memory/YYYY-MM.md`: dated one-line facts Jarvis learns ("prefers summaries first").
     Jarvis writes a line when Sahaj says something worth keeping or says "remember".
   - `snapshot.md` from jarvis-data (today's state). Session start loads: index of brain
     files + context + snapshot, as one fixed cache-friendly block. Everything else is
     opened only when the question needs it.
2. **"It keeps asking me to press Allow."** In `safety.mjs` (with tests), allow everything
   without asking **except**: any payment or purchase, sending a message/email/post to
   someone, and deleting anything (files, to-dos, habits, schedule blocks, reminders; Sahaj, 18 Dec 2026). Those get a
   one-tap OK. Passwords are never handled at all. Remove every other confirm prompt.
3. **"It uses a lot of tokens for small jobs."** Route by size: small jobs (add a to-do,
   tick, open an app, quick fact) use a fast small model and no brain files beyond the
   snapshot; only research or multi-step work uses the big model. Cap tool output fed back
   to the model (summarise long results). Log tokens per request for a week before and after,
   and show Sahaj the drop.

## Then the planned changes (B7/B4)
- **Voice personality: casual mate.** Short, friendly, plain words, Aussie-neutral; finance
  terms explained in brackets; no butler talk. Speech ~15% slower.
- Reply panels top-left, stacking downward, stay until closed; "close all" voice command.
- Character bottom-right, draggable, hide/show by menu, hotkey and voice; auto-hides during
  fullscreen video or games.
- Evidence tabs: research answers open up to 5 source tabs.
- Research skills (company-research, finance-news-sentiment, unbiased-news, earnings-preview,
  thesis-tracker, catalyst-calendar) copied into `jarvis-brain/skills/`; house rules apply
  (ask summary or full report, both sides, no advice).
- jarvis-mcp registered in `~/AI-Assistant/Data/mcp.json` (jarvis-mcp skill).
- CMC trade emails: first start each day + on request, propose lots for Sahaj to approve.

## Tests
safety.mjs: purchase, send email and delete ask; password reads are blocked; open app, edit file don't ask.
Memory: tell Jarvis a fact, restart, ask about it. Token log shows the before/after.
