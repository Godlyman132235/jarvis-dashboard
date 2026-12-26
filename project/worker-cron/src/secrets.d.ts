// Secrets are set with `npx wrangler secret put` (never in wrangler.jsonc), so `wrangler types` cannot see them.
interface Env {
  DISCORD_WEBHOOK_URL_2: string
  JARVIS_READ_TOKEN: string
  /** starts the news job on GitHub; optional until Sahaj adds it */
  JARVIS_ACTIONS_TOKEN?: string
  /** Morning reads (docs/morning-reads.md); optional: without it no morning message */
  DISCORD_WEBHOOK_URL_MORNING?: string
  /** the friend's reminders (docs/friend-pings.md); optional */
  FRIEND_DATA_REPO?: string
  FRIEND_READ_TOKEN?: string
  FRIEND_DISCORD_WEBHOOK?: string
}
