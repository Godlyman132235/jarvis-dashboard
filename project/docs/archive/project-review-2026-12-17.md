# Project review: files and folders (17 Dec 2026)

A snapshot from 17 Dec 2026. Claude only looked; nothing was fixed, moved or deleted.

**Overall grade: B-.** Your folders are well organised, but several notes describe the project as it was weeks ago, and some recent work exists only on this Mac.

| Area | Grade | Why |
|---|---|---|
| Folder layout | A- | App, assistant, data and notes are cleanly separated |
| START HERE | A- | Every shortcut works, and `MAP.md` is in plain English |
| Rules for Claude (`CLAUDE.md`) | B | Good map, but no "what we're doing now" |
| Notes being up to date | D | Finished work is still marked "planned" |
| Backups and tidiness | D | Work not on GitHub, and the disk is 98% full |

## What's right
- **The spec is short and split by phase**, so Claude reads little.
- **The build log is kept up to date**, and records causes as well as changes.
- **No leaked keys were found** in a quick scan for common key types.

## What's wrong, most important first
1. **Work isn't backed up.** 14 saved Roamies changes and 4 dashboard changes aren't on GitHub. Your new `CLAUDE.md` file map isn't saved to the project history either.
2. **The disk has about 5.8 GB free.** Two old copies of the app use about 5.4 GB: `jarvis-dashboard-scroll` (not in your map) and `jarvis-dashboard-edition`. Their saved work is already in the main app.
3. **Old notes mislead Claude:**
   - `overview.md` is marked "current" but says Discord alerts aren't built and nothing is live.
   - The phase plans index still lists phases 6-8 as "planned".
   - `plan to fix Jarvis.md` says "nothing is built yet", but the log shows Parts 1-5 were worked on.
4. **Nothing says what's current.** `CLAUDE.md` tells Claude to read the "current phase", but never names it.
5. **Two rules clash.** The dashboard spec lets Jarvis delete without asking; your Roamies goals say it must ask.
6. **There's leftover clutter:**
   - The local `jarvis-data` copy is 1,960 updates behind.
   - `Jarvis.code-workspace` points to folders that no longer exist.
   - The notes hold older duplicates of your skills.
   - `notes.md` is a 2,852-line chat log.

## What you should do
You don't need to touch code. Ask Claude for these in order:
1. **"Back up my work."** This means: save the new `CLAUDE.md`, then upload the unsaved Roamies and dashboard work to your own GitHub repos, without merging anything or changing the live app.
2. **"Remove the two old copies."** Claude should recheck them first.
3. **"Create NOW.md."** This is one page with the current goal, what's next, what's broken and what's waiting on you. `CLAUDE.md` would point to it.
4. **"Mark old notes as history."**

After that, keep one habit: end each session with `/finish-step` and "update NOW.md". Put new ideas in your wish list note, not in new files.

## Questions for you
Type your answers here, then save with Cmd+S.

1. **What's your main focus for the next 2-4 weeks?** Suggestion: fix and polish the dashboard before more Roamies work.
   - My answer:
2. **Should Jarvis ask before deleting files?** Suggestion: yes.
   - My answer:
3. **Is the fix list finished?** Note anything that still bothers you; the rest can be archived.
   - My answer:
4. **Do you read the Obsidian project notes yourself?** If not, the suggestion is to keep only your wish list active there.
   - My answer:
5. **Is your friend using their version yet?** This decides whether it belongs in NOW.md.
   - My answer:

## To pick this up in a new chat
Start Claude in `jarvis-dashboard` and paste:

> Read @docs/project-review-2026-12-17.md, including my answers. Start with step 1, "Back up my work". Recheck the facts first, as they may have changed.
