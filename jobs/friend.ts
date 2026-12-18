// The friend's Discord pings, step F2 (docs/friend-pings.md): price alerts (after the prices job) and breaking news
// (inside the news job), sent by Sahaj's jobs to the friend's own Discord. Plain code, no model, no advice words.
// Secrets (GitHub Actions, never files): DASHBOARD_DATA_REPO (owner/name), DASHBOARD_DATA_TOKEN (fine-grained, Contents
// read-only on that repo only), DASHBOARD_DISCORD_WEBHOOK. His storage is only ever READ. What was sent to him is
// remembered in Sahaj's jarvis-data under dashboard/ (tickers and story ids only), so nothing is sent twice.
// Nothing is sent until he ticks "I sent Sahaj my webhook, key and repo name" (alerts/settings.json discordSetUp).
// His quiet hours are his own nightly window (default 22:00–07:30), never Sahaj's routine.
import { buildMessage, decide, findAlerts, isSnoozed, topStory, FOOTER, type Alert, type AlertSettings, type AlertState, type Holidays, type QuoteIn } from '../app/src/lib/alerts'
import { breakingMessage, decideBreaking, type BreakingState } from '../app/src/lib/breaking'
import { describeWebhook, isWebhookUrl, redact, sendWebhook, type WebhookMessage } from '../app/src/lib/discord'
import { perthLabel, quietSource, quietState, type QuietSource } from '../app/src/lib/quiet'
import type { Lot } from '../app/src/lib/market'
import type { WatchItem } from '../app/src/lib/watchlist'
import type { Outlet, Story } from '../app/src/news/core'
import { DataClient } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'
import holidayFile from './market-holidays.json'
import { universeOf, allSymbols, type Top20Row } from './universe'

export const DASHBOARD_QUIET_DEFAULT = { from: '22:00', to: '07:30' }
export const ALERTS_STATE = 'dashboard/alerts-state.json'
export const BREAKING_STATE = 'dashboard/breaking.json'

export interface FriendEnv {
  repo: string | null
  token: string | null
  webhook: string | null
}
export const friendEnv = (env: Record<string, string | undefined> = process.env): FriendEnv => ({
  repo: env.DASHBOARD_DATA_REPO?.trim() || null,
  token: env.DASHBOARD_DATA_TOKEN?.trim() || null,
  webhook: env.DASHBOARD_DISCORD_WEBHOOK?.trim() || null,
})
/** Why the friend's pings cannot run, or null when everything is there. Never names the secret values. */
export function friendMissing(e: FriendEnv): string | null {
  const miss = [!e.repo && 'DASHBOARD_DATA_REPO', !e.token && 'DASHBOARD_DATA_TOKEN', !isWebhookUrl(e.webhook) && 'DASHBOARD_DISCORD_WEBHOOK'].filter(Boolean)
  if (miss.length === 3) return 'dashboard: not set up (no DASHBOARD_ secrets), skipped'
  return miss.length ? `dashboard: missing or wrong GitHub secret(s): ${miss.join(', ')}; skipped` : null
}
/** His own quiet hours, or the default window; never Sahaj's routine. */
export const friendQuiet = (s: AlertSettings | null | undefined): QuietSource => quietSource(s?.quietHours ?? DASHBOARD_QUIET_DEFAULT, null) ?? quietSource(DASHBOARD_QUIET_DEFAULT, null)

type Api = <T>(path: string) => Promise<T>
interface YQuote { price: number; currency: string | null; change: number | null; changePct: number | null; prevClose: number | null; name: string | null; exchange: string | null; asOf: string; fetched?: string; source: string; delayed?: boolean; suspect?: boolean; error?: string }

/** Price alerts for his holdings and watchlist (+ the top-20). Run after Sahaj's alerts; never throws for a friend problem it can report. */
export async function runFriendAlerts(
  mine: DataClient,
  o: { env?: FriendEnv; friend?: DataClient; api?: Api; now?: Date; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; log?: (s: string) => void; holidays?: Holidays; dryRun?: boolean } = {},
): Promise<{ posted: boolean; report: string[] }> {
  const log = o.log ?? ((s: string) => console.error(s))
  const env = o.env ?? friendEnv()
  const missing = friendMissing(env)
  if (missing && !o.dryRun) return log(missing), { posted: false, report: [missing] }
  const friend = o.friend ?? new DataClient({ token: env.token, repo: env.repo ?? undefined, fetch: o.fetch })
  const now = (o.now ?? new Date()).getTime()
  const holidays = o.holidays ?? (holidayFile as unknown as Holidays)

  const [settings, lots, watch] = await Promise.all([
    friend.readJson<AlertSettings>('alerts/settings.json'),
    friend.readJson<Lot[]>('holdings/lots.json'),
    friend.readJson<WatchItem[]>('watchlist.json'),
  ])
  const s = settings.data
  if (!s?.discordSetUp) return log('dashboard: has not ticked "I sent Sahaj…" yet, nothing sent'), { posted: false, report: ['not set up in his app'] }
  if (s.priceAlerts === false) return log('dashboard: price alerts switched off in his app'), { posted: false, report: ['price alerts off'] }

  const [top20, quotesFile, stories, outlets, state] = await Promise.all([
    mine.readJson<Top20Row[]>('market/top20.json'),
    mine.readJson<Record<string, QuoteIn>>('market/quotes.json'),
    mine.readJson<Story[]>('news/stories.json'),
    mine.readJson<Outlet[]>('news/outlets.json'),
    mine.readJson<AlertState>(ALERTS_STATE),
  ])
  const universe = universeOf(lots.data, watch.data, top20.data)
  // his prices: Sahaj's quotes file already has the top-20 and shared tickers; the rest is fetched now, kept in memory only
  const quotes: Record<string, QuoteIn> = { ...(quotesFile.data ?? {}) }
  const extra = allSymbols(universe).filter((t) => !quotes[t])
  if (extra.length && !o.api) log(`dashboard: ${extra.length} of his tickers have no price this run (no price service)`)
  if (extra.length && o.api) {
    for (let i = 0; i < extra.length; i += 20) {
      const part = extra.slice(i, i + 20)
      const body = await o.api<Record<string, YQuote>>(`/api/quotes?s=${part.map(encodeURIComponent).join(',')}`).catch((e: Error) => (log(`dashboard: price service failed: ${e.message}`), {} as Record<string, YQuote>))
      for (const t of part) {
        const r = body[t]
        if (r && !r.error && !r.suspect && r.price > 0 && r.currency) quotes[t] = { ...r, fetched: r.fetched ?? new Date(now).toISOString(), suspect: false, stale: false } as unknown as QuoteIn
      }
    }
  }
  const found = findAlerts({ quotes, universe, now, holidays, settings: s })
  const quiet = quietState(now, friendQuiet(s))
  const d = decide({ fresh: found.alerts, state: state.data, now, quiet, snoozed: isSnoozed(s, now) })
  for (const k of found.skipped) log(`dashboard: skipped ${k.ticker}: ${k.reason}`)
  for (const r of d.report) log(`dashboard: ${r}`)

  let posted = false
  if (d.post) {
    const names = new Map((outlets.data ?? []).map((x) => [x.id, x.name]))
    const story = (a: Alert) => topStory(a.ticker, stories.data, (id) => names.get(id) ?? id, now)
    const { message, wake } = buildMessage(d.post, { story })
    if (o.dryRun) log(`dashboard (dry run, not sent): ${d.post.fresh.length} new, ${d.post.away.length} released: ${JSON.stringify(message).slice(0, 300)}`)
    else {
      const res = await sendWebhook(env.webhook!, message, { wake, fetch: o.fetch, sleep: o.sleep })
      if (!res.ok) throw new Error(`dashboard: Discord message not sent: ${redact(res.error, env.webhook)}`)
      posted = true
      log(`dashboard: posted 1 message (${describeWebhook()}): ${d.post.fresh.length} new, ${d.post.away.length} released`)
    }
  }
  if (o.dryRun) return { posted, report: d.report }
  const next: AlertState = { lastRun: new Date(now).toISOString(), sent: d.sent, held: d.held, updated: new Date(now).toISOString() }
  const problem = validate(ALERTS_STATE, next)
  if (problem) throw new Error(`dashboard: state not saved: ${problem}`)
  await mine.writeText(ALERTS_STATE, JSON.stringify(next) + '\n', 'dashboard: alerts state')
  return { posted, report: d.report }
}

/** Breaking news for him: the same stories, his countries, his quiet hours. Called by the news job. */
export async function runFriendBreaking(
  mine: DataClient,
  o: { stories: Story[]; outlets: Outlet[]; env?: FriendEnv; friend?: DataClient; now?: Date; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; log?: (s: string) => void; dryRun?: boolean },
): Promise<{ posted: number; report: string[] }> {
  const log = o.log ?? ((s: string) => console.error(s))
  const env = o.env ?? friendEnv()
  const missing = friendMissing(env)
  if (missing && !o.dryRun) return log(missing), { posted: 0, report: [missing] }
  const friend = o.friend ?? new DataClient({ token: env.token, repo: env.repo ?? undefined, fetch: o.fetch })
  const now = (o.now ?? new Date()).getTime()
  const [settings, state] = await Promise.all([friend.readJson<AlertSettings>('alerts/settings.json'), mine.readJson<BreakingState>(BREAKING_STATE)])
  const s = settings.data
  if (!s?.discordSetUp) return log('dashboard breaking news: not set up in his app, nothing sent'), { posted: 0, report: ['not set up in his app'] }
  const outlets = new Map(o.outlets.map((x) => [x.id, x]))
  const d = decideBreaking({ stories: o.stories, outlets, state: state.data, now, quiet: quietState(now, friendQuiet(s)), settings: s })
  for (const r of d.report) log(`dashboard breaking news: ${r}`)
  if (d.post.length) {
    const message = breakingMessage(d.post, { outlets, catchUp: d.catchUp, now })
    if (o.dryRun) log(`dashboard breaking news (dry run, not sent): ${d.post.map((p) => `"${p.story.title.slice(0, 60)}"`).join('; ')}`)
    else {
      const res = await sendWebhook(env.webhook!, message, { fetch: o.fetch, sleep: o.sleep })
      if (!res.ok) throw new Error(`dashboard breaking news: not sent: ${redact(res.error, env.webhook)}`)
      log(`dashboard breaking news: posted ${d.post.length} (${describeWebhook()})`)
    }
  }
  if (o.dryRun) return { posted: 0, report: d.report }
  const problem = validate(BREAKING_STATE, d.next)
  if (problem) throw new Error(`dashboard breaking news: state not saved: ${problem}`)
  await mine.writeText(BREAKING_STATE, JSON.stringify(d.next) + '\n', 'dashboard: breaking-news state')
  return { posted: d.post.length, report: d.report }
}

/** One clearly labelled test message to his Discord (the "Send test ping to my mate" button). Reads no data. */
export function friendTestMessage(now: number): WebhookMessage {
  return {
    content: 'TEST from your Dashboard pings (not a real alert)',
    embeds: [{
      title: 'Your Discord is connected',
      description: `Sent by Sahaj at ${perthLabel(now)} Perth time. From now on: price alerts for your holdings and watchlist, breaking news, and reminders for your to-dos, habits and schedule. Change what you get in your Dashboard: Settings → Alerts.`,
      footer: { text: FOOTER },
    }],
  }
}
export async function runFriendTest(o: { env?: FriendEnv; now?: Date; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; log?: (s: string) => void } = {}): Promise<void> {
  const log = o.log ?? ((s: string) => console.error(s))
  const env = o.env ?? friendEnv()
  if (!isWebhookUrl(env.webhook)) throw new Error('dashboard test: the DASHBOARD_DISCORD_WEBHOOK secret is missing or is not a Discord webhook address')
  const res = await sendWebhook(env.webhook, friendTestMessage((o.now ?? new Date()).getTime()), { fetch: o.fetch, sleep: o.sleep })
  if (!res.ok) throw new Error(`dashboard test: not sent: ${redact(res.error, env.webhook)}`)
  log(`dashboard test: posted 1 message (${describeWebhook()})`)
}
