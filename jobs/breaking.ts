// Breaking-news pings (Sahaj, 18 Dec 2026): called by the news job right after news/stories.json is written.
// Decides with app/src/lib/breaking.ts (plain code), posts ONE message to Discord #breaking-news through the
// secret DISCORD_WEBHOOK_URL_NEWS, and writes alerts/breaking.json. With no secret it only logs and saves
// nothing, so nothing is lost before the channel exists. Research only: no advice words.
import { type AlertSettings } from '../app/src/lib/alerts'
import { breakingMessage, decideBreaking, type BreakingState } from '../app/src/lib/breaking'
import { todayPerth } from '../app/src/lib/dates'
import { describeWebhook, isWebhookUrl, redact, sendWebhook } from '../app/src/lib/discord'
import { quietState, type Term } from '../app/src/lib/quiet'
import type { Outlet, Story } from '../app/src/news/core'
import type { DataClient } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'

export const NO_NEWS_WEBHOOK =
  'breaking news: no DISCORD_WEBHOOK_URL_NEWS secret yet, so nothing was sent (add the #breaking-news webhook on GitHub: ' +
  'jarvis-dashboard → Settings → Secrets and variables → Actions → New repository secret)'

export async function runBreaking(
  data: DataClient,
  o: { stories: Story[]; outlets: Outlet[]; now?: Date; webhook?: string | null; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; log?: (s: string) => void; dryRun?: boolean },
): Promise<{ posted: number; held: number; report: string[] }> {
  const log = o.log ?? ((s: string) => console.error(s))
  const now = (o.now ?? new Date()).getTime()
  const webhook = o.webhook !== undefined ? o.webhook : process.env.DISCORD_WEBHOOK_URL_NEWS ?? null
  if (!o.dryRun && !isWebhookUrl(webhook)) {
    log(NO_NEWS_WEBHOOK)
    return { posted: 0, held: 0, report: [NO_NEWS_WEBHOOK] }
  }
  const [state, settings, terms] = await Promise.all([
    data.readJson<BreakingState>('alerts/breaking.json'),
    data.readJson<AlertSettings>('alerts/settings.json'),
    data.readJson<Term[]>('schedule/terms.json'),
  ])
  const outlets = new Map(o.outlets.map((x) => [x.id, x]))
  const d = decideBreaking({ stories: o.stories, outlets, state: state.data, now, quiet: quietState(now, terms.data), settings: settings.data })
  for (const r of d.report) log(`breaking news: ${r}`)

  if (d.post.length) {
    // Claude's short neutral summary when the routine has written one (today's and yesterday's files)
    const sums: Record<string, { short?: string }> = {}
    for (const back of [1, 0]) {
      const f = await data.readJson<{ items: Record<string, { short?: string }> }>(`news/summaries/${todayPerth(new Date(now - back * 86400_000))}.json`).catch(() => ({ data: null }))
      Object.assign(sums, f.data?.items ?? {})
    }
    const message = breakingMessage(d.post, { outlets, summary: (id) => sums[id]?.short, catchUp: d.catchUp, now })
    if (o.dryRun) {
      log(`breaking news (dry run, not sent): ${d.post.map((p) => `"${p.story.title.slice(0, 70)}" (${p.outlets} outlets)`).join('; ')}`)
      return { posted: 0, held: d.next.held.length, report: d.report }
    }
    const res = await sendWebhook(webhook!, message, { fetch: o.fetch, sleep: o.sleep })
    // nothing is marked as sent when Discord says no: the next run tries again
    if (!res.ok) throw new Error(`breaking news: ${res.dead ? 'stopped (the webhook was deleted: make a new one)' : 'not sent'}: ${redact(res.error, webhook)}`)
    log(`breaking news: posted ${d.post.length} to Discord (${describeWebhook()})`)
  }
  if (o.dryRun) return { posted: 0, held: d.next.held.length, report: d.report }
  const problem = validate('alerts/breaking.json', d.next)
  if (problem) throw new Error(`breaking news: not saved: ${problem}`)
  await data.writeText('alerts/breaking.json', JSON.stringify(d.next) + '\n', 'news: breaking-news state')
  return { posted: d.post.length, held: d.next.held.length, report: d.report }
}
