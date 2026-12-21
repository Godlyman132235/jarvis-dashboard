# Automatic backups

Made by `scripts/github-backup.mjs` in jarvis-dashboard. Each commit on this branch is one dated
restore point: `project/` is the whole project at that moment (unfinished edits included) and
`extras/` holds loose files that live outside the project.

Never merge this branch. To go back, ask Claude: "put this project back to how it was on <day>".
