// Secrets are set with `npx wrangler secret put` (never in wrangler.jsonc), so `wrangler types` cannot see them.
interface Env {
  DISCORD_WEBHOOK_URL_2: string
  JARVIS_READ_TOKEN: string
  /** optional, for "reply done" (Part 3e) */
  DISCORD_BOT_TOKEN?: string
  JARVIS_WRITE_TOKEN?: string
  DISCORD_OWNER_ID?: string
}
