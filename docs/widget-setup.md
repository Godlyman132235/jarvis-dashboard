# Jarvis widget on your iPhone

What you get: a home-screen widget with your portfolio (A$ and US$, ▲/▼ today), **Now** and
**Next** from your schedule, to-dos, one headline, the status dots and "updated hh:mm".
Small, medium, large and Lock Screen sizes. Tap it to open Jarvis. Research only, not advice.

It reads one small file (`widget.json`) from your private `jarvis-data` repo with a
**read-only** token that stays on your iPhone.

## 1. Make the read-only token (on the Mac, 3 minutes)

You told Claude you already have a GitHub token called **"Widget"**. Check it first:

1. Open https://github.com/settings/personal-access-tokens and click **Widget**.
2. It must show: **Repository access: Only select repositories → jarvis-data**, and
   **Permissions → Contents: Read-only** (nothing else). If it shows "Read and write" or
   "All repositories", make a new one instead (step 3). A token that can write must not live
   on your phone.
3. To make a new one: **Generate new token** → name `Jarvis widget` → **Expiration: 1 year** →
   **Only select repositories** → pick **jarvis-data** → **Repository permissions →
   Contents → Read-only** → **Generate token**. Copy it (it starts `github_pat_`). GitHub only
   shows it once. Never paste it into chat with Claude.
4. Add a to-do in Jarvis: **"Renew widget token"**, due two weeks before the expiry date.
   The widget also warns you in its last 14 days if you type the date in step 2.6.

## 2. Put the widget on your iPhone (5 minutes)

1. Install **Scriptable** (free, by Simon Støvring) from the App Store.
2. On the Mac, open the file `widgets/jarvis.js` from this project and copy all of it. Use
   Universal Clipboard (same Apple Account), or AirDrop the file to your iPhone and choose
   **Scriptable**.
3. In Scriptable tap **+**, paste, then tap the title at the top and name it **jarvis**. Tap **Done**.
4. Tap **jarvis** to run it. A box asks for the token.
5. Paste the read-only token in the first field.
6. Optional: type the token's expiry date in the second field as `2027-11-26`.
7. Tap **Save**. You should see a preview of the large widget with your numbers. If you see
   **Can't reach Jarvis**, read the reason under it (see the table below).
8. Go to the home screen, press and hold an empty spot → **Edit** → **Add Widget** →
   **Scriptable** → pick **Large** → **Add Widget**.
9. Press and hold the new widget → **Edit Widget** → **Script: jarvis**. Leave **When
   Interacting** as **Run Script** or set it to **Open URL** (both open Jarvis).
10. Optional privacy: in **Parameter** type `private`. Amounts then show as `A$•••`.
11. Lock Screen: press and hold the Lock Screen → **Customise** → **Lock Screen** → tap the
    widget area → **Scriptable** → the rectangle → **Script: jarvis**. It shows one line.

<!-- screenshot: docs/images/widget-large.png -->

## Reading the widget

- **updated 2:15pm** in grey = fresh. **Amber** = older than 90 minutes. **Red** = older than
  6 hours, and the numbers are marked **old prices**. Old numbers are never shown as fresh.
- iOS decides when widgets refresh. The widget asks for every 15 minutes, but iOS may wait
  longer. Opening Scriptable and running **jarvis** refreshes it at once.
- `[NO DATA: no USD rate]` means the US$ amount could not be worked out. Nothing is guessed.
- Dots: ● ok, ◐ late, ✕ stopped, ○ not set up yet (same as Settings → Status in the app).

## If something is wrong

| The widget says | Do this |
|---|---|
| Open Scriptable and run "jarvis" once… | Do part 2 steps 4–7. |
| Token rejected | The token expired or was deleted. Make a new one (part 1), run **jarvis**, paste it. |
| widget.json not found yet | Open Jarvis on the Mac with Sync connected and wait a minute. Or the token cannot see **jarvis-data**: check part 1 step 2. |
| GitHub error 403 | The token lacks **Contents: Read-only** on jarvis-data, or GitHub is limiting requests: wait 10 minutes. |
| Stays amber or red all day | Jarvis has not written new data. Open the app or check **Settings → Status**. |

To remove the token: run **jarvis** in Scriptable → **Remove saved token**.

## iPhone widgets on the Mac (not checked yet)

Apple lets a Mac show iPhone widgets (iOS 17+, macOS 14+, same Apple Account, iPhone nearby):
**System Settings → Desktop & Dock → Widgets → Use iPhone widgets**. Whether Scriptable
widgets work there is **not known yet**. Try it once and write the result here:

- Result: _not tested yet_ (date: ____ )

## For Claude (technical notes)

- Script: `widgets/jarvis.js`. Logic (`plan`, `lockLine`, `nowNext`, `ageTone`) is plain JS
  above the `// RUN` line and tested by `tests/widget-script.test.mjs`; drawing is below.
- Reads `GET /repos/Godlyman132235/jarvis-data/contents/widget.json` with
  `Accept: application/vnd.github.raw+json`. Token in Scriptable's `Keychain`
  (`jarvis-widget-token`), never in the file. Shape: `schemas/widget.schema.json`.
