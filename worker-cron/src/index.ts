// Reminders timer: a Cloudflare Worker with a 5-minute cron (wrangler.jsonc). It reads the small
// reminders/queue.json from jarvis-data and posts what is due to Discord #reminders.
// It also starts the news job on GitHub nine times a day (news.ts).
// GET /health is open to anyone and answers only {"lastRun": ...}: no secrets, no reminders.
import { startNews } from './news'
import { handleRequest, runReminders } from './run'

export default {
  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(
      runReminders(env).then(
        (r) => console.log(JSON.stringify({ event: 'reminders', alive: r.alive, sent: r.sent, note: r.note })),
        (e: unknown) => console.error(JSON.stringify({ event: 'reminders-failed', error: e instanceof Error ? e.message.slice(0, 200) : 'unknown' })),
      ),
    )
    ctx.waitUntil(
      startNews(env).then(
        (r) => console.log(JSON.stringify({ event: 'news', started: r.started, note: r.note })),
        (e: unknown) => console.error(JSON.stringify({ event: 'news-failed', error: e instanceof Error ? e.message.slice(0, 200) : 'unknown' })),
      ),
    )
  },
  async fetch(request, env): Promise<Response> {
    return handleRequest(request, env.REMINDERS_KV)
  },
} satisfies ExportedHandler<Env>
