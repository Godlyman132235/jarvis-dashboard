// The Sunday portfolio digest (J18). Runs inside the news job (news.yml), which already runs on Sunday, so no new timer.
// Every run keeps the week's stories about his names (alerts/digest.json). On Sunday from 9 am Perth it posts ONE message
// to Discord and remembers that Sunday. Plain code, no model. Rules: app/src/lib/digest.ts.
// Webhook: DISCORD_WEBHOOK_URL (#alerts) when the job has it, else DISCORD_WEBHOOK_URL_NEWS (#breaking-news), which
// news.yml passes today. Logs carry counts only: no names, amounts or notes.
import { isSnoozed, localParts, type AlertSettings, type Holidays } from '../app/src/lib/alerts'
import { addDays, todayPerth } from '../app/src/lib/dates'
import { describeWebhook, isWebhookUrl, redact, sendWebhook } from '../app/src/lib/discord'
import {
  collectNews, digestMessage, digestNames, fittingNews, fxFrom, holdingMove, isSunday, reasonFor, verdictFor, watchMove,
  type Close, type DigestState, type Name, type ReasonsFile, type Row,
} from '../app/src/lib/digest'
import { symbolOfLot, type Lot } from '../app/src/lib/market'
import { quietState, type Term } from '../app/src/lib/quiet'
import type { WatchItem } from '../app/src/lib/watchlist'
import type { Decision } from '../app/src/finance/decisions'
import type { Outlet, Story } from '../app/src/news/core'
import type { DataClient } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'
import holidayFile from './market-holidays.json'
import { candlesFrom, localApi, type Api } from './prices'

export const DIGEST_STATE = 'alerts/digest.json'
export const REASONS = 'news/reasons.json'
/** Not before 9 am Perth; until 1 pm it waits for his Claude's check of the reasons, then goes without. */
const FROM_MIN = 9 * 60
const WAIT_UNTIL_MIN = 13 * 60

type Chart = { quote: { currency: string | null }; points: Parameters<typeof candlesFrom>[0] }
type Reads = Record<string, { sentiment?: number | null; market?: boolean | null }>

export async function runDigest(
  data: DataClient,
  o: { stories: Story[]; outlets: Outlet[]; now?: Date; webhook?: string | null; fetch?: typeof fetch; sleep?: (ms: number) => Promise<void>; api?: Api; log?: (s: string) => void },
): Promise<string> {
  const log = o.log ?? ((s: string) => console.error(s))
  const done = (s: string) => (log(`sunday digest: ${s}`), s)
  const now = o.now ?? new Date()
  const today = todayPerth(now)
  const api = o.api ?? localApi

  const [lotsFile, watchFile, stateFile] = await Promise.all([
    data.readJson<Lot[]>('holdings/lots.json'),
    data.readJson<WatchItem[]>('watchlist.json'),
    data.readJson<DigestState>(DIGEST_STATE),
  ])
  const lots = lotsFile.data ?? []
  const { holdings, watching } = digestNames(lots, watchFile.data ?? [])
  const owned = holdings.length > 0
  const names = owned ? holdings : watching

  const outletNames = new Map(o.outlets.map((x) => [x.id, x.name]))
  const news = collectNews(stateFile.data, o.stories, [...holdings, ...watching], (id) => outletNames.get(id) ?? id, now)
  let state: DigestState = { sent: stateFile.data?.sent ?? null, news: stateFile.data?.news ?? {} }
  const save = async (next: DigestState) => {
    const file = { ...next, updated: now.toISOString() }
    const problem = validate(DIGEST_STATE, file)
    if (problem) throw new Error(`Not saved: ${problem}`)
    await data.writeText(DIGEST_STATE, JSON.stringify(file) + '\n', 'news: sunday digest')
    state = next
  }
  // only when something changed: the job runs many times a day
  if (JSON.stringify(news) !== JSON.stringify(state.news)) await save({ ...state, news })

  const minute = localParts('Australia/Perth', now).min
  if (!isSunday(today) || minute < FROM_MIN) return 'not time yet'
  if (state.sent === today) return 'already posted'
  if (!names.length) return done('no holdings and no watchlist, nothing to report')
  const webhook = o.webhook !== undefined ? o.webhook : process.env.DISCORD_WEBHOOK_URL || process.env.DISCORD_WEBHOOK_URL_NEWS || null
  if (!isWebhookUrl(webhook)) return done('no Discord webhook in this run, nothing sent')
  const [settings, terms, decisions, reasons] = await Promise.all([
    data.readJson<AlertSettings>('alerts/settings.json'),
    data.readJson<Term[]>('schedule/terms.json'),
    data.readJson<Decision[]>('portfolio/decisions.json'),
    data.readJson<ReasonsFile>(REASONS).catch(() => ({ data: null })),
  ])
  if (isSnoozed(settings.data, now)) return done('waiting, alerts are paused')
  const quiet = quietState(now, terms.data)
  if (quiet.kind !== 'free') return done(`waiting (quiet: ${quiet.kind})`)

  const checked = reasons.data && !validate(REASONS, reasons.data) ? reasons.data : null
  const noted = names.map((name) => {
    const decision = reasonFor(decisions.data ?? [], name, owned)
    return { name, decision, verdict: decision ? verdictFor(checked, decision, today) : null }
  })
  if (minute < WAIT_UNTIL_MIN && noted.some((n) => n.decision && !n.verdict)) return done('waiting for the check of your reasons (until 1 pm)')

  // prices: a month of daily closes per name, and the week's exchange rates
  const charts = new Map<string, { closes: Close[]; currency: string | null }>()
  for (const n of names) {
    try {
      const c = await api<Chart>(`/api/chart?s=${encodeURIComponent(n.symbol)}&range=1mo`)
      charts.set(n.symbol, { closes: candlesFrom(c.points, n.symbol, now.getTime(), holidayFile as unknown as Holidays), currency: c.quote.currency })
    } catch {
      /* shown as no data */
    }
  }
  // every name failing means the price service is down: try again next run rather than post an empty digest
  if (!charts.size) return done('no prices could be fetched, will try again')
  const rates: Record<string, { date: string; rate: number }[] | null> = {}
  if (owned) {
    for (const ccy of new Set(lots.map((l) => l.currency).filter((c) => c !== 'AUD'))) {
      rates[ccy] = await api<{ rates: { date: string; rate: number }[] }>(`/api/fxseries?base=${ccy}&to=AUD&from=${addDays(today, -20)}`).then((r) => r.rates, () => null)
    }
    // a missing rate is usually a short outage: wait for it until the afternoon
    if (minute < WAIT_UNTIL_MIN && Object.values(rates).some((r) => !r)) return done('no exchange rate yet, will try again')
  }
  const reads: Reads = {}
  for (let back = 6; back >= 0; back--) {
    const f = await data.readJson<{ items: Reads }>(`news/scores/${addDays(today, -back)}.json`).catch(() => ({ data: null }))
    Object.assign(reads, f.data?.items ?? {})
  }

  const fx = fxFrom(rates)
  const rows: Row[] = noted.map(({ name, decision, verdict }: { name: Name; decision: Decision | null; verdict: Row['verdict'] }) => {
    const c = charts.get(name.symbol)
    const move = !c
      ? ({ ok: false, missing: 'price could not be fetched' } as const)
      : owned
        ? holdingMove(lots.filter((l) => symbolOfLot(l) === name.symbol), c.closes, c.currency, fx, today)
        : watchMove(c.closes, c.currency, today)
    return { name, move, decision, verdict, news: move.ok ? fittingNews(state.news?.[name.symbol] ?? [], move.pct, (u) => reads[u], today) : [] }
  })

  // marked as posted BEFORE sending, so a failed save can never post it twice; a failed send takes the mark back
  const before = state.sent ?? null
  await save({ ...state, sent: today })
  const res = await sendWebhook(webhook, digestMessage(rows, { owned, sunday: today }), { fetch: o.fetch, sleep: o.sleep })
  if (!res.ok) {
    await save({ ...state, sent: before })
    throw new Error(`sunday digest not sent: ${redact(res.error, webhook)}`)
  }
  return done(`posted to Discord (${describeWebhook()}), ${rows.length} name(s)`)
}
