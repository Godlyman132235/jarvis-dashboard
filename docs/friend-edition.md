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

Still to do: read-only feed link for news, map and stock research (step 2), reviews (step 3),
Vercel set-up for Sahaj (step 4), docs/friend-setup.md for the friend (step 5).
