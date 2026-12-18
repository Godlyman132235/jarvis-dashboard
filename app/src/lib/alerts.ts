// Price alerts (Phase 7a). Pure rules, no network and no browser APIs: the alerts job
// (jobs/alerts.ts) feeds it data and posts what it decides. Plain code, no Claude.
// Research only: nothing here uses advice words (buy, sell, target); "you hold" is just the
// relation of the ticker to Sahaj's portfolio.
//
// Rules (docs/spec/phase-7.md):
//  - holdings + watchlist: |day move vs previous close| >= 5%. Top-20 (S&P 500, ASX 200) only at >= 15%.
//  - tiers 5/10/15/20; dedupe key TICKER|dir|tier|tradingDate.
//  - skip: suspect (>60%), no previous close, stale quote, market closed / holiday.
//  - quiet hours: 5% to <15% held to the next free time; >=15% sent now except school (held to 15:05).
import { exchangeOf } from './market'
import { hmToMin, wall } from './schedule'
import type { Quiet } from './quiet'
import { perthLabel } from './quiet'
import type { Embed, WebhookMessage } from './discord'

export const FOOTER = 'Research only. Not financial advice.'
export const UP = 0x2bb673
export const DOWN = 0xe5484d

export type Market = 'ASX' | 'US'
export type Relation = 'holding' | 'watchlist' | 'top20'

// ---------- market hours (Intl, so daylight saving in Sydney and New York is handled) ----------

/** jobs/market-holidays.json: per market, closed days and early-close times (local "HH:MM"). Keys starting "_" are notes. */
export interface Holidays {
  ASX?: { closed?: Record<string, string>; early?: Record<string, string> }
  US?: { closed?: Record<string, string>; early?: Record<string, string> }
}

export const SESSIONS: Record<Market, { tz: string; open: string; close: string; graceMin: number; staleMin: number; locale: string }> = {
  // ASX: 10:00 open, closing auction done ~16:10. Quotes are ~20 minutes delayed.
  ASX: { tz: 'Australia/Sydney', open: '10:00', close: '16:10', graceMin: 5, staleMin: 60, locale: 'en-AU' },
  // NYSE/Nasdaq: 09:30-16:00; the final print can land a few minutes after the bell.
  US: { tz: 'America/New_York', open: '09:30', close: '16:00', graceMin: 15, staleMin: 45, locale: 'en-US' },
}

export const marketOf = (ticker: string): Market => exchangeOf(ticker)

/** Local calendar date, minutes since midnight and weekday of an instant in a time zone. */
export function localParts(tz: string, t: number | Date): { date: string; min: number; weekday: string } {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(t)
      .map((x) => [x.type, x.value]),
  )
  return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute), weekday: p.weekday }
}

export interface MarketState {
  open: boolean
  /** the market's own calendar date right now */
  date: string
  reason: string | null
}

export function marketState(m: Market, now: number | Date, holidays?: Holidays | null): MarketState {
  const s = SESSIONS[m]
  const lp = localParts(s.tz, now)
  if (lp.weekday === 'Sat' || lp.weekday === 'Sun') return { open: false, date: lp.date, reason: 'weekend' }
  const closed = holidays?.[m]?.closed?.[lp.date]
  if (closed) return { open: false, date: lp.date, reason: `holiday: ${closed}` }
  const close = holidays?.[m]?.early?.[lp.date] ?? s.close
  const open = lp.min >= hmToMin(s.open) && lp.min < hmToMin(close) + s.graceMin
  return { open, date: lp.date, reason: open ? null : lp.min < hmToMin(s.open) ? 'before the open' : 'after the close' }
}

export const anyMarketOpen = (now: number | Date, holidays?: Holidays | null): { ASX: boolean; US: boolean } => ({
  ASX: marketState('ASX', now, holidays).open,
  US: marketState('US', now, holidays).open,
})

// ---------- settings, thresholds, tiers ----------

export interface AlertSettings {
  snoozeUntil?: string | null
  /** day move that starts an alert for holdings + watchlist (default 5) */
  alertPct?: number
  /** day move that also breaks sleep / Muay Thai / work and covers the top-20 (default 15) */
  wakePct?: number
  leadMinutes?: number
  habitTime?: string
  /** the two quick reminder times offered on a to-do or habit (default 17:00 and 20:00) */
  remindTimes?: [string, string]
  /** address of the reminders timer's /health page (Settings → Alerts); empty = timer not set up */
  remindersUrl?: string | null
  /** the friend's Dashboard: his own nightly quiet hours, Perth time (Sahaj's version uses his routine instead) */
  quietHours?: { from: string; to: string } | null
  /** the friend's Dashboard: he sent Sahaj his webhook and read key (shows the reminder fields) */
  discordSetUp?: boolean
  /** the friend's Dashboard: price alerts for his holdings and watchlist (missing = on) */
  priceAlerts?: boolean
  /** breaking-news pings to Discord #breaking-news (lib/breaking.ts); missing = on, India + Australia + USA */
  breaking?: { on?: boolean; regions?: string[] }
  updated?: string
}

export const DEFAULTS = { alertPct: 5, wakePct: 15 }

export const DEFAULT_REMIND_TIMES: [string, string] = ['17:00', '20:00']
const HM_OK = /^([01]\d|2[0-3]):[0-5]\d$/

/** The two quick reminder times (chips on a to-do or habit), falling back to 5 pm and 8 pm. */
export function remindTimesOf(s?: AlertSettings | null): [string, string] {
  const t = s?.remindTimes
  return Array.isArray(t) && t.length === 2 && t.every((x) => typeof x === 'string' && HM_OK.test(x)) ? [t[0], t[1]] : DEFAULT_REMIND_TIMES
}

export const isSnoozed = (s: AlertSettings | null | undefined, now: number | Date): boolean => {
  const until = s?.snoozeUntil ? Date.parse(s.snoozeUntil) : NaN
  return Number.isFinite(until) && until > (typeof now === 'number' ? now : now.getTime())
}

export function thresholds(s?: AlertSettings | null): { alert: number; wake: number; tiers: number[] } {
  const alert = s?.alertPct && s.alertPct > 0 ? s.alertPct : DEFAULTS.alertPct
  const wake = s?.wakePct && s.wakePct >= alert ? s.wakePct : Math.max(DEFAULTS.wakePct, alert)
  const tiers = [...new Set([alert, 10, wake, 20])].filter((x) => x >= alert).sort((a, b) => a - b)
  return { alert, wake, tiers }
}

/** The highest tier at or below |pct| (moves past 20% stay tier 20), or null under the first tier. */
export function tierOf(absPct: number, tiers: number[] = [5, 10, 15, 20]): number | null {
  let t: number | null = null
  for (const x of tiers) if (absPct >= x) t = x
  return t
}

export const round2 = (x: number) => Math.round(x * 100) / 100
const SYMBOL_OK = /^[A-Z0-9.^=-]{1,20}$/

// ---------- from quotes to alerts ----------

/** The part of a market/quotes.json record the rules read. */
export interface QuoteIn {
  price: number | null
  prevClose?: number | null
  currency: string
  asOf: string
  source: string
  name?: string | null
  stale?: boolean
  suspect?: boolean
  delayed?: boolean
}

export interface Universe {
  holdings: string[]
  watchlist: string[]
  top20: { ticker: string; index: string }[]
}

export interface Alert {
  key: string
  ticker: string
  name: string | null
  dir: 'up' | 'down'
  tier: number
  tradingDate: string
  /** signed day move vs previous close, 2 decimals */
  pct: number
  price: number
  prevClose: number
  currency: string
  asOf: string
  market: Market
  delayed: boolean
  source: string
  relation: Relation
  index: string | null
  /** at or above the wake threshold: may break sleep / Muay Thai / work (never school) */
  wake: boolean
}

export interface Held extends Alert {
  heldAt: string
  heldFor: 'quiet' | 'school'
}

export const alertKey = (ticker: string, dir: 'up' | 'down', tier: number, tradingDate: string) => `${ticker}|${dir}|${tier}|${tradingDate}`

export interface Skip {
  ticker: string
  reason: string
}

/** Which tickers are in play and how each relates to Sahaj (holding beats watchlist beats top-20). */
export function relations(u: Universe): Map<string, { relation: Relation; index: string | null }> {
  const m = new Map<string, { relation: Relation; index: string | null }>()
  for (const t of u.top20) m.set(t.ticker.toUpperCase(), { relation: 'top20', index: t.index })
  for (const t of u.watchlist) m.set(t.toUpperCase(), { relation: 'watchlist', index: m.get(t.toUpperCase())?.index ?? null })
  for (const t of u.holdings) m.set(t.toUpperCase(), { relation: 'holding', index: m.get(t.toUpperCase())?.index ?? null })
  return m
}

export function findAlerts(a: {
  quotes: Record<string, QuoteIn | undefined>
  universe: Universe
  now: number | Date
  holidays?: Holidays | null
  settings?: AlertSettings | null
}): { alerts: Alert[]; skipped: Skip[] } {
  const now = typeof a.now === 'number' ? a.now : a.now.getTime()
  const th = thresholds(a.settings)
  const alerts: Alert[] = []
  const skipped: Skip[] = []
  for (const [ticker, rel] of relations(a.universe)) {
    const q = a.quotes[ticker]
    if (!q || !SYMBOL_OK.test(ticker)) continue // no quote yet: nothing to say, nothing invented
    const skip = (reason: string) => skipped.push({ ticker, reason })
    if (!(typeof q.price === 'number' && q.price > 0)) { skip('no price'); continue }
    if (!(typeof q.prevClose === 'number' && q.prevClose > 0)) { skip('no previous close'); continue }
    if (!q.currency) { skip('no currency'); continue }
    const raw = ((q.price - q.prevClose) / q.prevClose) * 100
    const pct = round2(raw) // the number shown is the number tested
    const need = rel.relation === 'top20' ? th.wake : th.alert
    if (Math.abs(pct) < need && !q.suspect) continue
    if (q.suspect || Math.abs(raw) > 60) { skip(`suspect move of ${pct}% (over 60%): held back, not alerted`); continue }
    if (q.stale) { skip('stale (last fetch failed)'); continue }
    const market = marketOf(ticker)
    const ms = marketState(market, now, a.holidays)
    if (!ms.open) { skip(`market closed (${ms.reason})`); continue }
    const asOf = Date.parse(q.asOf)
    if (!Number.isFinite(asOf)) { skip('quote time missing'); continue }
    const tradingDate = localParts(SESSIONS[market].tz, asOf).date
    if (tradingDate !== ms.date) { skip(`quote is from ${tradingDate}, not today's session`); continue }
    if (now - asOf > SESSIONS[market].staleMin * 60_000) { skip(`stale (quote is ${Math.round((now - asOf) / 60000)} min old)`); continue }
    const tier = tierOf(Math.abs(pct), th.tiers)
    if (tier === null) continue
    const dir = pct > 0 ? 'up' : 'down'
    alerts.push({
      key: alertKey(ticker, dir, tier, tradingDate),
      ticker,
      name: q.name ? cleanText(q.name, 60) || null : null,
      dir,
      tier,
      tradingDate,
      pct,
      price: q.price,
      prevClose: q.prevClose,
      currency: q.currency,
      asOf: q.asOf,
      market,
      delayed: market === 'ASX' ? true : !!q.delayed,
      source: q.source,
      relation: rel.relation,
      index: rel.index,
      wake: Math.abs(pct) >= th.wake,
    })
  }
  return { alerts, skipped }
}

// ---------- hold / release ----------

export interface AlertState {
  sent?: Record<string, string>
  held?: Held[]
  lastRun?: string
  updated?: string
}

export interface Post {
  fresh: Alert[]
  away: Held[]
  /** a >=15% alert is in this message: add the wake line */
  wake: boolean
}

export interface Decision {
  post: Post | null
  sent: Record<string, string>
  held: Held[]
  report: string[]
}

const DAY = 86400_000
export const SENT_KEEP_MS = 7 * DAY
export const HELD_KEEP_MS = 2 * DAY

/** Can this alert be sent in the current state? Free: all. Sleep / Muay Thai / work: only >=15%. School: none. */
export const canSendNow = (a: { wake: boolean }, q: Pick<Quiet, 'kind'>): boolean => q.kind === 'free' || (a.wake && q.kind !== 'school')

export function decide(a: { fresh: Alert[]; state: AlertState | null | undefined; now: number | Date; quiet: Quiet; snoozed?: boolean }): Decision {
  const now = typeof a.now === 'number' ? a.now : a.now.getTime()
  const nowIso = new Date(now).toISOString()
  const sent: Record<string, string> = {}
  for (const [k, t] of Object.entries(a.state?.sent ?? {})) if (now - Date.parse(t) <= SENT_KEEP_MS) sent[k] = t
  const report: string[] = []
  let queue = (a.state?.held ?? []).filter((h) => !sent[h.key])
  const old = queue.filter((h) => now - Date.parse(h.heldAt) > HELD_KEEP_MS)
  if (old.length) report.push(`dropped ${old.length} held alert(s) older than 2 days`)
  queue = queue.filter((h) => now - Date.parse(h.heldAt) <= HELD_KEEP_MS)
  if (a.snoozed) {
    report.push('paused (snooze is on): nothing sent, nothing marked as sent')
    return { post: null, sent, held: queue, report }
  }
  const fresh = a.fresh.filter((x) => !sent[x.key]).sort((x, y) => Number(y.wake) - Number(x.wake) || Math.abs(y.pct) - Math.abs(x.pct))
  // 1. release what can go now
  const away = queue.filter((h) => canSendNow(h, a.quiet))
  let keep = queue.filter((h) => !canSendNow(h, a.quiet))
  const freshNow: Alert[] = []
  const superseded: string[] = []
  const heldFor: Held['heldFor'] = a.quiet.kind === 'school' ? 'school' : 'quiet'
  // 2. new alerts: send, or hold (one entry per ticker, the latest value)
  for (const x of fresh) {
    if (canSendNow(x, a.quiet)) {
      const i = away.findIndex((h) => h.ticker === x.ticker)
      if (i >= 0) {
        if (away[i].key !== x.key) superseded.push(away[i].key)
        away.splice(i, 1) // the newest value replaces the held one (shown once, not twice)
      }
      const j = keep.findIndex((h) => h.ticker === x.ticker)
      if (j >= 0) {
        if (keep[j].key !== x.key) superseded.push(keep[j].key)
        keep = keep.filter((_, n) => n !== j)
      }
      freshNow.push(x)
    } else {
      const j = keep.findIndex((h) => h.ticker === x.ticker)
      if (j >= 0) {
        if (keep[j].key !== x.key) superseded.push(keep[j].key)
        keep[j] = { ...x, heldAt: keep[j].heldAt, heldFor }
      } else keep.push({ ...x, heldAt: nowIso, heldFor })
    }
  }
  const post = freshNow.length || away.length ? { fresh: freshNow, away, wake: [...freshNow, ...away].some((x) => x.wake) } : null
  if (post) for (const x of [...freshNow, ...away]) sent[x.key] = nowIso
  for (const k of superseded) sent[k] = nowIso
  const nHeld = keep.length
  report.push(`quiet state ${a.quiet.kind}; ${freshNow.length} new to send, ${away.length} released from hold, ${nHeld} held`)
  return { post, sent, held: keep, report }
}

// ---------- message text ----------

/** Text from a feed or a quote name is untrusted: no mentions, links, markup or control characters. */
export function cleanText(s: string, max = 140): string {
  const t = String(s ?? '')
    .normalize('NFKC')
    .replace(/<[^>]*>/g, ' ') // html tags and <@123> / <#123> / <@&123> mentions
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/@/g, '') // no @everyone, @here, @name
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060\ufeff]/g, ' ')
    .replace(/[*_~`|>#[\]()\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`
}

/** A link we are willing to put in a message: http(s) only, brackets escaped. */
export function safeUrl(u: string | null | undefined): string | null {
  try {
    const x = new URL(String(u))
    if (x.protocol !== 'https:' && x.protocol !== 'http:') return null
    const href = x.href.replace(/\(/g, '%28').replace(/\)/g, '%29').replace(/\s/g, '%20')
    return href.length <= 500 ? href : null
  } catch {
    return null
  }
}

export interface StoryRef {
  title: string
  outlet: string
  url: string
}

interface StoryIn {
  title: string
  tickers: string[]
  score: number
  last: string
  articles: { outlet: string; url: string; time: string }[]
}

/** Top matching story for a ticker: best score among stories updated in the last 36 h. Null when none. */
export function topStory(ticker: string, stories: StoryIn[] | null | undefined, outletName: (id: string) => string, now: number | Date): StoryRef | null {
  const t = typeof now === 'number' ? now : now.getTime()
  const best = (stories ?? [])
    .filter((s) => s.tickers?.some((x) => x.toUpperCase() === ticker) && t - Date.parse(s.last) < 36 * 3600_000)
    .sort((x, y) => y.score - x.score)[0]
  if (!best) return null
  const art = [...best.articles].sort((x, y) => Date.parse(y.time) - Date.parse(x.time)).find((x) => safeUrl(x.url))
  const url = safeUrl(art?.url)
  const title = cleanText(best.title, 160)
  if (!art || !url || !title) return null
  return { title, outlet: cleanText(outletName(art.outlet), 40) || 'unknown outlet', url }
}

export const displayTicker = (t: string) => t.replace(/\.AX$/i, '').replace(/^\^/, '')
const sign = (n: number) => (n > 0 ? '+' : n < 0 ? '-' : '')
const fmtPct = (n: number) => `${sign(n)}${Math.abs(n).toFixed(2)}%`
const fmtNum = (n: number) => (Math.abs(n) >= 1 ? n.toFixed(2) : n.toPrecision(3))

function clockAt(m: Market, t: number): string {
  const s = SESSIONS[m]
  const parts = new Intl.DateTimeFormat(s.locale, { timeZone: s.tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }).formatToParts(t)
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? ''
  return `${get('hour')}:${get('minute')} ${get('timeZoneName')}`
}

const RELATION_TEXT = (a: Alert) =>
  a.relation === 'holding' ? 'You hold this' : a.relation === 'watchlist' ? 'On your watchlist' : `Top-20 by market cap${a.index ? ` (${a.index})` : ''}`

export function alertEmbed(a: Alert, story: StoryRef | null, away?: Held): Embed {
  const t = Date.parse(a.asOf)
  const arrow = a.dir === 'up' ? '▲' : '▼'
  const lines = [
    ...(away ? [`While you were away: held since ${perthLabel(Date.parse(away.heldAt))} AWST`] : []),
    `**${fmtNum(a.price)} ${a.currency}** · previous close ${fmtNum(a.prevClose)} ${a.currency}`,
    `Quote time: ${wall(t).hm} AWST (${clockAt(a.market, t)})${a.delayed ? ' · delayed 20 min' : ''}`,
    `Source: ${cleanText(a.source, 60)}`,
    RELATION_TEXT(a),
    story ? `Reason (top matching story): [${story.title}](${story.url}) · ${story.outlet}` : 'Reason: no clear reason found',
  ]
  return {
    title: `${arrow} ${displayTicker(a.ticker)} ${fmtPct(a.pct)}${a.name ? ` · ${a.name}` : ''}`,
    description: lines.join('\n'),
    color: a.dir === 'up' ? UP : DOWN,
    footer: { text: FOOTER },
  }
}

/**
 * One message for a whole price run: fresh alerts first, then "While you were away" ones.
 * At most 10 embeds: past that, the 10th says "+N more" and lists them in short form.
 */
export function buildMessage(post: Post, o: { story: (a: Alert) => StoryRef | null }): { message: WebhookMessage; wake: boolean } {
  const all: { a: Alert; away?: Held }[] = [...post.fresh.map((a) => ({ a })), ...post.away.map((h) => ({ a: h as Alert, away: h }))]
  const lines: string[] = []
  const wakers = all.filter((x) => x.a.wake)
  if (wakers.length) {
    const shown = wakers.slice(0, 5).map((x) => `${x.a.dir === 'up' ? '▲' : '▼'} ${displayTicker(x.a.ticker)} ${fmtPct(x.a.pct)}`)
    // @everyone is the only mention we ever allow, and the text around it is built from our own numbers only
    lines.push(`@everyone Big move: ${shown.join(', ')}${wakers.length > 5 ? `, +${wakers.length - 5} more` : ''}`)
  }
  const bits = [post.fresh.length ? `Price alerts: ${post.fresh.length}` : '', post.away.length ? `While you were away: ${post.away.length} held` : ''].filter(Boolean)
  lines.push(bits.join(' · '))
  const embeds: Embed[] = []
  if (all.length <= 10) for (const x of all) embeds.push(alertEmbed(x.a, o.story(x.a), x.away))
  else {
    for (const x of all.slice(0, 9)) embeds.push(alertEmbed(x.a, o.story(x.a), x.away))
    const rest = all.slice(9)
    embeds.push({
      title: `+${rest.length} more`,
      description: rest.map((x) => `${x.a.dir === 'up' ? '▲' : '▼'} ${displayTicker(x.a.ticker)} ${fmtPct(x.a.pct)} at ${fmtNum(x.a.price)} ${x.a.currency}`).join('\n'),
      footer: { text: FOOTER },
    })
  }
  return { message: { content: lines.join('\n'), embeds }, wake: post.wake }
}

/**
 * The "Send test alert" message (Part 2b): proves the #alerts webhook works without a real move.
 * No ticker and no price, so it can never be mistaken for a real alert; never pings anyone.
 */
export function testAlertMessage(now: number | Date): WebhookMessage {
  const t = typeof now === 'number' ? now : now.getTime()
  return {
    content: 'TEST alert from Jarvis (not a real price move)',
    embeds: [
      {
        title: 'TEST: #alerts is connected',
        description: `Sent by hand from the prices job at ${perthLabel(t)} AWST.\nReal alerts look like "▲ TICKER +5.2%" with price, previous close, quote time and source.`,
        footer: { text: FOOTER },
      },
    ],
  }
}
