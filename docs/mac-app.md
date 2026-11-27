# Jarvis on your Mac

What you get: a **Jarvis** app in Applications and the Dock. It opens your live Jarvis site in
its own window, puts your portfolio in the **menu bar** (top-right of the screen, e.g.
`A$1,512 ▲0.4%`), and has a small **Glance** window. Closing the window keeps Jarvis in the
menu bar; clicking the Dock icon brings it back; **Jarvis → Quit Jarvis** (or Cmd+Q) ends it.

Research only. Not financial advice.

## Before you start (one time)

These have to be true first. Steps 1–3 are "8a" in the plan and are done together with Claude.

1. **The live site shows the real app.** Open https://jarvis-dashboard-bew.pages.dev in Safari.
   You should see the password page, then your Jarvis home after the password.
   If you see a plain "hello" page, the real app is not deployed yet: ask Claude to "do 8a".
   If you first see a **Cloudflare** sign-in page (it asks for your email and sends a code),
   that is Cloudflare Access, an old lock that was meant to be removed on 24 Nov. The app
   still works with it (you sign in once in the Jarvis window), but the plan is to remove it
   in 8a so only your Jarvis password remains.
2. **Rust is installed** (the language the Mac app is built with). In Claude Code type:
   ```
   ! ~/.cargo/bin/rustc --version
   ```
   You should see `rustc 1.9x…`. If you see "no such file", ask Claude to install Rust.
3. **The Jarvis token is in your Mac's Keychain** (the same one Jarvis uses in Claude). Type:
   ```
   ! security find-generic-password -s jarvis-mcp -a github >/dev/null && echo "token found"
   ```
   You should see `token found`. If not: make a GitHub token as in **Settings → Sync** in the
   app, then type the line below and paste the token when it asks (nothing shows while you
   paste — that is normal), then press Return:
   ```
   ! security add-generic-password -s jarvis-mcp -a github -w
   ```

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
   see your password page or your home page in a window called **Jarvis**.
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
7. **Log in once.** Enter your Jarvis password in the window. You should stay logged in after
   quitting and opening again.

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
- **Links** to news, filings or maps open in your normal browser. Only your Jarvis site opens
  inside the app.
- **Downloads** (like a backup) go to your **Downloads** folder. **Settings → Data → Copy
  backup** also works.
- **Glance window:** menu bar → **Glance Window**. Move it where you like; it opens there next
  time. Tick **Keep Glance on Top** to keep it above other windows.
- **Open at login:** menu bar → tick **Open at Login**. Untick to stop.

<!-- screenshot: docs/images/mac-menubar.png (the menu open) -->

## Updating Jarvis.app

Most changes need nothing: the app shows the live site, so a new deploy appears after
**Cmd+R**. Only when Claude says "the Mac app changed", type `! npm run mac:install` again.

## If something is wrong

| You see | Do this |
|---|---|
| **Can't reach Jarvis** with a **Try again** button | Check Wi-Fi, then click **Try again**. It also retries by itself when the Mac is back online. |
| Menu bar says **Connect Jarvis** | Do step 3, then menu bar → **Check Again**. |
| Menu says **token rejected (401)** | The GitHub token expired. Make a new one (step 3: delete the old one first with `! security delete-generic-password -s jarvis-mcp -a github`). |
| Menu says **widget.json not written yet** | Open the Jarvis app once with Sync connected and wait a minute; it writes the file. |
| A part in Status says **not set up yet** | That part has not run yet (for example Discord alerts before Phase 7). Nothing is guessed. |
| Two Jarvis icons in the Dock | Quit both and open Jarvis from Applications. |

## Remove Jarvis.app

Menu bar → untick **Open at Login**, then **Quit Jarvis**, then drag **Jarvis** from
Applications to the Bin. The token stays in your Keychain for Jarvis in Claude.

## For Claude (technical notes)

- Project: `tauri/` (Tauri 2). The window opens `https://jarvis-dashboard-bew.pages.dev`
  via the bundled `tauri/fallback/` start page. No remote IPC (`capabilities/default.json`
  lists only `core:default`, no `remote`); the token is read only in Rust
  (`src/lib.rs`, Keychain `jarvis-mcp`/`github`) and only sent to api.github.com.
- Navigation allow-list and menu text are pure functions in `src/summary.rs`, tested by
  `npm run mac:test`. Debug runs can skip the Keychain with `JARVIS_SKIP_KEYCHAIN=1`.
- The user agent contains `JarvisMac` so the site skips its service worker in the app.
- Unsigned (ad-hoc `signingIdentity "-"`), `--bundles app`, no updater.
