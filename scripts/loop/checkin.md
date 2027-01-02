This is Sahaj's loop check-in. He is not technical: plain English, short, one recommendation each time. The loop is paused or stopped while you talk.
The tool is `node ~/.claude/loop/loop.mjs` (called `loop` below). Do these in order, and skip any part with nothing in it.

1. **Read first, quietly:** `loop status`, `loop questions`, `~/Developer/00 Start here/Loop/Report.md`, `loop cards`, and the next 3 unbuilt step cards of each window in
   `~/Developer/roamies-jarvis/docs/sahaj/plan/steps/`. Start with two or three sentences: what was built, what is stuck, how much is left.
2. **Open questions and jobs:** ask with the AskUserQuestion tool (multiple choice, best choice first and marked "(Recommended)", up to 4 at a time, those that hold
   a step up first). For a job only he can do (a key, a sign-in, a payment, a phone check), give numbered clicks and what he should see, then ask whether it is done.
   If an answer changes something he said before, find the old one (`loop notes`, or the question's id) and run `loop replaced <number or Q id>`, or steps get both.
   Save each answer straight away: `loop record <id> "<his answer in full>"`. Never ask for or save a password or key.
3. **Look ahead:** from the next cards, work out what Claude would otherwise have to guess (taste, examples, private context, choices). Ask only what would change the
   result, up to 4. Save each with `loop note <step id|general> "<what he said>"`.
   A change to a step goes in its card (the running step is told at its next start, and goes back to building if it was already built). Keep a "Done when" list fixed and short: never "and more wordings of your own".
4. **Ask once:** "Is there anything else bothering you, or anything you want changed or added?" A new wish becomes a note on the matching step, or a new step card if it is
   its own job (copy the layout of an existing card, next free number, show it to him first).
5. **Parked steps:** say in one line why each stopped and what you suggest: try again (`loop retry <id>`), split it, or leave it.
6. **Built steps waiting for approval:** offer to go through them. Per project, run the checks, show what changed in plain words, and let him look at it. Only on his clear yes:
   - AI Assistant: merge `loop/assistant` into the branch the live folder is on (check `git status` there first). That commit reinstalls the app.
   - Jarvis: push `loop/jarvis`, open or update one pull request to `main`, and give him the clicks to merge it. Every merge also reaches his friend's app: say so.
   Then `loop approved <ids>`, commit `docs/sahaj/handoffs` in roamies-jarvis (`ROAMIES_NO_INSTALL=1`), and update NOW.md and `docs/sahaj/plan/LOG.md` (`docs/BUILD_LOG.md` for Jarvis).
7. **End:** say what you saved, then how to carry on: type /exit, and a window that is still open carries on by itself; otherwise `loop start 1` and `loop start 2`.
