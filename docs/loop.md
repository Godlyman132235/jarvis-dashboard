# The two-window loop

One program (`scripts/loop/loop.mjs`, installed as the command `loop`) that builds the step cards by itself. Made for Sahaj, 25 Dec 2026.

## Using it
| Type | What happens |
|---|---|
| `loop start 1` / `loop start 2` | Runs window 1 (AI Assistant) / window 2 (Jarvis), one terminal each. `--one` stops after one step |
| `loop pause`, `loop continue` | Both windows, from any terminal. In a window: `p`, `c` |
| `loop answer` (or `a` in a window) | Claude goes through the questions, looks ahead for missing context, and shows what is ready to approve |
| `loop status` | What each window is doing, usage, how many things wait on him |
| `loop stop` (`q` stops one window) | Takes up to a minute: Claude first writes down where it is. `loop stop now`, or `q` twice, stops at once. Work is kept; `loop start` carries on from the same place, also after a restart |
| `loop retry A05` | Tries a parked step again (also while the windows run) |

Reports and logs: `~/Developer/00 Start here/Loop/` (Report.md, Log 1, Log 2). They fill themselves in.

## One round
Next ready card (`order: 1` in a card's header goes first) -> a fresh Claude builds it in the loop's own copy -> the program puts back any banned file, then runs
all the tests -> a second fresh Claude lists every fault it can find -> up to 2 rounds of fixes, checked for the fixes only -> saved on `loop/assistant` or `loop/jarvis`, logged, backed up.
Still wrong: a serious fault (wrong figure, privacy leak, lost data, a wish of his missing) parks it on `loop/parked-<step>`. Small faults: saved, listed in the report, and made into a
follow-up card `F<n>` (his choice, 2 Jan 2027). A question only Sahaj can answer goes on the list, and it moves on.

Models (2 Jan 2027): Sonnet builds hard and medium steps and asks an Opus helper at hard decisions; Opus does the last round of fixes of a hard step, and
builds the steps marked `very hard`. Easy: Haiku. The checker is never below Sonnet, and is Opus for hard ones. (Claude Code's `/advisor` is switched off from 5 Jan 2027.)

## What each Claude is given (2 Jan 2027)
| Part | What it is | Who keeps it right |
|---|---|---|
| Rule sheet | `RULES` in loop.mjs plus `scripts/loop/rules-assistant.md` or `rules-jarvis.md`, one page. Replaces the CLAUDE.md files in a loop run | A normal session, when a rule changes. Then `npm run loop:install` |
| Step card | The job, with his newest answers and notes added, read again at every start | The check-in, or any session he asks |
| Progress note | `.loop/progress.md` in the copy (never in git): done, tried, decisions, still to do, next action | The building Claude, during the step and at every stop; the program adds what it saw |
| Handoff | Steps done, what went wrong, lessons, the step in progress, what is next | The program, after every step and at every stop |

Stop and start: a break under 50 minutes carries on in the same chat; after a longer one, or when a chat passes 150,000 tokens, a fresh Claude starts from these four and the changed
files. Whatever he changed in between is told to it, and a step he changes after it was built goes back to building. Changing a card is enough: no restart needed.

**Handoff:** after every step the program writes `roamies-jarvis/docs/sahaj/handoffs/loop-1-assistant/` or `loop-2-jarvis/handoff.md`: what is done, what went wrong, what to
know, what is next. Nobody edits it by hand.
**Tools:** Graphify first (each copy has its own map, refreshed before a step), ponytail for small code, agent-skills for tests and review, taste-skill as a last look at a
screen; Jarvis's own look wins. Ponytail is on in every run by itself; the log names the other tools that were really used.
**New wish that replaces an old answer:** `loop notes` shows the notes with their numbers; `loop replaced 12 Q8` leaves those out of every step from now on (they stay in the file).

## When it pauses by itself
5-hour usage at 85%, until the reset · weekly usage at 90% · macOS says the Mac is hot (at least 10 minutes; there is no fixed rest since 2 Jan 2027, his choice) ·
battery at 20% or less and unplugged, until it is plugged in (above 20% it works unplugged) · under 10 GB of disk · Claude starts using paid extra usage.
It keeps the Mac awake, except in the low-battery pause; the lid must stay open.

Usage: of two readings for the same reset, the higher one counts (an idle chat's old reading used to end the pause early). After a check-in it carries on by itself, unless it was
paused before.

## What keeps it safe
- Shell commands run in Claude Code's sandbox: they can only write to the loop's copy and temporary folders, and can't read `~/.gg`, `~/.ssh`, `~/AI-Assistant`
  or `jarvis-data`. File edits outside the copy are refused by a hook (`loop guard`).
- Anything that would ask for permission is refused. Git push, commit, merge and `gh` are closed to Claude; the program commits, the backup hook uploads.
- The program itself refuses keys in the change and new packages, and puts back changes to `.github/`, the logs, the cards and the loop (what was written there is kept in `taken-out/`).
- `rm` is refused; `loop takeout` moves files to `~/Developer/loop-copies/taken-out/`.
- Connections: Context7 and Playwright, plus on request Cloudflare docs, SEC, Yahoo, ausdata, asx, markets. Gmail, Notion, Todoist, Shopify and the real
  jarvis-mcp are left out, because they can send things or change his data. All installed skills are available.
- wacevault.com is closed to it (their robots.txt turns AI crawlers away; no bulk downloads).

## Files
Cards: `~/Developer/roamies-jarvis/docs/sahaj/plan/steps/` (header: id, title, window, level, needs, waits, order, tools, checks). State: `~/.claude/state/loop/`.
Copies: `~/Developer/loop-copies/`. Check-in guide: `scripts/loop/checkin.md`. Tests: `tests/loop.test.mjs`. After a change: `npm run loop:install`.
