# Sahaj's Roamies (private fork)

This is Sahaj's private copy of Roamies (github.com/KenKaiii/Roamies, AGPL-3.0), customised for his own use.
Roamies here is his voice assistant, called "Jarvis". It is a separate app from the Jarvis dashboard
(~/Developer/jarvis-dashboard). Roamies talks to the dashboard's data; it never hosts the dashboard.

Owner: Sahaj, not technical. Plain English, finance/tech terms explained in brackets, always recommend one option.

## Read first (only what the task needs)
1. `AGENTS.md` (upstream's own rules: commands, safety.mjs, CI). Always follow it.
2. `docs/sahaj/01-goals.md` - what he wants changed, in priority order.
3. `docs/sahaj/02-behaviour-rules.md` - approvals, tone, never-give-up, tokens.
4. `docs/sahaj/04-safeguards.md` - before ANY code change.
5. `docs/sahaj/05-code-map.md` - where things live. Open source files only after this.
6. `docs/sahaj/03-jarvis-link.md` - only for work that touches the dashboard.
7. `docs/sahaj/06-change-log.md` - add one line per change you make.

## Hard rules
- Voice is the key feature. Hold Control+Option to talk must keep working with EVERY AI provider
  (Claude sign-in, API keys, local models). Never tie speech-to-text to one provider.
- Keep every sign-in option: Claude Pro sign-in AND API keys (OpenRouter, NVIDIA, Anthropic, OpenAI, Gemini...).
  He may give this version to a friend who uses a different provider.
- Work on a side branch, never straight on `main`. Small changes, each with a test (AGENTS.md: every
  safety rule change gets a test case). Run `cd showcase/tauri/sidecar && npm test` after each change.
- Never let the app install an upstream update over this fork (see 04-safeguards.md).
- Put Sahaj's changes in clearly marked new files where possible (`sahaj-*.mjs`, `sahaj-*.js`) so upstream
  fixes can still be merged by hand later.
- Never commit secrets (`~/.gg/auth.json`, keys, webhooks). Never commit with `--no-verify`.
- Free tools only. No credit card anywhere. Never add packages, MCPs or skills from GitHub without asking him.
- Low token use: plan in <= 8 lines, wait for "go", build one step, test, commit, log, give him click-by-click checks.
