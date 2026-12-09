# 04 Safeguards (read before any code change)

These are rules for Claude Code. Do not walk Sahaj through setup steps from here.

## Restore point and branches
- `main` = the untouched starting copy (restore point). Never commit to it directly.
- Do all work on a side branch (e.g. `sahaj/<change>`). Merge only after tests pass and he has checked it.
- Before a risky change, tag the current good state (`git tag good-<date>`) so it can be rolled back with one command.
- The original Roamies app stays installed until the fork is proven, so he always has a working assistant.

## Updates
- Upstream checks `latest.json` 20 seconds after launch and every 6 hours, shows "Update to x", and on click
  downloads, installs and restarts (`src-tauri/src/main.rs` `update()`, `sidecar/sidekick.mjs` `checkUpdates()`).
- In this fork that would REPLACE his custom app with upstream's. So: the fork may still tell him a new upstream
  version exists (link to the release notes), but the install button and `download_and_install` must be removed.
  Point `plugins.updater` in `tauri.conf.json` away from KenKaiii's feed (or turn it off). Add a test.
- Upstream fixes come in by hand: fetch upstream, read the change, merge on a side branch, test.

## Don't break voice
- Before and after every change: hold Control+Option, say a sentence, check it is understood, with at least
  two providers (Claude sign-in and one API key) if the change touches models or the sidecar.
- Never move speech-to-text onto an AI provider. On macOS it is Apple's on-device speech (Swift helper).

## Tests and checks
- `cd showcase/tauri/sidecar && npm test` after every change; CI rules in AGENTS.md.
- Every `safety.mjs` rule change gets a test in `test/safety.test.mjs`.
- `./build.sh dev` builds a debug app to try before a release build.

## Secrets and licence
- Never commit `~/.gg/auth.json`, API keys, the Discord webhooks or tokens.
- AGPL-3.0: fine for personal use. If he gives his version to a friend, he must also give them the source code
  of his changes (a private GitHub repo they can see is enough).
