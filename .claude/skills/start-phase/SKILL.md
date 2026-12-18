---
name: start-phase
description: Start a build session for the Jarvis dashboard. Use when Sahaj types /start-phase or says "start the next step", "new session" or "what's next".
---

1. Run `git pull` in this repo. If it fails, show the error in plain English and stop.
2. Read CLAUDE.md, then `~/Developer/00 Start here/NOW.md` (current focus and next step; the session
   hook also prints it), then the last 15 lines of docs/BUILD_LOG.md. If NOW.md and the log disagree,
   say so in one line and follow the newer one.
3. Read docs/spec/00-core.md and the phase file NOW.md names only. Nothing else.
4. Reply with a plan of 8 lines or less, in plain English: what this sub-step builds, which tools you'll use (see "Tools" in CLAUDE.md), and what Sahaj will be able to check at the end.
5. Wait for "go". Don't edit files before that.
