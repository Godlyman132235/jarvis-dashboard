# Jarvis on your Mac

What you get: a **Jarvis** app in Applications and the Dock. The whole Jarvis app is inside it
(it does not need the website), it puts your portfolio in the **menu bar** (top-right of the screen, e.g.
`A$1,512 ▲0.4%`), and has a small **Glance** window. Closing the window keeps Jarvis in the
menu bar; clicking the Dock icon brings it back; **Jarvis → Quit Jarvis** (or Cmd+Q) ends it.

Research only. Not financial advice.

## Before you start (one time)

These have to be true first. Steps 1–3 are done together with Claude.

1. **Node is installed** (it runs Jarvis's small price helper). In Claude Code type:
   ```
   ! node --version
   ```
   You should see `v2x…`. (It is already there if `npm` commands work.)
2. **Rust is installed** (the language the Mac app is built with). In Claude Code type:
   ```
   ! ~/.cargo/bin/rustc --version
   ```
   You should see `rustc 1.9x…`. If you see "no such file", ask Claude to install Rust.
3. **The Jarvis token is in your Mac's Keychain** (one token for the Mac app, Jarvis in Claude
   and the GitHub jobs that fill news and the map). Check first:
   ```
   ! security find-generic-password -s jarvis-mcp -a github >/dev/null && echo "token found"
   ```
   If you see `token found`, skip to e. If you see nothing, make one:
   a. In Safari open **github.com** → your photo (top right) → **Settings** → **Developer
      settings** (bottom of the left list) → **Personal access tokens** → **Fine-grained
      tokens** → **Generate new token**.
   b. Name: `jarvis-data`. Expiration: **1 year**. Repository access: **Only select
      repositories** → **jarvis-data**. Permissions → Repository permissions → **Contents** →
      **Read and write**. Click **Generate token**, then the copy button next to the token
      (it starts with `github_pat_`).
   c. Type the line below, press Return, paste the token when it asks (nothing shows while you
      paste — that is normal), press Return, paste again when it asks to retype, press Return:
      ```
      ! security add-generic-password -s jarvis-mcp -a github -w
      ```
   d. Run the check line above again. You should see `token found`.
   e. Give the same token to the GitHub jobs (news every hour, map every 3 hours):
      ```
      ! npm run token:actions
      ```
      You should see **Saved as the JARVIS_GITHUB_TOKEN secret on GitHub (not shown)**. If it
      says **No jarvis-data token in the Keychain yet**, do a–d first; nothing was sent.
   f. Add a to-do "Renew jarvis-data token" for 11 months from today.

## Build and install Jarvis.app

4. **Say OK to the build tool.** The first time only, Claude installs `@tauri-apps/cli`
   (the official tool that turns the code into a Mac app). Type:
   ```
   ! cd tauri && npm install
   ```
   You should see "added … packages". It is safe to run again.
5. **Build and install.** Type:
   ```
   ! npm run mac:install
   ```
   This takes 2–5 minutes the first time. At the end Jarvis opens by itself and you should
   see your Jarvis home in a window called **Jarvis**, with the market chart filled in.
   - If it says `cargo: command not found`, do step 2 again.
   - If macOS says **"Jarvis" can't be opened because Apple cannot check it**: open
     **System Settings → Privacy & Security**, scroll down, click **Open Anyway**, then
     **Open**. (The app is made on your Mac and is not from the App Store, so this appears
     once.)
6. **Allow the Keychain once.** A box says **"Jarvis wants to use your confidential
   information stored in 'jarvis-mcp'"**. Type your Mac login password and click
   **Always Allow**. (If you click Deny, the menu bar shows **Connect Jarvis**; choose
   **Check Again** in that menu to be asked again.) After each new build macOS may ask
   once more: click **Always Allow** again.
7. **Connect your data once.** The Mac app keeps its own copy of your to-dos, habits and
   schedule, so it needs your GitHub token once (no website password here). Type:
   ```
   ! security find-generic-password -s jarvis-mcp -a github -w | pbcopy
   ```
   Nothing shows: the token is now copied. In the Jarvis window open **Settings → Sync**,
   click in the token box, press **Cmd+V**, then **Save and sync**. You should see your to-dos and
   **Synced** at the top right. It stays connected after quitting and opening again.

<!-- screenshot: docs/images/mac-window.png (the Jarvis window after login) -->

## Every day

- **Open Jarvis:** click Jarvis in the Dock or in Launchpad, or the menu-bar item → **Open Jarvis**.
- **Menu bar** (click the portfolio numbers at the top-right):
  - **Now / Next** from your schedule, your top to-dos, and **Status** (a dot for each part:
    ● ok, ◐ late, ✕ stopped, ○ not set up yet). **Open Status in Settings** shows the reasons.
  - **Go To** a page, **Glance Window**, **Keep Glance on Top**, **Open at Login**,
    **Refresh Now**, and the time it last updated.
  - Numbers followed by **(old)** mean the prices or the file are old: they are not live.
  - It refreshes every 5 minutes. The portfolio is only as new as the last time the app,
    Jarvis or a job wrote it.
- **Shortcuts in the window:** Cmd+1 Home, Cmd+2 To-do, Cmd+3 Schedule, Cmd+4 Finance,
  Cmd+5 Map, Cmd+6 World, Cmd+, Settings, Cmd+R reload, Cmd+0 bring the window back,
  Cmd+Shift+G Glance.
- **Links** to news, filings or maps open in your normal browser. Only Jarvis itself opens
  inside the app.
- **Downloads** (like a backup) go to your **Downloads** folder. **Settings → Data → Copy
  backup** also works.
- **Glance window:** menu bar → **Glance Window**. Move it where you like; it opens there next
  time. Tick **Keep Glance on Top** to keep it above other windows.
- **Open at login:** menu bar → tick **Open at Login**. Untick to stop.

<!-- screenshot: docs/images/mac-menubar.png (the menu open) -->

## Updating Jarvis.app

The app carries its own copy of Jarvis, so a website update does **not** reach it by itself.
When Claude says "the app changed" (any change to Jarvis's screens or the Mac app), type
`! npm run mac:install` again. Your data is kept. It updates the app you have under the name it has (on your Mac:
**Dashboard**), and a second copy is zipped into `~/Archive/Apps` so the Dock can't open an old one.

## If something is wrong

| You see | Do this |
|---|---|
| Prices show **[NO DATA]** or a **stale** pill | Check Wi-Fi (prices come from the internet), then Cmd+R. |
| Menu bar says **Prices off: prices need Node…** | Do step 1, then `! npm run mac:install` again. |
| Menu bar says **Prices off: price helper missing…** | Type `! npm run mac:install` again. |
| Menu bar says **Connect Jarvis** | Do step 3, then menu bar → **Check Again**. |
| Menu says **token rejected (401)** | The GitHub token expired. Make a new one (step 3: delete the old one first with `! security delete-generic-password -s jarvis-mcp -a github`). |
| Menu says **widget.json not written yet** | Open the Jarvis app once with Sync connected and wait a minute; it writes the file. |
| A part in Status says **not set up yet** | That part has not run yet (for example Discord alerts before Phase 7). Nothing is guessed. |
| Something is on your phone but not on the Mac | The Mac app is older than the website: type `! npm run mac:install`. |
| Two Jarvis icons in the Dock | Quit both and open Jarvis from Applications. |

## Remove Jarvis.app

Menu bar → untick **Open at Login**, then **Quit Jarvis**, then drag **Jarvis** from
Applications to the Bin. The token stays in your Keychain for Jarvis in Claude.

## For Claude (technical notes)

- Project: `tauri/` (Tauri 2). The window shows the bundled build of `app/` (`frontendDist`
  `../../app/dist`, served at `tauri://localhost`; `npm --prefix tauri run prepare-app` builds
  it). `/api/*` goes to the local price helper (`tauri/proxy/server.mjs`, bundled by esbuild
  to `resources/jarvis-proxy.mjs`; it also passes chats to the AI Assistant, see
  `docs/chat-protocol.md`; started by `src/helper.rs` with the Node found at build
  time (`JARVIS_NODE`) or Homebrew's; listens on 127.0.0.1:47321; only Origin
  `tauri://localhost` + that exact Host; exits when the app's stdin pipe closes). The app
  picks the address with `apiUrl()` in `app/src/lib/api.ts`. CSP lives in `tauri.conf.json`
  (same as vercel.json plus the helper). The page gets no IPC (`capabilities/default.json`
  has no permissions); the token is read only in Rust
  (`src/lib.rs`, Keychain `jarvis-mcp`/`github`) and only sent to api.github.com.
- Navigation allow-list and menu text are pure functions in `src/summary.rs`, tested by
  `npm run mac:test`. Debug runs can skip the Keychain with `JARVIS_SKIP_KEYCHAIN=1`.
- The user agent contains `JarvisMac` so the app skips its service worker in the window.
- The window's storage is its own (`tauri://localhost`), separate from Safari: Sync is
  connected once in the app (step 7).
- Unsigned (ad-hoc `signingIdentity "-"`), `--bundles app`, no updater.
