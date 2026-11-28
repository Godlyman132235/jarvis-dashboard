# Phase 8 — Mac app + widgets

Full plan and reasoning: vault note "Phase plans/Phase 8 Plan". Skills: `tauri-v2`,
`mac-app-widgets`. Sahaj is not technical: every step that needs him is written as clicks
in `docs/mac-app.md` / `docs/widget-setup.md`; give one recommendation; commands he must
type use the `!` prefix.
Sub-steps: **8a** deploy + Rust (with Sahaj), **8b** widget data + Status board, **8c** Mac
app shell, **8d** menu-bar item + Glance window, **8e** iPhone widget + guide, 8f optional.

## Decisions
- **Mac app = Tauri 2 window that shows the bundled `app/dist`** (changed 27 Nov 2026 at
  Sahaj's request; it used to open the live site). Page at `tauri://localhost`; `/api/*`
  goes to a small local Node price helper (`tauri/proxy/server.mjs`, the same
  `api/_lib/proxy.js` code, 127.0.0.1:47321, Jarvis window only), started and stopped by the
  app; `apiUrl()` in `app/src/lib/api.ts` picks it only inside the app. No Cloudflare, no paid
  service. Sync is connected once in the app (its own storage). App changes reach the Mac
  only after `npm run mac:install`. `widgets/jarvis.js` still opens the website
  (placeholder `https://jarvis-site.invalid/` until Sahaj gives the address).
- Project in `tauri/` (`tauri/src-tauri/`, own `tauri/package.json`). Unsigned, local use:
  `signingIdentity "-"`, `tauri build --bundles app`, `npm run mac:install` copies to
  `/Applications/Jarvis.app`. No updater.
- New packages need Sahaj's OK with one line why: `@tauri-apps/cli`; crates `tauri`,
  `tauri-plugin-window-state`, `-single-instance` (register first), `-opener`, `-autostart`,
  `ureq`. Rust is not installed on his Mac yet (Xcode command-line tools are).
- Window: title Jarvis, 1440×900, min 900×600, normal macOS title bar. Closing hides the
  window (app lives in the menu bar); Dock click reopens; Cmd+Q/Quit exits. Remember size
  and place. Cmd+1…6 set `#/…` hashes (home, todo, schedule, finance, map, world), Cmd+,
  settings, Cmd+R reload.
- Links: allow navigation only to the bundled app (`tauri://localhost`); everything else
  opens in the default browser from the Rust side. **The page gets no IPC permissions.**
- Menu-bar item (Rust): reads the macOS Keychain item service `jarvis-mcp`, account
  `github` (same as `mcp/src/github.ts`), polls `widget.json` every 5 min with a read-only
  token via GitHub's API (raw media type), sets the tray title (`TrayIcon::set_title`,
  e.g. `A$1,512 ▲0.4%`) and a menu (Now/Next, top to-dos, status dots, page shortcuts,
  Open at login, Quit). Token never goes to the web page. No token → "Connect Jarvis".
- Glance window: second Tauri window on `#/glance` (330×480, remembers place, optional keep
  on top) using the same data as the Status tab.
- Web-app edits: `.catch` on service-worker registration and skip it in the app;
  `crossorigin="use-credentials"` on the manifest link; backup download needs a Mac save
  handler or a "Copy backup" button; Sync tab text about where the token lives.
- Verify with Context7 (`/tauri-apps/tauri-docs`) and a test, not memory: cookie persistence
  across quit, `on_navigation`/new-window handling, downloads, service workers.

## widget.json (widen `schemas/widget.schema.json`; update 00-core B3; add to `mcp/src/validate.ts`)
`{v:1, written, portfolio:{aud,usd,pctToday,asOf,stale}|null, blocks:[{title,start,end,
category,routine}] (next 24 h incl. routine, ≤14), now:{block,until}|null, next:{block,at}|
null, todos:[{title,due,p}] ≤8, headline:{title,outlet,section}|null, health:{news,map,
prices,alerts,reminders,summaries,jarvis,requests}}` each health = `{status: ok|warn|bad|off,
label, at?, detail?}`. ≤6 KB, compact. USD = AUD ÷ latest USD→AUD (null + `[NO DATA]` if no
FX). Portfolio (`pickPortfolio`, 27 Nov fix): a writer without prices keeps the stored one;
"no holdings" clears it; a value replaces it when the holdings changed (`lots` fingerprint) or
its `asOf` is at least as new, so older prices for the same holdings never win. Headline is
untrusted: strip markup, ≤120 chars. Devices compute "now" from `blocks`.
Writers (no new Actions runs): end of `jobs/news.ts`, `jobs/map.ts`, Phase 7 `jobs/prices.ts`;
`Jarvis.refreshSnapshot()`; the app (only after its first sync; ~60 s after a widget field
changed, price-only changes at most every 15 min, retry after 5 min on failure). Pure
`buildWidget(data, now)` in `jobs/widget.ts`; pure `healthOf` in `app/src/lib/health.ts`.
Health thresholds (defaults, Perth time): news ok <4 h (meta.json is re-saved every 2 h when
nothing changed; night 23:00–06:00 not counted); map ok ≥80% layers and <8 h;
prices ok <45 min while a market is open; alerts last run <90 min; reminders last run <15
min; summaries today after 07:15; jarvis (`snapshot.md` `written:` line, add it) <24 h;
requests 0 pending. Missing Phase 7 files → `off` ("not set up yet"), never invented.
Settings → Status tab (add `'status'` to `Tab` in `SettingsPage.tsx`) shows each part with a
plain-English reason.

## iPhone widget (`widgets/jarvis.js`, Scriptable)
One-time setup mode asks for a **read-only** fine-grained token (Contents: Read-only,
jarvis-data only, 1 year) and stores it with `Keychain.set`. Reads
`GET /repos/<owner>/jarvis-data/contents/widget.json` with `Accept: application/vnd.github.raw+json`.
Large: portfolio (AUD, USD, ▲/▼ %), Now/Next from `blocks`, to-dos that fit, one headline,
status dots, "updated hh:mm" (amber/red when old). Small, medium, Lock Screen
(`accessoryRectangular`: one line). `args.widgetParameter == "private"` hides amounts.
Tap opens the site. `refreshAfterDate` ≈ 15 min is only a hint. Never show a stale number as
fresh. Add a to-do "Renew widget token" before expiry. Mac "Use iPhone widgets" mirroring is
unverified: test and record in `docs/widget-setup.md`.

## Tests
`healthOf` threshold edges and missing files; `buildWidget` (no lots, no quotes, stale,
no FX, hostile headline, 30 to-dos, blocks across midnight); schema old+new; writer
precedence and skip-unchanged; Scriptable row-fitting/private/stale via a node test; Tauri
config validates, `cargo check`, navigation allow-list test.

**Checks (Sahaj):**
- [ ] live site shows the real app after the password
- [ ] Jarvis is in Applications and the Dock; shows the app with no internet page; remembers
  size/place; stays connected to Sync; market chart loads through the helper
- [ ] closing keeps the menu-bar item; Dock click reopens; news links open the browser
- [ ] menu bar shows portfolio and % matching the app; Status tab shows each part with a reason
- [ ] Glance window opens where he left it
- [ ] iPhone widget matches the app within one refresh; amber when old; `private` hides amounts
- [ ] Mac iPhone-widget mirroring result recorded either way
