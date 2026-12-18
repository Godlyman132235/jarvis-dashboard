# The friend's Discord pings (job F, 18 Dec 2026)

His Dashboard has no timers of its own. Sahaj's timers send his pings to his own Discord.

| Step | What | Status |
|---|---|---|
| F1 | His app: Settings → Alerts guide, his own quiet hours (`quietHours`), price-alert switch (`priceAlerts`), breaking-news switch, reminder fields once `discordSetUp`. His app already writes his `reminders/queue.json` into his own repo, planned with his quiet hours. | built |
| F2 | Sahaj's prices job: his holdings + watchlist alerts; news job: breaking news. His quiet hours. | next |
| F3 | Sahaj's Cloudflare timer: his `reminders/queue.json` every 5 minutes. | after F2 |

What he sends Sahaj (privately): his Discord webhook address, a fine-grained GitHub key with
Contents: Read-only on his storage repo only, and that repo's owner/name. They become secrets on
Sahaj's side (names set in F2/F3), never files. With the read key Sahaj's jobs can read, never change,
his storage; he can cancel the key on GitHub any time.
