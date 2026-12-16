// Secrets are set with `npx wrangler secret put` (never in wrangler.jsonc), so `wrangler types` cannot see them.
interface Env {
  DISCORD_WEBHOOK_URL_2: string
  JARVIS_READ_TOKEN: string
  /** starts the news job on GitHub; optional until Sahaj adds it */
  JARVIS_ACTIONS_TOKEN?: string
}
