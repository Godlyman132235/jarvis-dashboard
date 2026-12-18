# The friend's Discord pings (job F, 18 Dec 2026)

His Dashboard has no timers of its own. Sahaj's timers send his pings to his own Discord.

| Step | What | Status |
|---|---|---|
| F1 | His app: Settings → Alerts guide, his own quiet hours (`quietHours`), price-alert switch (`priceAlerts`), breaking-news switch, reminder fields once `discordSetUp`. His app already writes his `reminders/queue.json` into his own repo, planned with his quiet hours. | built |
| F2 | Sahaj's alerts step (after prices) runs jobs/friend.ts runFriendAlerts: his holdings + watchlist (+ top-20) alerts, his extra prices fetched in memory only; the news job runs runFriendBreaking. His quiet hours (default 22:00–07:30), his Pause and switches; nothing until `discordSetUp`. Sent keys in Sahaj's jarvis-data `friend/alerts-state.json` and `friend/breaking.json`. | built |
| F3 | Sahaj's Cloudflare timer: his `reminders/queue.json` every 5 minutes. | after F2 |

What he sends Sahaj (privately): his Discord webhook address, a fine-grained GitHub key with
Contents: Read-only on his storage repo only, and that repo's owner/name. They become secrets on
Sahaj's side (names set in F2/F3), never files. With the read key Sahaj's jobs can read, never change,
his storage; he can cancel the key on GitHub any time.

## Sahaj's side (F2): three GitHub secrets
jarvis-dashboard → Settings → Secrets and variables → Actions → New repository secret, three times:
`FRIEND_DATA_REPO` (his owner/name), `FRIEND_DATA_TOKEN` (his read-only key), `FRIEND_DISCORD_WEBHOOK` (his webhook).
Test: Actions → Prices → Run workflow → tick "Only send one TEST message to my mate's Discord" → Run.
Missing secrets only log "friend: not set up" and never fail Sahaj's jobs.
