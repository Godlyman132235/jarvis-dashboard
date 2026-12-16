---
name: mac-app-widgets
description: Build the Mac app, menu-bar item, Glance window, iPhone Scriptable widget, widget.json and the Status (health) board of the Jarvis dashboard (Phase 8). Covers the Tauri decisions (bundled app/dist + local price helper, no IPC for the page, Keychain only in Rust), the widget.json shape and health rules, Scriptable API facts, and how to write click-by-click guides for a non-technical owner. Use for tauri/, widgets/, jobs/widget.ts, app/src/lib/health.ts, the Status tab, docs/mac-app.md or docs/widget-setup.md.
---

# Mac app and widgets (Phase 8)

Owner is not technical: plain English, one recommendation, click-by-click steps, commands
he must type start with `!`. Research only; never invent numbers; secrets never in the repo,
logs or screenshots; free only; no model calls.

## Decisions (see docs/spec/phase-8.md)
- Mac app = Tauri 2 window showing the **bundled** `app/dist` (`tauri://localhost`; changed
  27 Nov 2026, was "open the live site"). `/api/*` → local Node price helper
  `tauri/proxy/server.mjs` on 127.0.0.1:47321 (same `api/_lib/proxy.js` code; Origin
  `tauri://localhost` + exact Host only; started/stopped by `src/helper.rs`), chosen by
  `apiUrl()` in `app/src/lib/api.ts`. No Cloudflare, no paid service, no password lock in the
  app. App changes reach the Mac only after `npm run mac:install`.
- Project in `tauri/src-tauri/`; unsigned local app: `signingIdentity "-"`,
  `tauri build --bundles app`; no updater. Check Tauri docs with Context7
  (`/tauri-apps/tauri-docs`, `/websites/rs_tauri`) before coding; skill `tauri-v2` is a
  community aid, not authority. Plugins need capability permissions (denied by default).
- Close = hide window; tray keeps app alive; Dock click reopens. Navigation allow-list:
  `tauri://localhost` only, other URLs open in the default browser from Rust. **The page
  gets no IPC permissions** (capabilities `permissions: []`); add one only if a feature
  truly needs it, with Sahaj's OK.
- Tray text: `TrayIcon::set_title(Some("A$1,512 ▲0.4%"))` (macOS menu bar). Menu via
  `MenuItem`/`Menu`; handlers `on_menu_event`, `on_tray_icon_event`.
- Token: Rust reads Keychain service `jarvis-mcp`, account `github` (same as
  `mcp/src/github.ts`), read-only use, polls `widget.json` every 5 min. Never forward the
  token to the web page; never log it.
- Plugins: window-state (size/place), single-instance (first plugin), opener, autostart
  (LaunchAgent). Rust ≥ 1.90 for plugins; Rust is installed in 8a with Sahaj's OK.

## widget.json
`{v:1, written, portfolio:{aud,usd,pctToday,asOf,stale}|null, blocks:[{title,start,end,
category,routine}] ≤14 next 24 h, now, next, todos:[{title,due,p}] ≤8, headline:{title,
outlet,section}|null, health:{news,map,prices,alerts,reminders,summaries,jarvis,requests}}`;
health item `{status: ok|warn|bad|off, label, at?, detail?}`. ≤ 6 KB compact, schema
`schemas/widget.schema.json` (additionalProperties false: widen + test every key).
- Portfolio from `totals()` (`app/src/lib/market.ts`); USD = AUD ÷ USD→AUD rate, else null.
- Portfolio merge = `pickPortfolio` in `jobs/widget.ts`: no prices → keep stored; no holdings →
  null; a value replaces when the `lots` fingerprint changed or its `asOf` is at least as new.
  Skip unchanged writes.
- Headline text is untrusted: strip markup/newlines, ≤120 chars, text only.
- Devices work out "now" from `blocks` at draw time (widgets refresh rarely).
- Health defaults (Perth time): news ok <4 h (meta re-saved every 2 h; nights not counted); map ≥80% layers ok and <8 h; prices <45 min
  while a market is open; alerts last run <90 min; reminders last run <15 min; summaries
  today after 07:15; jarvis (`snapshot.md` `written:` line) <24 h; requests 0 pending.
  Missing file = `off` with "not set up yet"; always give a plain-English reason.
- Writers: end of jobs/news.ts, jobs/map.ts, Phase 7 jobs/prices.ts, `Jarvis.refreshSnapshot`,
  the app (debounced 60 s, only when a widget field changed). No new Actions runs.

## Scriptable facts (scriptable.app/docs, 26 Nov 2026)
`ListWidget` (addText, addStack, addSpacer, addImage, backgroundColor/backgroundGradient,
`refreshAfterDate` = hint only, `url` = tap target); size from `config.widgetFamily`
(small, medium, large, accessoryRectangular, accessoryInline, accessoryCircular);
`config.runsInWidget`; `args.widgetParameter` (use `"private"` to hide amounts);
`Request` (`headers`, `loadJSON()`); `Keychain` has only set/get/contains/remove (no iCloud
sync: token lives on that iPhone); end with `Script.setWidget(w)` then `Script.complete()`.
GitHub read: `GET /repos/{owner}/{repo}/contents/widget.json` with
`Authorization: Bearer <token>` and `Accept: application/vnd.github.raw+json`. Token:
fine-grained, one repo (jarvis-data), Contents read-only, expiry ≤1 year → add a to-do to
renew. Dark theme tokens from docs/spec/phase-1.md (bg #0B0B10, accent #F26B2B, up #2BB673,
down #E5484D). Show "updated hh:mm"; amber/red when older than 90 min / 6 h. Unverified:
large widget size in points (fit rows using Device.screenSize()), Mac mirroring of Scriptable
widgets (Apple: iOS 17+, macOS 14+, same Apple Account, System Settings → Desktop & Dock →
"Use iPhone widgets").

## Writing setup guides (docs/mac-app.md, docs/widget-setup.md)
Short numbered steps, one action each, exact button names, what he should see after each
step, what to do if it doesn't match, no jargon (say "menu bar", not "tray"). Put commands
in boxes with the `!` prefix. Say what is safe to skip. Leave a marked spot for screenshots
Sahaj takes on his Mac/iPhone (`docs/images/`). Never show a real token or password.
