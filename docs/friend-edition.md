# Friend edition ("Dashboard")

One code base, two websites. Sahaj's Vercel project builds **Jarvis** (no setting). A second
Vercel project on the same repo sets `VITE_EDITION=dashboard` and builds **Dashboard** for a friend.
Every push to main rebuilds both, so the friend gets every change.

What the setting does (app/src/edition.ts, app/src/editionCore.ts):
- Name: header, tab title, home-screen name (index.html `%VITE_APP_NAME%`, manifest made by
  vite.config.ts from app/manifest.json), error messages, backup file name.
- Off in Dashboard (`featuresOf`): Ask bar and asks sync, "Ask Jarvis" buttons; Discord reminders
  and price alerts (Settings → Alerts, reminder fields); the widget writer; Settings → Status;
  the built-in routine (Sahaj's sleep, school, Muay Thai, work). Todoist import banner too.
- Sync has no default repo in Dashboard: he types his own `owner/name`; anything else is refused.
- Starter to-do categories are general ones (no AI, no Muay Thai).

Rule for new work: a new feature is Jarvis-only unless `featuresOf()` turns it on for Dashboard.
Hidden parts still ship in his code bundle (never shown); only visible text is renamed.

Shared feeds (news, map layers, stock research): Dashboard reads them from its own site at
`/api/feeds?path=...` (api/_lib/feeds.js). That function holds FEEDS_TOKEN (fine-grained, Contents
read-only, jarvis-data only) in the friend's Vercel project's environment variables and serves only
news/stories.json, news/outlets.json, news/meta.json, map/meta.json, map/layers/<id>.geojson and
research/stocks.json. Everything else is refused (tests/feeds.test.mjs tries every synced file).
Claude's summaries are never served or requested. Without FEEDS_TOKEN it answers 503 (Sahaj's site).
If a new shared job file is added, add it to the list in feeds.js and to the test.

Still to do: reviews (step 3),
Vercel set-up for Sahaj (step 4), docs/friend-setup.md for the friend (step 5).
