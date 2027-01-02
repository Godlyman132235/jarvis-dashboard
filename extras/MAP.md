# Map of my AI projects

Everything in the numbered folders here is a **shortcut** to the real file. The `Loop` folder is real: the loop writes its report and logs there. Editing a shortcut edits the real file. Deleting a shortcut does not delete the real file.

## The three parts

| Part | What it is | Where it really lives |
|---|---|---|
| Jarvis dashboard | The app: finance, news, schedule, to-do, map | `~/Developer/jarvis-dashboard` |
| Roamies | The voice assistant | `~/Developer/roamies-jarvis` |
| AI assistant notes | Plans and ideas | Obsidian Vault > Obsidian notes > 2026-27 summer holidays > My personal AI assistant projects |

Supporting folders, also in `~/Developer`:
- `jarvis-data`: the information the app saves (to-dos, habits, holdings).
- `git-vault-sync-mobile`: the Obsidian phone sync add-on.
- `loop-copies`: the loop's own working copies. Leave them alone.
- `claude-skills`: automatic backup of my Claude skills (private on GitHub). Edit the live skill, not this copy; its README says where.

**Don't move or rename these folders.** Your apps find each other by these exact locations.

## Which file do I want?

| I want to... | Open | Type this in Claude when started in jarvis-dashboard |
|---|---|---|
| See what's current (focus, open, waiting on me) | [NOW.md](<NOW.md>) | Shown automatically when a session starts |
| See the rules Claude follows for Jarvis | [CLAUDE.md](<1 Jarvis dashboard/CLAUDE.md>) | `@CLAUDE.md` |
| Work on my friend's version | [friend-edition.md](<1 Jarvis dashboard/friend-edition.md>) | `@docs/friend-edition.md` |
| Send my friend the set-up guide | [friend-setup.md](<1 Jarvis dashboard/friend-setup.md>) | `@docs/archive/friend-setup.md` |
| See what has been built so far | [BUILD_LOG.md](<1 Jarvis dashboard/BUILD_LOG.md>) | `@docs/BUILD_LOG.md` |
| See the old Jarvis fix list (history) | [plan to fix Jarvis.md](<1 Jarvis dashboard/plan to fix Jarvis.md>) | `@"docs/archive/plan to fix Jarvis.md"` |
| Check the core rules | [00-core.md](<1 Jarvis dashboard/Spec (00-core and phases)/00-core.md>) | `@docs/spec/00-core.md` |
| Check one phase's detail | [Spec folder](<1 Jarvis dashboard/Spec (00-core and phases)>) | `@docs/spec/phase-4.md` (change the number) |
| Check the look and colours | [DESIGN.md](<1 Jarvis dashboard/DESIGN.md>) | `@DESIGN.md` |
| See which skills to use | [SKILLS-INDEX.md](<1 Jarvis dashboard/SKILLS-INDEX.md>) | `@.claude/skills/SKILLS-INDEX.md` |
| Set up the Mac app, widget or reminders | [mac-app](<1 Jarvis dashboard/mac-app.md>), [widget](<1 Jarvis dashboard/widget-setup.md>), [reminders](<1 Jarvis dashboard/reminders-setup.md>) | `@docs/mac-app.md` and so on |
| **Work on my personal AI assistant plan** (my note, the build plan, the finance plan, the log) | [Plan folder](<2 Roamies/Plan (start here)>), [LOG.md](<2 Roamies/Plan (start here)/LOG.md>) | Start Claude in `roamies-jarvis`, then `@docs/sahaj/plan/LOG.md` |
| Clear a long chat and carry on | | `/handoff`, then `/clear`. In a new chat: `/handoff load <topic>` |
| Run or check the two-window loop | [Report](<Loop/Report.md>) | In a terminal: `loop status`, `loop answer` |
| See my goals for the assistant | [01-goals.md](<2 Roamies/01-goals.md>) | Start Claude in `roamies-jarvis`, then `@docs/sahaj/01-goals.md` |
| See the rules Claude follows for Roamies | [CLAUDE.md](<2 Roamies/CLAUDE.md>) | Start Claude in `roamies-jarvis`, then `@CLAUDE.md` |
| Read my old phase plans (history) | [Phase plans](<3 AI assistant notes (Obsidian)/Phase plans (history)>) | |
| Check my project files are in order | | `! npm run context-check` |

There are three files called CLAUDE.md: one for Jarvis, one for Roamies, one for the planning notes. The folder it's in tells you which.

**Rule:** old notes are moved to Archive, never deleted. Claude asks before deleting anything.
