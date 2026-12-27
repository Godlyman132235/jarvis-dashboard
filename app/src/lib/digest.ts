// The Sunday portfolio digest (J18): what each holding did this week in A$, the week's news that points the same way,
// and the reason he wrote down for it. Pure rules; jobs/digest.ts fetches and posts. No model runs here and no advice
// words: a reason comes only from his decision journal, and only his signed-in Claude's routine says whether this week
// tests it (news/reasons.json).
import { FOOTER, cleanText, displayTicker, safeUrl } from './alerts'
import { dayLabel } from './calendar'
import { addDays, todayPerth, weekday } from './dates'
import type { WebhookMessage } from './discord'
import { ccySymbol, money, pct, price, symbolOfLot, type Lot } from './market'
import type { WatchItem } from './watchlist'
import { ACTIONS, type Decision } from '../finance/decisions'
import type { Story } from '../news/core'
import { wordScore } from '../news/wordScore'

// ---------- what is kept through the week (news/stories.json only covers 48 hours) ----------

export interface DigestNews {
  /** Perth day the story started */
  day: string
  title: string
  outlet: string
  /** the article linked, then up to three more of the same story (Claude's read may be on any of them) */
  urls: string[]
}

export interface DigestState {
  /** the Sunday the last digest was posted for */
  sent?: string | null
  news?: Record<string, DigestNews[]>
  updated?: string
}

export interface Name {
  /** Yahoo symbol, e.g. VAS.AX */
  symbol: string
  /** every way news, lots and notes may write it */
  aliases: string[]
}

/** His holdings; with none, `watching` holds the watchlist instead. */
export function digestNames(lots: Lot[], watch: WatchItem[]): { holdings: Name[]; watching: Name[] } {
  const merge = (pairs: [string, string][]) => {
    const m = new Map<string, Set<string>>()
    for (const [symbol, raw] of pairs) m.set(symbol, (m.get(symbol) ?? new Set([symbol])).add(raw))
    return [...m].map(([symbol, a]) => ({ symbol, aliases: [...a] }))
  }
  const holdings = merge(lots.map((l) => [symbolOfLot(l), l.ticker.trim().toUpperCase()]))
  const held = new Set(holdings.flatMap((h) => h.aliases))
  const watching = merge(
    watch.filter((w) => w.listed !== false && w.ticker).map((w) => w.ticker!.trim().toUpperCase()).filter((t) => !held.has(t)).map((t) => [t, t]),
  )
  return { holdings, watching }
}

const KEEP_DAYS = 8
const PER_DAY = 6
const same = (title: string) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** Add this run's stories about his names, drop old ones. A story already kept is not added again. */
export function collectNews(
  state: DigestState | null | undefined,
  stories: Story[],
  names: Name[],
  outletName: (id: string) => string,
  now: Date,
): Record<string, DigestNews[]> {
  const oldest = addDays(todayPerth(now), -KEEP_DAYS)
  const out: Record<string, DigestNews[]> = {}
  for (const n of names) {
    const kept = n.aliases.flatMap((a) => state?.news?.[a] ?? []).filter((x) => x.day >= oldest)
    const urls = new Set(kept.flatMap((x) => x.urls))
    const titles = new Set(kept.map((x) => same(x.title)))
    const about = stories.filter((s) => s.tickers.some((t) => n.aliases.includes(t.toUpperCase()))).sort((a, b) => b.score - a.score)
    for (const s of about) {
      const day = todayPerth(new Date(s.first))
      const title = cleanText(s.title, 160)
      const arts = [...s.articles].filter((a) => !a.opinion).sort((a, b) => b.time.localeCompare(a.time))
      const links = arts.map((a) => safeUrl(a.url)).filter((u): u is string => !!u).slice(0, 4)
      if (day < oldest || !title || !links.length || titles.has(same(title)) || links.some((u) => urls.has(u))) continue
      if (kept.filter((x) => x.day === day).length >= PER_DAY) continue
      const outlet = cleanText(outletName(arts.find((a) => safeUrl(a.url) === links[0])!.outlet), 40) || 'unknown outlet'
      kept.push({ day, title, outlet, urls: links })
      titles.add(same(title))
      for (const u of links) urls.add(u)
    }
    if (kept.length) out[n.symbol] = kept.sort((a, b) => a.day.localeCompare(b.day) || a.title.localeCompare(b.title))
  }
  return out
}

// ---------- the week's move ----------

/** The exchange days a Sunday's digest covers: Monday to Saturday before it. */
export const weekOf = (sunday: string) => ({ from: addDays(sunday, -6), to: addDays(sunday, -1) })
export const isSunday = (date: string) => weekday(date) === 0

export interface Close {
  time: string
  close: number
}
/** AUD per 1 unit of the currency on a day, or null when there is no rate close enough to it. */
export type FxFor = (currency: string, date: string) => number | null

export function fxFrom(series: Record<string, { date: string; rate: number }[] | null>): FxFor {
  return (currency, date) => {
    if (currency === 'AUD') return 1
    const last = series[currency]?.filter((r) => r.date <= date).at(-1)
    return last && last.date >= addDays(date, -5) ? last.rate : null
  }
}

/** A week's price change over 60% is treated as wrong data, as the prices job does for a day. */
const SUSPECT = 0.6

/** The last close this week and the last one before it (at most a week before). */
function ends(closes: Close[], sunday: string): { base: Close | null; end: Close } | { missing: string } {
  const { from, to } = weekOf(sunday)
  const end = closes.filter((c) => c.time >= from && c.time <= to).at(-1)
  if (!end) return { missing: 'no closing price this week' }
  const base = closes.filter((c) => c.time < from && c.time >= addDays(from, -7)).at(-1) ?? null
  if (base && Math.abs(end.close / base.close - 1) > SUSPECT) return { missing: 'price moved over 60%, which looks like a data error or a split' }
  return { base, end }
}

export type Move =
  | { ok: true; pct: number; endDay: string; /** A$ cents, holdings only */ aud: number | null; startAud: number | null; bought: boolean; from: number | null; to: number; currency: string }
  | { ok: false; missing: string }

/**
 * What the holding did this week in A$, price and currency together. Lots held before the week start from last week's
 * close; lots bought during it start from what he paid. Fees and dividends are left out.
 */
export function holdingMove(lots: Lot[], closes: Close[], currency: string | null, fx: FxFor, sunday: string): Move {
  const e = ends(closes, sunday)
  if ('missing' in e) return { ok: false, missing: e.missing }
  const held = lots.filter((l) => l.date <= e.end.time)
  if (!held.length) return { ok: false, missing: 'bought after the last close' }
  if (!currency || held.some((l) => l.currency !== currency)) return { ok: false, missing: 'the price and your purchase are in different currencies' }
  const fxEnd = fx(currency, e.end.time)
  if (!fxEnd) return { ok: false, missing: 'no exchange rate' }
  let start = 0
  let end = 0
  let bought = false
  for (const l of held) {
    const fresh = l.date >= weekOf(sunday).from
    if (!fresh && !e.base) return { ok: false, missing: 'no price from the week before' }
    const rate = fx(currency, fresh ? l.date : e.base!.time)
    if (!rate) return { ok: false, missing: 'no exchange rate' }
    bought ||= fresh
    start += l.units * (fresh ? l.price : e.base!.close) * rate
    end += l.units * e.end.close * fxEnd
  }
  if (!(start > 0)) return { ok: false, missing: 'no starting price' }
  const startAud = Math.round(start * 100)
  const aud = Math.round(end * 100) - startAud
  return { ok: true, pct: (aud / startAud) * 100, endDay: e.end.time, aud, startAud, bought, from: e.base?.close ?? null, to: e.end.close, currency }
}

/** A watched name (nothing owned): the price change in its own currency. */
export function watchMove(closes: Close[], currency: string | null, sunday: string): Move {
  const e = ends(closes, sunday)
  if ('missing' in e) return { ok: false, missing: e.missing }
  if (!e.base) return { ok: false, missing: 'no price from the week before' }
  return { ok: true, pct: (e.end.close / e.base.close - 1) * 100, endDay: e.end.time, aud: null, startAud: null, bought: false, from: e.base.close, to: e.end.close, currency: currency ?? '' }
}

// ---------- the news that fits ----------

/** Claude's read of an article (news/scores), or null when it has none. */
export type ReadOf = (url: string) => { sentiment?: number | null; market?: boolean | null } | undefined
const SMALL = 1
const CLEAR = 0.15

/** This week's stories whose tone points the same way as the move, strongest first. Not proof of the cause. */
export function fittingNews(news: DigestNews[], movePct: number, read: ReadOf, sunday: string): DigestNews[] {
  const { from, to } = weekOf(sunday)
  if (Math.abs(movePct) < SMALL) return []
  return news
    .filter((n) => n.day >= from && n.day <= to)
    .flatMap((n) => {
      const r = n.urls.map(read).find((x) => x && (x.sentiment != null || x.market === false))
      if (r?.market === false) return []
      const tone = r?.sentiment ?? wordScore(n.title).score
      return tone * Math.sign(movePct) >= CLEAR ? [{ n, size: Math.abs(tone) }] : []
    })
    .sort((a, b) => b.size - a.size || b.n.day.localeCompare(a.n.day))
    .slice(0, 2)
    .map((x) => x.n)
}

// ---------- his reason ----------

export function reasonFor(decisions: Decision[], name: Name, owned: boolean): Decision | null {
  return (
    decisions
      .filter((d) => !d.removed && name.aliases.includes(d.ticker.toUpperCase()) && (!owned || d.action === 'buy' || d.action === 'keep'))
      .sort((a, b) => a.day.localeCompare(b.day) || a.created.localeCompare(b.created))
      .at(-1) ?? null
  )
}

export const VERDICTS = {
  stands: 'Something this week supports it',
  doubt: 'Something this week cuts against it',
  untested: 'Nothing this week tests it',
} as const

/** news/reasons.json, written on Sunday by his Claude's routine (jobs/summaries-prompt.md, part 3). */
export interface ReasonsFile {
  week: string
  written: string
  /** decision id -> what this week says about that reason */
  items: Record<string, { verdict: keyof typeof VERDICTS; why: string; url?: string | null }>
}

const ADVICE = /\b(you should|we recommend|price target|(should|time to|worth) (buy|sell|hold|add|trim)(ing)?)\b/i

/** The check of one reason, only if it was made this week, after the note was last changed. */
export function verdictFor(file: ReasonsFile | null | undefined, d: Decision, sunday: string): { label: string; why: string; url: string | null } | null {
  const v = file?.week === sunday ? file.items[d.id] : undefined
  if (!v || Date.parse(d.updated) > Date.parse(file!.written)) return null
  const why = cleanText(v.why, 220)
  const url = safeUrl(v.url)
  // a doubt must show where it comes from; advice words are never passed on
  if (!why || ADVICE.test(why) || (v.verdict === 'doubt' && !url)) return null
  return { label: VERDICTS[v.verdict], why, url }
}

// ---------- the message ----------

export interface Row {
  name: Name
  move: Move
  news: DigestNews[]
  decision: Decision | null
  verdict: ReturnType<typeof verdictFor>
}

const arrowOf = (x: number) => (x > 0 ? '▲' : x < 0 ? '▼' : '■')

/** How much of the news a block shows: two linked headlines, one, or one headline without its link. */
type Detail = 0 | 1 | 2

function block(r: Row, owned: boolean, detail: Detail): string {
  const m = r.move
  const t = displayTicker(r.name.symbol)
  const lines: string[] = []
  if (!m.ok) lines.push(`**${t}** · [NO DATA: ${m.missing}]`)
  else {
    const size = owned ? `${money(m.aud!, 'AUD', true)} (${pct(m.pct)})` : `${pct(m.pct)} · ${ccySymbol(m.currency)}${price(m.from!)} → ${price(m.to)}`
    lines.push(`**${t} ${arrowOf(m.pct)} ${size}**${m.bought ? ' · bought this week, counted from what you paid' : ''} · to ${dayLabel(m.endDay)}`)
    if (Math.abs(m.pct) < SMALL) lines.push('Barely moved (under 1%).')
    else if (!r.news.length) lines.push('No clear reason found.')
    else for (const n of r.news.slice(0, detail ? 1 : 2)) lines.push(`News pointing the same way: ${detail === 2 ? n.title : `[${n.title}](${n.urls[0]})`} · ${n.outlet}, ${dayLabel(n.day)}`)
  }
  const d = r.decision
  if (!d) lines.push('No reason written down (stock page → My decisions).')
  else {
    lines.push(`Your note (${ACTIONS[d.action]}, ${dayLabel(d.day)} ${d.day.slice(0, 4)}): “${cleanText(d.reason, 220)}”`)
    const v = r.verdict
    lines.push(v ? `${v.label}: ${v.why}${v.url ? ` [source](${v.url})` : ''}` : 'Not checked against this week: judge it yourself.')
  }
  return lines.join('\n')
}

/** Room per embed and for all of them together, inside Discord's 4096 and 6000 characters. */
const EMBED_ROOM = 3900
const ALL_ROOM = 5500

export function digestMessage(rows: Row[], o: { owned: boolean; sunday: string }): WebhookMessage {
  const { from } = weekOf(o.sunday)
  const size = (r: Row) => (r.move.ok ? Math.abs(o.owned ? r.move.aud! : r.move.pct) : -1)
  const sorted = [...rows].sort((a, b) => size(b) - size(a) || a.name.symbol.localeCompare(b.name.symbol))
  // Too long (some news links are hundreds of characters): show less news, smallest moves first, before leaving a
  // name out. A block is never cut, so his note, the check and every link stay whole.
  const blocks = sorted.map((r) => block(r, o.owned, 0))
  let used = blocks.reduce((n, b) => n + b.length + 2, 0)
  for (const detail of [1, 2] as const) {
    for (let i = blocks.length - 1; i >= 0 && used > ALL_ROOM; i--) {
      const less = block(sorted[i], o.owned, detail)
      used += less.length - blocks[i].length
      blocks[i] = less
    }
  }
  const parts: string[] = []
  let shown = 0
  let total = 0
  for (const text of blocks) {
    total += text.length + 2
    if (total > ALL_ROOM) break
    if (parts.length && parts.at(-1)!.length + 2 + text.length <= EMBED_ROOM) parts[parts.length - 1] += `\n\n${text}`
    else parts.push(text)
    shown++
  }
  const rest = sorted.length - shown
  if (rest) parts[parts.length - 1] += `\n\n…and ${rest} more with smaller moves (see the Portfolio page).`

  let head = 'You hold nothing yet, so this is your watchlist'
  if (o.owned) {
    const good = rows.flatMap((r) => (r.move.ok ? [r.move] : []))
    const aud = good.reduce((n, m) => n + m.aud!, 0)
    const start = good.reduce((n, m) => n + m.startAud!, 0)
    const left = rows.filter((r) => !r.move.ok).map((r) => displayTicker(r.name.symbol))
    head = good.length
      ? `Your holdings: ${money(aud, 'AUD', true)} (${pct((aud / start) * 100)})${left.length ? `, not counting ${left.join(', ')}` : ''}`
      : 'Your holdings: [NO DATA: no week figure for any of them, see below]'
  }
  const footer = `${o.owned ? 'A$ change from price and exchange rate' : 'Price change'}, dividends not counted. News may not be the cause. Prices: Yahoo Finance${o.owned ? '; rates: Frankfurter (ECB)' : ''}. ${FOOTER}`
  return {
    content: `**Sunday digest · week of ${dayLabel(from)} to ${dayLabel(o.sunday)}**\n${head}`,
    embeds: parts.map((description, i) => ({ description, ...(i === parts.length - 1 ? { footer: { text: footer } } : {}) })),
  }
}
