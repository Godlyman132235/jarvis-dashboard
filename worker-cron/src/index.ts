// Reminders timer: a Cloudflare Worker with a 5-minute cron (wrangler.jsonc). It reads the small
// reminders/queue.json from jarvis-data and posts what is due to Discord #reminders, then does the same for the
// friend's Dashboard (his own repo, read-only key and Discord) when its secrets are set.
// It also starts the news job on GitHub nine times a day (news.ts), and sends Morning reads once a day (morning.ts).
// GET /health is open to anyone and answers only {"lastRun": ...}: no secrets, no reminders.
import { runMorning } from './morning'
import { startNews } from './news'
import { handleRequest, runFriendReminders, runReminders } from './run'

export default {
  async scheduled(_controller, env, ctx): Promise<void> {
    ctx.waitUntil(
      runReminders(env).then(
        (r) => console.log(JSON.stringify({ event: 'reminders', alive: r.alive, sent: r.sent, note: r.note })),
        (e: unknown) => console.error(JSON.stringify({ event: 'reminders-failed', error: e instanceof Error ? e.message.slice(0, 200) : 'unknown' })),
      ),
    )
    // the friend's reminders: their own pass, so a problem on his side never touches Sahaj's
    ctx.waitUntil(
      runFriendReminders(env).then(
        (r) => console.log(JSON.stringify({ event: 'friend-reminders', alive: r.alive, sent: r.sent, note: r.note })),
        (e: unknown) => console.error(JSON.stringify({ event: 'friend-reminders-failed', error: e instanceof Error ? e.message.slice(0, 200) : 'unknown' })),
      ),
    )
    ctx.waitUntil(
      startNews(env).then(
        (r) => console.log(JSON.stringify({ event: 'news', started: r.started, note: r.note })),
        (e: unknown) => console.error(JSON.stringify({ event: 'news-failed', error: e instanceof Error ? e.message.slice(0, 200) : 'unknown' })),
      ),
    )
    ctx.waitUntil(
      runMorning(env).then(
        (r) => console.log(JSON.stringify({ event: 'morning', sent: r.sent, note: r.note })),
        (e: unknown) => console.error(JSON.stringify({ event: 'morning-failed', error: e instanceof Error ? e.message.slice(0, 200) : 'unknown' })),
      ),
    )
  },
  async fetch(request, env): Promise<Response> {
    return handleRequest(request, env.REMINDERS_KV)
  },
} satisfies ExportedHandler<Env>
