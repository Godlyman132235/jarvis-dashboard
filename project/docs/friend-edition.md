# Friend edition ("Dashboard")

One code base, two websites. Sahaj's Vercel project builds **Jarvis** (no setting). A second
Vercel project on the same repo sets `VITE_EDITION=dashboard` and builds **Dashboard** for a friend.
Every push to main rebuilds both, so the friend gets every change.

What the setting does (app/src/edition.ts, app/src/editionCore.ts):
- Name: header, tab title (index.html `%VITE_APP_NAME%`), error messages, backup file name.
  The home-screen name is "Dashboard" on every phone, Sahaj's too (app/manifest.json, index.html).
- Off in Dashboard (`featuresOf`): Ask bar and asks sync; the Chats page and chats sync (`chat`); "My widgets", their sync and the what-if fan on stock pages (`pinned`, until step J16); the view at the end of a stock page with "What big investors think" and "Your limits" (`view`: he stays research-only, 00-core B1.1); "Ask Jarvis" buttons; the widget writer;
  Settings → Status; the built-in routine (Sahaj's sleep, school, Muay Thai, work). Todoist import banner too.
- Discord pings (since 18 Dec 2026): his own Discord, sent by Sahaj's timers (docs/friend-pings.md). His
  Settings → Alerts has the setup guide, his own quiet hours and switches; reminder fields show once he ticks
  "I sent Sahaj my webhook, key and repo name" (lib/pings.ts).
- Sync has no default repo in Dashboard: he types his own `owner/name`; anything else is refused.
- Starter to-do categories are general ones (no AI, no Muay Thai).

Rule for new work: a new feature is Jarvis-only unless `featuresOf()` turns it on for Dashboard.
Hidden parts still ship in his code bundle (never shown); only visible text is renamed. One exception: the view.
With `view` off, `app/vite.config.ts` swaps `app/src/finance/view/` for empty parts, so its text isn't in his files
(`app/src/finance/view/friendBuild.test.ts` builds both copies and searches them). Never turn `view` on for a friend.

Shared feeds (news, map layers, insider trades): Dashboard reads them from its own site at
`/api/feeds?path=...` (api/_lib/feeds.js). That function holds FEEDS_TOKEN (fine-grained, Contents
read-only, jarvis-data only) in the friend's Vercel project's environment variables and serves only
news/stories.json (each story's `tickers` emptied), news/outlets.json, news/meta.json, map/meta.json,
map/layers/<id>.geojson, market/insiders/companies.json and market/insiders/politicians.json. The two
insider files cover the whole US market (SEC Form 4 and House reports), are never filtered by Sahaj's
holdings, and go out as written. market/insiders/state.json (the job's own list of reports already
opened) is NOT shared, and neither is market/insiders/reasons.json (possible reasons behind trades: which
ones are looked up follows Sahaj's holdings), so the Dashboard shows no reasons line. Everything else is refused (tests/feeds.test.mjs tries every synced file).
Claude's summaries are never served or requested. One exception to know: a story's place on the map (`geo`) may have been picked by Claude's read; only the place is shared, looked up in our own list. research/investors.json is NOT shared either (it has his tickers). research/stocks.json is NOT shared: it lists
every stock Sahaj holds or watches (his stock pages say research is not part of the app), and the
story ticker tags come from the same lists, so his app re-tags stories from his own holdings and
watchlist (news/data.ts ownTickers). Without FEEDS_TOKEN it answers 503 (Sahaj's site).
If a new shared job file is added, add it to the list in feeds.js and to the test.

The password page also uses the site name (api/_lib/lock.js siteName reads VITE_EDITION at runtime).
The home-screen icon (app/public/icon-home-*.png, from tauri/icon/icon-phone.svg) and the manifest are the
only files served without the password (PUBLIC_FILES in lock.js): phones fetch them without the cookie.
His site: https://dashboard-1389.vercel.app, Vercel project jarvis-dashboard-1389 (env: VITE_EDITION, SITE_PASSWORD, SESSION_KEY, FEEDS_TOKEN).
His guide: docs/archive/friend-setup.md.

Currently, there is only one friend that has access to my Jarvis app, and most likely no other friends will get access, meaning there are only two versions of Jarvis. Both of them can be found on Vercel. They both have the same codebase, though they have separate databases through separate GitHub repositories connected to them, as we both have our own to-do list, schedule, and portfolio.

## DONE THROUGH ROAMIOS (after the time frame, remind me to update this, as by the time I have reached the end of this time frame (which I presented down below), the contextual value will most likely need to be updated):

- Currently, I am building Roamos, my personal AI assistant.(21/12/26) - (27/12/26) <- Estimated time frame of the making of Roamios 
- I will be able to access Roamos through my Roamos app, but also through the Jarvis app, through the chat panel on the center bottom. This essentially gives me access to turn it into a chat window, which I can use to talk to my personal AI assistant, as well as giving it context of the entire Jarvis app and all the contextual value presented within it (such as the stock prices, news, and other information, such as my Todoist and schedule). I will mainly be using it as an AI agent that helps me understand and research, as well as analyze stocks and finance, to give me the best possible output so that I can make my decisions regarding what stocks I buy and sell, as well as when.