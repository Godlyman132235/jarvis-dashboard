// Secrets are set with `npx wrangler secret put` (never in wrangler.jsonc), so `wrangler types` cannot see them.
interface Env {
  DISCORD_WEBHOOK_URL_2: string
  JARVIS_READ_TOKEN: string
}
