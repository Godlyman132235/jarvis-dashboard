---
name: mac-app-widget
description: Build the Mac Dock app (Tauri 2) and the large iPhone/Mac widget (Scriptable) for Jarvis (Phase 8), including widget.json and the Scriptable setup guide. Use for anything in tauri/, widget.json, the Scriptable script, or docs/widget-setup.md.
---

# Mac app and widget

Spec: `docs/spec/phase-8.md`. Data shape: `schemas/widget.schema.json` (jarvis-data skill).

## Mac app (Tauri 2)
- Wraps the deployed site; Dock icon; remembers window size/position. **Does not open at
  login** (Sahaj opens it himself). Unsigned, local use: include the one-time "right-click
  → Open" step in the guide.
- No native features beyond that in Phase 8 (Jarvis stays in Roamies).

## widget.json (written by every job and by the app on edit)
In this order, because this is what Sahaj looks at:
1. **Now:** current schedule block and until when ("Maths until 10:20").
2. **Current task:** the to-do he should be doing according to the schedule = the highest
   priority open to-do whose category matches the current block (else the top Important
   task). Show title + due label.
3. Portfolio value AUD + USD and % today.
4. Today's to-dos (as many as fit).
5. One headline (top India/Australia/USA story).
Add `currentTask {id,title,due}` to the schema (schema first, then code). Every value has
`asOf`; older than 60 min → widget shows "updated 2h ago".

## Scriptable script
Large widget, dark tokens, accent `#F26B2B`, monospace numbers. Reads widget.json from
jarvis-data with a read-only token stored in Keychain (`Keychain.set`), never in the script
text. Tap opens the app URL. Refresh hint every 15 min (iOS decides the real timing).

## Setup guide (write as docs/widget-setup.md, Sahaj has not used Scriptable)
Click by click, with what he should see:
1. App Store → install **Scriptable** (free).
2. GitHub → Settings → Developer settings → Fine-grained tokens → new token, repo
   `jarvis-data` only, Contents: **Read-only**, 1 year. Copy it.
3. Scriptable → **+** → paste the script from `widget/jarvis-widget.js` → name it "Jarvis".
4. Run it once: it asks for the token and saves it to Keychain; a preview appears.
5. Home Screen → hold → **Edit** → **+** → Scriptable → Large → Add → hold the widget →
   Edit Widget → Script: Jarvis → When interacting: Open URL.
6. Mac: System Settings → Desktop & Dock → Widgets → "Use iPhone widgets" on → right-click
   desktop → Edit Widgets → add the Jarvis widget.
