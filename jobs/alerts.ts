// Alerts job (Phase 7c): runs right after the prices job. Plain code, no model.
// Reads quotes + holdings + watchlist + top-20 + settings + state + school terms + news, decides what
// to send or hold (app/src/lib/alerts.ts, quiet hours in quiet.ts), posts ONE message to Discord #alerts
// through the secret DISCORD_WEBHOOK_URL, and writes alerts/state.json (sent keys + held queue).
// Run in GitHub Actions or on the Mac: `npm run alerts`. Research only: no advice words.
import { buildMessage, decide, findAlerts, isSnoozed, testAlertMessage, topStory, type Alert, type AlertSettings, type AlertState, type Holidays, type QuoteIn, type Skip } from '../app/src/lib/alerts'
import { describeWebhook, isWebhookUrl, redact, sendWebhook } from '../app/src/lib/discord'
import { quietState, type Term } from '../app/src/lib/quiet'
import type { Outlet, Story } from '../app/src/news/core'
import { DataClient, noTokenHelp, readToken } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'
import holidayFile from './market-holidays.json'
import { loadUniverse } from './universe'
import { runCalendarPings } from './calendar'
import { runFriendAlerts, runFriendTest } from './friend'
import { localApi } from './prices'

export interface AlertsResult {
  posted: boolean
  sent: number
  released: number
  held: number
  skipped: Skip[]
  report: string[]
}

export const NO_WEBHOOK =
  'No Discord webhook in this run: the DISCORD_WEBHOOK_URL secret is missing or not a Discord webhook address. Add it once on GitHub: ' +
  'jarvis-dashboard → Settings → Secrets and variables → Actions → New repository secret, name DISCORD_WEBHOOK_URL, ' +
  'value the webhook address of your #alerts channel (Discord → channel settings → Integrations → Webhooks → Copy Webhook URL).'

export async function runAlerts(
  data: DataClient,
  o: { now?: Date; webhook?: string | null; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; log?: (s: string) => void; holidays?: Holidays } = {},
): Promise<AlertsResult> {
  const log = o.log ?? ((s: string) => console.error(s))
  const now = (o.now ?? new Date()).getTime()
  const nowIso = new Date(now).toISOString()
  const holidays = o.holidays ?? (holidayFile as unknown as Holidays)

  const [{ universe }, quotes, settings, state, terms, stories, outlets] = await Promise.all([
    loadUniverse(data),
    data.readJson<Record<string, QuoteIn>>('market/quotes.json'),
    data.readJson<AlertSettings>('alerts/settings.json'),
    data.readJson<AlertState>('alerts/state.json'),
    data.readJson<Term[]>('schedule/terms.json'),
    data.readJson<Story[]>('news/stories.json'),
    data.readJson<Outlet[]>('news/outlets.json'),
  ])

  const found = findAlerts({ quotes: quotes.data ?? {}, universe, now, holidays, settings: settings.data })
  const quiet = quietState(now, terms.data)
  const d = decide({ fresh: found.alerts, state: state.data, now, quiet, snoozed: isSnoozed(settings.data, now) })
  for (const s of found.skipped) log(`skipped ${s.ticker}: ${s.reason}`)
  for (const r of d.report) log(r)

  let posted = false
  if (d.post) {
    const webhook = o.webhook ?? process.env.DISCORD_WEBHOOK_URL ?? null
    if (!isWebhookUrl(webhook)) throw new Error(NO_WEBHOOK)
    const names = new Map((outlets.data ?? []).map((x) => [x.id, x.name]))
    const story = (a: Alert) => topStory(a.ticker, stories.data, (id) => names.get(id) ?? id, now)
    const { message, wake } = buildMessage(d.post, { story })
    const res = await sendWebhook(webhook, message, { wake, fetch: o.fetch, sleep: o.sleep })
    if (!res.ok) {
      // nothing is marked as sent: the next run tries again (a deleted webhook, 404, needs a new secret)
      throw new Error(`${res.dead ? 'Alerts stopped: ' : 'Discord message not sent: '}${redact(res.error, webhook)}`)
    }
    posted = true
    log(`posted 1 message to Discord (${describeWebhook()}): ${d.post.fresh.length} new, ${d.post.away.length} released${res.retries ? `, after ${res.retries} retry(ies)` : ''}`)
  }

  const next: AlertState = { lastRun: nowIso, sent: d.sent, held: d.held, updated: nowIso }
  const problem = validate('alerts/state.json', next)
  if (problem) throw new Error(`Not saved: ${problem}`)
  await data.writeText('alerts/state.json', JSON.stringify(next, null, 2) + '\n', 'alerts: state')
  // the day-before message for results, dividend and central bank dates (J17), same #alerts channel. Best effort:
  // a problem there never fails the price alerts.
  await runCalendarPings(data, { now: o.now, webhook: o.webhook, fetch: o.fetch, sleep: o.sleep, log }).catch((e) => log(redact((e as Error).message)))
  return { posted, sent: d.post?.fresh.length ?? 0, released: d.post?.away.length ?? 0, held: d.held.length, skipped: found.skipped, report: d.report }
}

/** ALERTS_TEST=1: post one clearly labelled test message and stop. Reads and writes no data. */
export async function runTestAlert(o: { now?: Date; webhook?: string | null; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; log?: (s: string) => void } = {}): Promise<void> {
  const log = o.log ?? ((s: string) => console.error(s))
  const webhook = o.webhook ?? process.env.DISCORD_WEBHOOK_URL ?? null
  if (!isWebhookUrl(webhook)) throw new Error(NO_WEBHOOK)
  const res = await sendWebhook(webhook, testAlertMessage(o.now ?? new Date()), { fetch: o.fetch, sleep: o.sleep })
  if (!res.ok) throw new Error(`Test alert not sent: ${redact(res.error, webhook)}`)
  log(`posted 1 test message to Discord (${describeWebhook()})`)
}

// CLI
if (process.argv[1] && /alerts\.(m?js|ts)$/.test(process.argv[1])) {
  const fail = (what: string) => (e: unknown) => {
    console.error(`${what} failed: ${redact((e as Error).message)}`)
    process.exit(1)
  }
  if (process.env.FRIEND_TEST === '1') {
    runFriendTest().then(() => process.exit(0), fail('friend test'))
  } else if (process.env.ALERTS_TEST === '1') {
    runTestAlert().then(() => process.exit(0), fail('test alert'))
  } else {
    const token = readToken()
    if (!token) {
      console.error(noTokenHelp())
      process.exit(1)
    }
    const mine = new DataClient({ token, repo: process.env.JARVIS_DATA_REPO })
    // the friend's alerts run after Sahaj's, best effort: a problem on his side never fails Sahaj's job
    const friend = () => runFriendAlerts(mine, { api: localApi }).catch((e) => console.error(redact((e as Error).message)))
    runAlerts(mine).then(friend, async (e) => (await friend(), Promise.reject(e))).then(() => process.exit(0), fail('alerts job'))
  }
}
