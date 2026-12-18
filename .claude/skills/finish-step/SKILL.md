---
name: finish-step
description: Wrap up a build sub-step or a whole phase of the Jarvis dashboard. Use when Sahaj types /finish-step, says "wrap up", "we're done", or when a sub-step's code is finished.
---

1. Run tests for the changed code only (`npm test` scoped where possible). Fix failures.
2. If UI changed: one Playwright screenshot at 390px and one at 1440px, compare with
   the spec and design tokens, fix obvious issues once.
3. If this finishes a whole phase: use the webapp-testing skill on the phase's main
   flows, then run /code-review and /security-review and fix what they find.
4. Commit with a clear message (use /commit), push, and deploy if the phase's spec says
   so.
5. Add one line to docs/BUILD_LOG.md: date, phase, what changed, what's next. Then update
   `~/Developer/00 Start here/NOW.md`: change its lines (focus, open, waiting on Sahaj, last session)
   and its `updated:` date; keep it under 40 lines. If a file a map lists moved, fix the map too.
6. Give Sahaj click-by-click checks in plain English (what to open, what to tap,
   what he should see), taken from the phase file's "Checks" list.
7. Suggest `/clear` before the next sub-step.
