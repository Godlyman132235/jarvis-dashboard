# 05 Code map (read from upstream Roamies, commit ffa3029, 6 Dec 2026)

Open a file only when the task needs it. All paths from the repo root.

## Big picture
- `showcase/tauri/src-tauri/` - the Mac app shell (Rust, Tauri 2): menu bar, windows, shortcuts, updater.
- `showcase/tauri/sidecar/` - the brain (Node): the AI agent, tools, memory, providers, safety. `npm test` here.
- `showcase/roamies/` - what you see on screen (browser JS): the character, bubbles, cards, drawings, ask bar.
- `showcase/panel/` - the settings panel (menu bar icon). `showcase/onboarding/` - first-run setup.
- `showcase/tauri/src-tauri/voice/` - macOS voice helper (Swift), built by `build.rs`.
- Data on his Mac: `~/Roamies/Data/` (settings.json, memory, chats, jobs.json, mcp.json, usage), `~/Roamies/Skills/`.
  Sign-ins and API keys: `~/.gg/auth.json`. Voice keys: macOS Keychain.

## Voice (protect this)
- `src-tauri/voice/main.swift` - watches hold Control+Option, records the mic, transcribes ON THE MAC with Apple's
  SpeechAnalyzer (macOS 26+) or SFSpeechRecognizer (older). Independent of the AI provider.
- `src-tauri/voice/wave.swift` - listening pill. `voice/ink.swift` + `sidecar/marks.mjs` - drawing while talking.
- `src-tauri/src/voice.rs` - starts the helper, global shortcuts. `src/tap.rs` - Option+Command tap to type.
- `sidecar/live.mjs` + `wakename.mjs` - "Hey Jarvis" wake word and live chat.
- Spoken replies (text to speech, separate from understanding): `sidecar/speaker.mjs`, `fish.mjs`, `gemini.mjs`,
  `voicestudio.mjs`; played by `roamies/voice-out.js`.

## AI providers and models
- `sidecar/providers.mjs` - sign-in cards (Claude, ChatGPT) and API-key cards (Anthropic, OpenAI, Gemini, xAI, Kimi,
  GLM, MiniMax, DeepSeek, OpenRouter, Hugging Face, OpenCode...). Uses `@kenkaiiii/gg-core`.
- `sidecar/claudecode.mjs` - "Sign in with Claude" runs through Claude Code (his Pro plan).
- `sidecar/local.mjs` - Ollama, LM Studio, any OpenAI-compatible server (NVIDIA NIM works here: add server + key).
- `sidecar/catalogs.mjs` - OpenRouter/OpenCode model lists. `limits.mjs` - fallback when a model hits a limit.
- Models must see images and call tools, or they are hidden.

## Tokens
- `sidecar/route.mjs` - picks a stronger model for heavy jobs (computer, code, agents, draw, web) by keywords.
- `sidecar/effort.mjs` - thinking level per model slot. `lean.mjs` - trims tool schemas sent each request.
- `sidecar/lite.mjs` - Lite mode (short prompt, 12k token history vs up to 120k). Ideas for small jobs start here.
- `sidecar/usage.mjs` - token log (`usage.jsonl`), use it to measure before/after.
- `sidecar/sidekick.mjs` (~3,200 lines) - the main agent: system prompt (~line 835 TEXT_STYLE), config defaults
  (~line 127), update check (~line 2065), menu actions (~line 2760). Edit carefully; prefer new `sahaj-*.mjs` files.

## Memory
- `sidecar/store.mjs` - chats, commitments (reminders) and facts in `~/Roamies/Data/`.
- `sidecar/brain.mjs` - memory pass that learns lasting facts, folding old turns into a summary, learning skills.
- `sidecar/sync.mjs` - optional encrypted memory sync via iCloud folder. `skills.mjs` - skills in `~/Roamies/Skills/`.
- `sidecar/brief.mjs` - morning briefing (he chose no morning brief).

## Approvals and safety
- `sidecar/safety.mjs` - SAFE / ASK / BLOCK for files, commands, URLs, apps, MCP. Tests: `test/safety.test.mjs`.
  Blocks reading Keychain, browser password files, `.ssh`, `auth.json`. Keep those blocks.
- Setting "Skip Allow prompts" (`config.skipAllow`, test `test/skipallow.test.mjs`) skips ALL asks; not what he wants.
- `src-tauri/hands/main.swift` - clicking/typing helper; `HANDS_OFF` list of apps it never touches (~line 1194).

## Screen: bubbles, Escape, tabs
- `roamies/agent.js` - speech bubbles; auto-close timing ~line 609 (`linger`), skipped when `keepReplies` is on.
- Upstream already has **Keep replies up** (panel, Speaking page; `config.keepReplies`, #213): replies stay until
  clicked or Escape. Try this before writing new code for goal 2.
- `roamies/host.js` - `onEsc()` (~line 632): today one Escape stops the answer, then clears ALL drawings at once,
  then closes the panel and hides the character. Goal 2 = change this to close one item at a time.
- `roamies/agent-panel.js` - research card. `agent-cards.js` - cards. `ink.js` - drawings. `notch.js` - top capsule.
- `roamies/ask-bar.js` - type-to-ask field by the cursor (template for a bottom tap-to-talk tab).
- `roamies/sidebar.js` - game-mode side panel. `agent-home.js` - background agents corner.

## Updates (see 04-safeguards.md)
- `src-tauri/tauri.conf.json` `plugins.updater` (KenKaiii's feed + public key).
- `src-tauri/src/main.rs` `fn update()` (~line 2024): check, then download_and_install + restart on click.
- `sidecar/sidekick.mjs` `checkUpdates()`: 20 s after launch, then every 6 hours. `panel/panel.js` update button.

## Connecting to Jarvis dashboard
- `sidecar/mcp.mjs` - MCP servers from `~/Roamies/Data/mcp.json` (jarvis-mcp is registered here).
- `sidecar/jobs.mjs` - scheduled jobs (max 30), a possible home for the request auto-pickup timer.
- `src-tauri/src/main.rs` ~line 2197 - `roamies --summon | --list | --talk | --ask | --panel` second-launch flags.
