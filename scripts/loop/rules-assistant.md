## This project: the AI Assistant (the folder is a private fork of Roamies)
A Tauri 2 Mac app: Rust shell `showcase/tauri/src-tauri`, its brain in Node `showcase/tauri/sidecar`, screens in `showcase/roamies` and `showcase/panel`, Swift helpers in `src-tauri/hands`.
Where things live: `docs/sahaj/05-code-map.md` (read only the part you need). Commands and upstream's own rules: `AGENTS.md`. Full rules: `CLAUDE.md`. Open those only for a question this page doesn't answer.

- **Voice first.** Hold Control+Option to talk must keep working with every AI provider. Speech-to-text stays Apple's own on this Mac, never an AI provider's.
- After a change to voice, models or sign-in, leave Sahaj a job: hold Control+Option, say a sentence, and see that it is understood, once with the Claude sign-in and once with an API key.
- Every sign-in stays: Claude sign-in and API keys (OpenRouter, Anthropic, OpenAI, Gemini and the rest).
- Every tool that touches files, commands, addresses or other apps goes through `sidecar/safety.mjs`. A changed safety rule gets a test in `test/safety.test.mjs`.
- No updater and no link to the original makers, ever (`test/sahaj-no-makers.test.mjs`). The app is called "AI Assistant" wherever he sees it, never "Roamies"; the wake word is "Hey Jarvis". No version number on screen.
- His changes go in new files named `sahaj-*.mjs` or `sahaj-*.js` where possible. Edit `sidekick.mjs` as little as you can.
- He is an equal: first name, no titles. In a prompt, say what to do; don't name what to avoid.
- The app never does these without his tap: delete anything, pay, send a message. It never handles passwords.
- Friends' copies are research only and hold nothing of his: no name, data, keys, documents, profile or view.
- Tests: `cd showcase/tauri/sidecar && npm test`. Build: `npm run build` there. Changes to Swift or Rust: `./build.sh dev` in `showcase/tauri`.
