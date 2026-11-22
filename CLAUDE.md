# Jarvis dashboard
Owner: Sahaj, not technical. Plain English, always recommend one option.
Read ONLY: this file, docs/spec/00-core.md, docs/spec/phase-<current>.md.
Do not read the Obsidian vault for specs. Do not explore unrelated folders.
Session: plan <=8 lines -> wait for "go" -> build one sub-step -> tests for changed code
-> commit -> one line in docs/BUILD_LOG.md -> click-by-click checks for Sahaj.
Rules: research not advice; never invent numbers (source+time, [NO DATA: reason]);
free only; fetching is plain code; quiet hours in 00-core B1.5; cards are data, no
model-written code in the app; Jarvis never handles passwords and gets a one-tap OK
before any payment or any message/email sent to someone.
Secrets: never in the repo. GitHub token per device (macOS Keychain); Discord webhook
in GitHub Actions secrets.
Folders: app/ (React PWA), worker/ (Cloudflare price proxy), mcp/ (jarvis-mcp),
jobs/ (GitHub Actions scripts), tauri/ (Mac wrapper), docs/spec/ (the spec).
Data lives in the separate private repo jarvis-data (shapes in 00-core B3).
Phase order: 0 set-up, 1 look+home+todo+habits, 2 Jarvis connection, 3 schedule,
4 finance, 5 news, 6 map, 7 alerts, 8 Mac app+widget, 9 Roamies fork.
When this file and a phase file disagree, the phase file wins for that phase's detail.
