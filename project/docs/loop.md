# The two-window loop

One program (`scripts/loop/loop.mjs`, installed as the command `loop`) that builds the step cards by itself. Made for Sahaj, 25 Dec 2026.

## Using it
| Type | What happens |
|---|---|
| `loop start 1` / `loop start 2` | Runs window 1 (AI Assistant) / window 2 (Jarvis), one terminal each. `--one` stops after one step |
| `loop pause`, `loop continue` | Both windows, from any terminal. In a window: `p`, `c` |
| `loop answer` (or `a` in a window) | Claude goes through the questions, looks ahead for missing context, and shows what is ready to approve |
| `loop status` | What each window is doing, usage, how many things wait on him |
| `loop stop` (`q` stops one window) | Work is kept; `loop start` carries on from the same place, also after a restart |
| `loop retry A05` | Tries a parked step again |

Reports and logs: `~/Developer/00 Start here/Loop/` (Report.md, Log 1, Log 2). They fill themselves in.

## One round
Next ready card -> a fresh Claude builds it in the loop's own copy -> the program runs all the tests -> a second fresh Claude looks for faults ->
up to 2 rounds of fixes -> saved on `loop/assistant` or `loop/jarvis`, logged, backed up. Still wrong: kept on `loop/parked-<step>` and it moves on.
A question only Sahaj can answer goes on the list, and it moves on to a step that doesn't need it.

Models: hard steps Opus, medium Sonnet, easy Haiku; the checker is never below Sonnet.

## When it pauses by itself
45 minutes on, 20 off (both windows together) · 5-hour usage at 85%, until the reset · weekly usage at 90% · macOS says the Mac is hot (at least 10 minutes) ·
battery at 20% or less and unplugged, until it is plugged in (above 20% it works unplugged) · under 10 GB of disk · Claude starts using paid extra usage.
It keeps the Mac awake, except in the low-battery pause; the lid must stay open.

## What keeps it safe
- Shell commands run in Claude Code's sandbox: they can only write to the loop's copy and temporary folders, and can't read `~/.gg`, `~/.ssh`, `~/AI-Assistant`
  or `jarvis-data`. File edits outside the copy are refused by a hook (`loop guard`).
- Anything that would ask for permission is refused. Git push, commit, merge and `gh` are closed to Claude; the program commits, the backup hook uploads.
- The program itself refuses keys in the change, new packages, and changes to `.github/`, the logs, the cards and the loop.
- `rm` is refused; `loop takeout` moves files to `~/.claude/state/loop/taken-out/`.
- Connections: Context7 and Playwright, plus on request Cloudflare docs, SEC, Yahoo, ausdata, asx, markets. Gmail, Notion, Todoist, Shopify and the real
  jarvis-mcp are left out, because they can send things or change his data. All installed skills are available.
- wacevault.com is closed to it (their robots.txt turns AI crawlers away; no bulk downloads).

## Files
Cards: `~/Developer/roamies-jarvis/docs/sahaj/plan/steps/` (header: id, title, window, level, needs, waits, tools, checks). State: `~/.claude/state/loop/`.
Copies: `~/Developer/loop-copies/`. Check-in guide: `scripts/loop/checkin.md`. Tests: `tests/loop.test.mjs`. After a change: `npm run loop:install`.
