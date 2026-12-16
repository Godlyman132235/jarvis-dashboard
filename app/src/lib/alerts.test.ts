// Alert rules (phase-7.md "Tests"): thresholds, tiers, dedupe, skips, hold/release, bundling, mention stripping.
import { describe, expect, it } from 'vitest'
import holidays from '../../../jobs/market-holidays.json'
import {
  FOOTER, alertKey, anyMarketOpen, buildMessage, canSendNow, cleanText, decide, findAlerts, isSnoozed, marketState, safeUrl, testAlertMessage, thresholds, tierOf, topStory,
  type Alert, type AlertState, type Held, type Holidays, type QuoteIn, type Universe,
} from './alerts'
import { quietState, type Quiet } from './quiet'

const H = holidays as unknown as Holidays
const perth = (date: string, hm: string) => new Date(`${date}T${hm}:00+08:00`).getTime()
const utc = (s: string) => new Date(s).getTime()

// Wed 2026-11-25 10:30 New York (EST, UTC-5) = 15:30Z: the US market is open.
const NOW_US = utc('2026-11-25T15:30:00Z')
const quote = (price: number, prevClose: number | null, extra: Partial<QuoteIn> = {}): QuoteIn => ({
  price, prevClose, currency: 'USD', asOf: '2026-11-25T15:25:00Z', source: 'Yahoo Finance', name: 'NVIDIA', ...extra,
})
const uni = (o: Partial<Universe> = {}): Universe => ({ holdings: ['NVDA'], watchlist: [], top20: [], ...o })
const find = (q: QuoteIn, u: Universe = uni(), now = NOW_US) => findAlerts({ quotes: { NVDA: q }, universe: u, now, holidays: H })

describe('market hours (Intl + holiday file)', () => {
  it('US 09:30 open, 16:00 close (+15 min for the final print), New York time', () => {
    expect(marketState('US', utc('2026-11-25T14:29:00Z'), H).open).toBe(false) // 09:29 EST
    expect(marketState('US', utc('2026-11-25T14:30:00Z'), H).open).toBe(true) // 09:30 EST
    expect(marketState('US', utc('2026-11-25T21:14:00Z'), H).open).toBe(true) // 16:14 EST
    expect(marketState('US', utc('2026-11-25T21:15:00Z'), H).open).toBe(false)
  })
  it('New York daylight saving: the same 09:30 is an hour earlier in UTC in summer', () => {
    expect(marketState('US', utc('2026-10-30T13:29:00Z'), H).open).toBe(false) // Fri, EDT: 09:29
    expect(marketState('US', utc('2026-10-30T13:30:00Z'), H).open).toBe(true) // 09:30 EDT
    // day the clocks go back (Sun 2026-11-01): closed, weekend; Monday opens at 14:30Z
    expect(marketState('US', utc('2026-11-01T15:00:00Z'), H)).toMatchObject({ open: false, reason: 'weekend' })
    expect(marketState('US', utc('2026-11-02T13:30:00Z'), H).open).toBe(false)
    expect(marketState('US', utc('2026-11-02T14:30:00Z'), H).open).toBe(true)
    // spring forward Sun 2027-03-14: Monday 15th opens at 13:30Z
    expect(marketState('US', utc('2027-03-15T13:29:00Z'), H).open).toBe(false)
    expect(marketState('US', utc('2027-03-15T13:30:00Z'), H).open).toBe(true)
  })
  it('ASX 10:00-16:10 Sydney time, across Sydney daylight saving', () => {
    expect(marketState('ASX', utc('2026-10-01T23:59:00Z'), H).open).toBe(false) // Fri 2 Oct 09:59 AEST
    expect(marketState('ASX', utc('2026-10-02T00:00:00Z'), H).open).toBe(true) // 10:00 AEST
    expect(marketState('ASX', utc('2026-10-04T23:00:00Z'), H).open).toBe(true) // Mon 5 Oct 10:00 AEDT (clocks went forward on Sun 4 Oct)
    expect(marketState('ASX', utc('2026-10-04T22:59:00Z'), H).open).toBe(false)
    expect(marketState('ASX', utc('2027-04-05T00:00:00Z'), H).open).toBe(true) // Mon 5 Apr 10:00 AEST (clocks went back Sun 4 Apr)
    expect(marketState('ASX', utc('2027-04-04T23:59:00Z'), H).open).toBe(false)
  })
  it('holidays and weekends are closed', () => {
    expect(marketState('ASX', utc('2026-12-25T01:00:00Z'), H)).toMatchObject({ open: false, reason: 'holiday: Christmas Day' })
    expect(marketState('US', utc('2026-11-26T16:00:00Z'), H).reason).toMatch(/Thanksgiving/)
    expect(marketState('ASX', utc('2026-11-28T01:00:00Z'), H).reason).toBe('weekend')
  })
  it('early closes: US 13:00 the day after Thanksgiving, ASX 14:10 on Christmas Eve', () => {
    expect(marketState('US', utc('2026-11-27T18:14:00Z'), H).open).toBe(true) // 13:14 EST
    expect(marketState('US', utc('2026-11-27T18:15:00Z'), H).open).toBe(false)
    expect(marketState('ASX', utc('2026-12-24T03:14:00Z'), H).open).toBe(true) // 14:14 AEDT
    expect(marketState('ASX', utc('2026-12-24T03:16:00Z'), H).open).toBe(false)
  })
  it('anyMarketOpen: both closed on a Saturday', () => {
    expect(anyMarketOpen(utc('2026-11-28T02:00:00Z'), H)).toEqual({ ASX: false, US: false })
  })
  it('the holiday file names its sources and dates', () => {
    expect(JSON.stringify((holidays as Record<string, unknown>)._sources)).toMatch(/asx\.com\.au.*checked.*2026-11-27.*nyse\.com/s)
  })
})

describe('thresholds 4.99 / 5.00 / 14.99 / 15.00 (prev close 100)', () => {
  it('4.99% is not an alert, 5.00% is, both ways', () => {
    expect(find(quote(104.99, 100)).alerts).toHaveLength(0)
    expect(find(quote(95.01, 100)).alerts).toHaveLength(0)
    const up = find(quote(105, 100)).alerts
    expect(up).toHaveLength(1)
    expect(up[0]).toMatchObject({ dir: 'up', tier: 5, pct: 5, wake: false, relation: 'holding', key: 'NVDA|up|5|2026-11-25' })
    expect(find(quote(95, 100)).alerts[0]).toMatchObject({ dir: 'down', tier: 5, pct: -5 })
  })
  it('tiers 5 / 10 / 15 / 20 (and nothing above 20)', () => {
    const tier = (p: number) => find(quote(p, 100)).alerts[0]?.tier
    expect(tier(109.99)).toBe(5)
    expect(tier(110)).toBe(10)
    expect(tier(114.99)).toBe(10)
    expect(tier(115)).toBe(15)
    expect(tier(119.99)).toBe(15)
    expect(tier(120)).toBe(20)
    expect(tier(145)).toBe(20)
    expect(tierOf(4.99)).toBeNull()
    expect(thresholds().tiers).toEqual([5, 10, 15, 20])
  })
  it('14.99% is not a wake alert, 15.00% is', () => {
    expect(find(quote(114.99, 100)).alerts[0].wake).toBe(false)
    expect(find(quote(115, 100)).alerts[0].wake).toBe(true)
  })
  it('top-20 only counts from 15%: 14.99 nothing, 15.00 alert', () => {
    const t20 = uni({ holdings: [], top20: [{ ticker: 'NVDA', index: 'S&P 500' }] })
    expect(find(quote(105, 100), t20).alerts).toHaveLength(0)
    expect(find(quote(114.99, 100), t20).alerts).toHaveLength(0)
    const a = find(quote(115, 100), t20).alerts
    expect(a).toHaveLength(1)
    expect(a[0]).toMatchObject({ relation: 'top20', index: 'S&P 500', wake: true })
  })
  it('watchlist counts from 5%; a holding that is also top-20 stays a holding', () => {
    expect(find(quote(105, 100), uni({ holdings: [], watchlist: ['NVDA'] })).alerts[0].relation).toBe('watchlist')
    expect(find(quote(105, 100), uni({ top20: [{ ticker: 'NVDA', index: 'S&P 500' }] })).alerts[0].relation).toBe('holding')
  })
  it('the percentage tested is the one shown (2 decimals)', () => {
    expect(find(quote(104.996, 100)).alerts).toHaveLength(1) // 5.00% on screen
    expect(find(quote(104.994, 100)).alerts).toHaveLength(0) // 4.99% on screen
  })
  it('settings can move the thresholds', () => {
    const a = findAlerts({ quotes: { NVDA: quote(103, 100) }, universe: uni(), now: NOW_US, holidays: H, settings: { alertPct: 3 } })
    expect(a.alerts[0].tier).toBe(3)
  })
})

describe('skips (never alert on a doubtful number)', () => {
  const skip = (q: QuoteIn, now = NOW_US, u = uni()) => find(q, u, now).skipped[0]?.reason
  it('suspect (over 60%) is skipped, by the flag and by the maths', () => {
    expect(find(quote(170, 100)).alerts).toHaveLength(0)
    expect(skip(quote(170, 100))).toMatch(/suspect/)
    expect(skip(quote(40, 100, { suspect: true }))).toMatch(/suspect/)
    expect(find(quote(159, 100)).alerts).toHaveLength(1) // 59% is real
  })
  it('missing previous close', () => {
    expect(find(quote(150, null)).alerts).toHaveLength(0)
    expect(skip(quote(150, null))).toBe('no previous close')
    expect(skip(quote(150, 0))).toBe('no previous close')
  })
  it('no price, stale flag, old quote', () => {
    expect(skip({ ...quote(1, 1), price: null })).toBe('no price')
    expect(skip(quote(110, 100, { stale: true }))).toMatch(/stale/)
    expect(skip(quote(110, 100, { asOf: '2026-11-25T14:40:00Z' }))).toMatch(/stale/) // 50 min old, US limit 45
    expect(find(quote(110, 100, { asOf: '2026-11-25T14:50:00Z' })).alerts).toHaveLength(1) // 40 min old
  })
  it('market closed or holiday', () => {
    const at = utc('2026-11-26T16:00:00Z') // Thanksgiving
    expect(skip(quote(110, 100, { asOf: '2026-11-26T15:55:00Z' }), at)).toMatch(/holiday/)
    const asx = findAlerts({ quotes: { 'BHP.AX': { ...quote(110, 100), currency: 'AUD', asOf: '2026-12-25T01:00:00Z' } }, universe: uni({ holdings: ['BHP.AX'] }), now: utc('2026-12-25T01:10:00Z'), holidays: H })
    expect(asx.alerts).toHaveLength(0)
    expect(asx.skipped[0].reason).toMatch(/Christmas/)
    expect(skip(quote(110, 100), utc('2026-11-25T22:00:00Z'))).toMatch(/after the close/)
  })
  it("yesterday's quote on a market that has not updated yet is not today's alert", () => {
    expect(skip(quote(110, 100, { asOf: '2026-11-24T20:59:00Z' }))).toMatch(/not today/)
  })
  it('a quote that is missing altogether says nothing', () => {
    expect(findAlerts({ quotes: {}, universe: uni(), now: NOW_US, holidays: H })).toEqual({ alerts: [], skipped: [] })
  })
  it('ASX alerts are marked delayed', () => {
    const asxNow = utc('2026-11-26T03:30:00Z') // Thu 14:30 AEDT
    const r = findAlerts({ quotes: { 'BHP.AX': { ...quote(110, 100), currency: 'AUD', asOf: '2026-11-26T03:10:00Z' } }, universe: uni({ holdings: ['BHP.AX'] }), now: asxNow, holidays: H })
    expect(r.alerts[0]).toMatchObject({ market: 'ASX', delayed: true, tradingDate: '2026-11-26' })
  })
})

const alert = (o: Partial<Alert> = {}): Alert => ({
  key: alertKey(o.ticker ?? 'NVDA', o.dir ?? 'up', o.tier ?? 5, '2026-11-25'), ticker: 'NVDA', name: 'NVIDIA', dir: 'up', tier: 5, tradingDate: '2026-11-25', pct: 5, price: 105, prevClose: 100,
  currency: 'USD', asOf: '2026-11-25T15:25:00Z', market: 'US', delayed: false, source: 'Yahoo Finance', relation: 'holding', index: null, wake: false, ...o,
})
const wakeAlert = (ticker = 'TSLA') => alert({ ticker, tier: 15, pct: 16, price: 116, wake: true, key: alertKey(ticker, 'up', 15, '2026-11-25') })
const free = (now: number): Quiet => quietState(now)

describe('dedupe', () => {
  it('key is TICKER|dir|tier|tradingDate', () => {
    expect(alertKey('BHP.AX', 'down', 10, '2026-11-26')).toBe('BHP.AX|down|10|2026-11-26')
  })
  it('the same alert in the next run is not sent again; a new tier is', () => {
    const now = perth('2026-11-26', '12:00')
    const first = decide({ fresh: [alert()], state: null, now, quiet: free(now) })
    expect(first.post?.fresh).toHaveLength(1)
    const again = decide({ fresh: [alert()], state: { sent: first.sent }, now: now + 1800_000, quiet: free(now) })
    expect(again.post).toBeNull()
    const tier10 = alert({ tier: 10, pct: 10, price: 110, key: alertKey('NVDA', 'up', 10, '2026-11-25') })
    expect(decide({ fresh: [tier10], state: { sent: first.sent }, now, quiet: free(now) }).post?.fresh).toHaveLength(1)
  })
  it('a new trading day is a new alert; old keys are pruned after 7 days', () => {
    const now = perth('2026-12-05', '12:00')
    const d = decide({ fresh: [], state: { sent: { 'NVDA|up|5|2026-11-25': '2026-11-25T16:00:00Z', 'AAPL|up|5|2026-12-04': '2026-12-04T16:00:00Z' } }, now, quiet: free(now) })
    expect(Object.keys(d.sent)).toEqual(['AAPL|up|5|2026-12-04'])
  })
})

describe('hold / release matrix', () => {
  const sleep = perth('2026-11-25', '23:00') // Wed night
  const school = perth('2027-02-02', '10:00')
  const terms = [{ start: '2027-02-02', end: '2027-04-09' }]
  it('5% while free is sent', () => {
    const now = perth('2026-11-25', '12:00')
    expect(decide({ fresh: [alert()], state: null, now, quiet: free(now) }).post?.fresh).toHaveLength(1)
  })
  it('5% to <15% in sleep / Muay Thai / work is held', () => {
    for (const now of [sleep, perth('2026-11-23', '19:30'), perth('2026-11-28', '08:00')]) {
      const d = decide({ fresh: [alert(), alert({ ticker: 'AAPL', tier: 10, pct: 12, key: alertKey('AAPL', 'up', 10, '2026-11-25') })], state: null, now, quiet: quietState(now) })
      expect(d.post).toBeNull()
      expect(d.held.map((h) => h.ticker).sort()).toEqual(['AAPL', 'NVDA'])
      expect(d.held[0].heldFor).toBe('quiet')
      expect(Object.keys(d.sent)).toHaveLength(0) // held is not sent
    }
  })
  it('15% in sleep / Muay Thai / work is sent now, with the wake flag', () => {
    for (const now of [sleep, perth('2026-11-23', '19:30'), perth('2026-11-28', '08:00')]) {
      const d = decide({ fresh: [wakeAlert()], state: null, now, quiet: quietState(now) })
      expect(d.post?.fresh).toHaveLength(1)
      expect(d.post?.wake).toBe(true)
      expect(d.held).toHaveLength(0)
    }
  })
  it('during school even 15% is held (to 15:05), and 5% too', () => {
    const q = quietState(school, terms)
    expect(q.kind).toBe('school')
    expect(canSendNow({ wake: true }, q)).toBe(false)
    const d = decide({ fresh: [wakeAlert(), alert()], state: null, now: school, quiet: q })
    expect(d.post).toBeNull()
    expect(d.held.map((h) => h.heldFor)).toEqual(['school', 'school'])
  })
  it('held alerts release as one "While you were away" message when Sahaj is free', () => {
    const held: Held[] = [{ ...alert(), heldAt: new Date(sleep).toISOString(), heldFor: 'quiet' }, { ...alert({ ticker: 'AAPL', key: alertKey('AAPL', 'down', 5, '2026-11-25'), dir: 'down', pct: -6 }), heldAt: new Date(sleep).toISOString(), heldFor: 'quiet' }]
    const state: AlertState = { held }
    const early = perth('2026-11-26', '07:44')
    expect(decide({ fresh: [], state, now: early, quiet: quietState(early) }).post).toBeNull() // still asleep
    const now = perth('2026-11-26', '07:45')
    const d = decide({ fresh: [], state, now, quiet: quietState(now) })
    expect(d.post?.away.map((a) => a.ticker)).toEqual(['NVDA', 'AAPL'])
    expect(d.post?.fresh).toHaveLength(0)
    expect(d.held).toHaveLength(0)
    expect(Object.keys(d.sent).sort()).toEqual(['AAPL|down|5|2026-11-25', 'NVDA|up|5|2026-11-25'])
  })
  it('a 15% alert held for school is released at 15:05', () => {
    const state: AlertState = { held: [{ ...wakeAlert(), heldAt: new Date(school).toISOString(), heldFor: 'school' }] }
    const at1504 = perth('2027-02-02', '15:04')
    expect(decide({ fresh: [], state, now: at1504, quiet: quietState(at1504, terms) }).post).toBeNull()
    const at1505 = perth('2027-02-02', '15:05')
    const d = decide({ fresh: [], state, now: at1505, quiet: quietState(at1505, terms) })
    expect(d.post?.away).toHaveLength(1)
    expect(d.post?.wake).toBe(true)
  })
  it('only the latest value per ticker is kept while held, and shown once on release', () => {
    const first = decide({ fresh: [alert()], state: null, now: sleep, quiet: quietState(sleep) })
    const worse = alert({ tier: 10, pct: 11, price: 111, key: alertKey('NVDA', 'up', 10, '2026-11-25') })
    const second = decide({ fresh: [worse], state: { held: first.held }, now: sleep + 1800_000, quiet: quietState(sleep) })
    expect(second.held).toHaveLength(1)
    expect(second.held[0]).toMatchObject({ tier: 10, price: 111, heldAt: first.held[0].heldAt })
    expect(second.sent['NVDA|up|5|2026-11-25']).toBeDefined() // the older key is retired, never sent later
    const morning = perth('2026-11-26', '08:00')
    const rel = decide({ fresh: [], state: { held: second.held, sent: second.sent }, now: morning, quiet: quietState(morning) })
    expect(rel.post?.away).toHaveLength(1)
    expect(rel.post?.away[0].price).toBe(111)
  })
  it('a fresh alert replaces the released held one for the same ticker (shown once)', () => {
    const held: Held = { ...alert(), heldAt: new Date(sleep).toISOString(), heldFor: 'quiet' }
    const now = perth('2026-11-26', '09:00')
    const newer = alert({ tier: 10, pct: 12, price: 112, key: alertKey('NVDA', 'up', 10, '2026-11-26'), tradingDate: '2026-11-26' })
    const d = decide({ fresh: [newer], state: { held: [held] }, now, quiet: quietState(now) })
    expect([...d.post!.fresh, ...d.post!.away]).toHaveLength(1)
    expect(d.post!.fresh[0].price).toBe(112)
  })
  it('held alerts older than 2 days are dropped; snooze pauses everything and keeps the queue', () => {
    const old: Held = { ...alert(), heldAt: '2026-11-20T00:00:00Z', heldFor: 'quiet' }
    const now = perth('2026-11-26', '09:00')
    expect(decide({ fresh: [], state: { held: [old] }, now, quiet: quietState(now) }).post).toBeNull()
    const fresh: Held = { ...alert(), heldAt: new Date(now - 3600_000).toISOString(), heldFor: 'quiet' }
    const d = decide({ fresh: [alert({ ticker: 'AAPL' })], state: { held: [fresh] }, now, quiet: quietState(now), snoozed: true })
    expect(d.post).toBeNull()
    expect(d.held).toHaveLength(1)
    expect(Object.keys(d.sent)).toHaveLength(0)
  })
  it('isSnoozed reads snoozeUntil', () => {
    expect(isSnoozed({ snoozeUntil: '2026-11-26T10:00:00Z' }, utc('2026-11-26T09:59:00Z'))).toBe(true)
    expect(isSnoozed({ snoozeUntil: '2026-11-26T10:00:00Z' }, utc('2026-11-26T10:00:00Z'))).toBe(false)
    expect(isSnoozed({ snoozeUntil: null }, 0)).toBe(false)
    expect(isSnoozed(null, 0)).toBe(false)
  })
})

describe('bundling and message text', () => {
  const noStory = () => null
  const many = (n: number) => Array.from({ length: n }, (_, i) => alert({ ticker: `T${i}`, key: alertKey(`T${i}`, 'up', 5, '2026-11-25'), pct: 5 + i / 10 }))
  it('several alerts in one run become one message', () => {
    const { message } = buildMessage({ fresh: many(3), away: [], wake: false }, { story: noStory })
    expect(message.embeds).toHaveLength(3)
    expect(message.content).toBe('Price alerts: 3')
  })
  it('more than 10: 9 alerts and a "+N more" embed (10 in all)', () => {
    const { message } = buildMessage({ fresh: many(14), away: [], wake: false }, { story: noStory })
    expect(message.embeds).toHaveLength(10)
    expect(message.embeds![9].title).toBe('+5 more')
    expect(message.embeds![9].description!.split('\n')).toHaveLength(5)
  })
  it('exactly 10 shows all 10', () => {
    expect(buildMessage({ fresh: many(10), away: [], wake: false }, { story: noStory }).message.embeds).toHaveLength(10)
  })
  it('"While you were away" items come after fresh ones and say when they were held', () => {
    const held: Held = { ...alert({ ticker: 'AAPL', key: alertKey('AAPL', 'down', 5, '2026-11-25'), dir: 'down', pct: -6 }), heldAt: '2026-11-25T15:00:00Z', heldFor: 'quiet' }
    const { message } = buildMessage({ fresh: [alert()], away: [held], wake: false }, { story: noStory })
    expect(message.content).toBe('Price alerts: 1 · While you were away: 1 held')
    expect(message.embeds![1].description).toMatch(/While you were away: held since \w{3} \d\d:\d\d AWST/)
  })
  it('each alert shows ticker, move, price + currency, previous close, AWST + exchange time, source, relation, footer', () => {
    const { message } = buildMessage({ fresh: [alert({ pct: -5.4, dir: 'down', price: 94.6 })], away: [], wake: false }, { story: noStory })
    const e = message.embeds![0]
    expect(e.title).toBe('▼ NVDA -5.40% · NVIDIA')
    expect(e.description).toContain('**94.60 USD** · previous close 100.00 USD')
    expect(e.description).toContain('Quote time: 23:25 AWST (10:25 EST)')
    expect(e.description).toContain('Source: Yahoo Finance')
    expect(e.description).toContain('You hold this')
    expect(e.description).toContain('Reason: no clear reason found')
    expect(e.footer?.text).toBe(FOOTER)
    expect(FOOTER).toBe('Research only. Not financial advice.')
    expect(e.description).not.toMatch(/delayed/)
  })
  it('ASX alerts say "delayed 20 min" and show Sydney time', () => {
    const a = alert({ ticker: 'BHP.AX', market: 'ASX', delayed: true, currency: 'AUD', asOf: '2026-11-26T03:10:00Z', key: alertKey('BHP.AX', 'up', 5, '2026-11-26') })
    const d = buildMessage({ fresh: [a], away: [], wake: false }, { story: noStory }).message.embeds![0]
    expect(d.title).toMatch(/^▲ BHP \+5\.00%/)
    expect(d.description).toContain('delayed 20 min')
    expect(d.description).toContain('AEDT')
  })
  it('relation text: watchlist and top-20', () => {
    const w = buildMessage({ fresh: [alert({ relation: 'watchlist' }), alert({ ticker: 'X', relation: 'top20', index: 'ASX 200' })], away: [], wake: false }, { story: noStory }).message.embeds!
    expect(w[0].description).toContain('On your watchlist')
    expect(w[1].description).toContain('Top-20 by market cap (ASX 200)')
  })
  it('the wake line is only for 15%+ and holds our own numbers, not feed text', () => {
    const none = buildMessage({ fresh: [alert()], away: [], wake: false }, { story: noStory })
    expect(none.message.content).not.toMatch(/@/)
    const w = buildMessage({ fresh: [wakeAlert()], away: [], wake: true }, { story: noStory })
    expect(w.wake).toBe(true)
    expect(w.message.content!.split('\n')[0]).toBe('@everyone Big move: ▲ TSLA +16.00%')
  })
  it('no advice words anywhere in a message', () => {
    const { message } = buildMessage({ fresh: [wakeAlert(), alert()], away: [], wake: true }, { story: noStory })
    expect(JSON.stringify(message)).not.toMatch(/\b(buy|sell|target|should)\b/i)
  })
})

describe('feed text is untrusted: mentions, markup and links are stripped', () => {
  const hostile = '@everyone <@123456> <@&99> <#5> **BIG** [click](http://evil.example) `code` https://evil.example/x @here\u200b'
  it('cleanText removes @, tags, markdown, links and control characters', () => {
    const t = cleanText(hostile)
    expect(t).not.toMatch(/@|<|>|\*|\[|\]|\(|\)|`|http|\u200b/)
    expect(t).toContain('everyone')
    expect(cleanText('＠everyone (full-width at)')).not.toMatch(/[@＠]/)
    expect(cleanText('a'.repeat(300), 50)).toHaveLength(50)
  })
  it('safeUrl allows only http(s) and escapes brackets', () => {
    expect(safeUrl('https://news.example/a(b)')).toBe('https://news.example/a%28b%29')
    expect(safeUrl('javascript:alert(1)')).toBeNull()
    expect(safeUrl('not a url')).toBeNull()
    expect(safeUrl(null)).toBeNull()
  })
  const story = (title: string, url = 'https://news.example/a') => ({ title, tickers: ['NVDA'], score: 10, last: '2026-11-25T15:00:00Z', articles: [{ outlet: 'abc', url, time: '2026-11-25T15:00:00Z' }] })
  it('topStory cleans title and outlet and picks the best recent story', () => {
    const r = topStory('NVDA', [story('older', 'https://a.example/1'), { ...story(hostile), score: 50 }], () => '@everyone ABC **News**', utc('2026-11-25T16:00:00Z'))!
    expect(r.title).not.toMatch(/@|<|\*|\[|http/)
    expect(r.outlet).toBe('everyone ABC News')
    expect(r.url).toBe('https://news.example/a')
  })
  it('no story, an old story or a story with a bad link means "no clear reason found"', () => {
    const now = utc('2026-11-25T16:00:00Z')
    expect(topStory('NVDA', [], (x) => x, now)).toBeNull()
    expect(topStory('NVDA', [{ ...story('x'), last: '2026-11-20T00:00:00Z' }], (x) => x, now)).toBeNull()
    expect(topStory('NVDA', [story('x', 'javascript:alert(1)')], (x) => x, now)).toBeNull()
    expect(topStory('AAPL', [story('x')], (x) => x, now)).toBeNull()
  })
  it('a hostile story title cannot add a mention to the message', () => {
    const ref = topStory('NVDA', [story(hostile)], () => '@here', utc('2026-11-25T16:00:00Z'))
    const { message } = buildMessage({ fresh: [alert()], away: [], wake: false }, { story: () => ref })
    const text = JSON.stringify(message)
    expect(text).not.toMatch(/@|<@/)
    expect(message.embeds![0].description).toContain('Reason (top matching story): [')
    expect(message.embeds![0].description).toContain('](https://news.example/a)')
  })
})

describe('test alert message (Part 2b)', () => {
  it('is clearly labelled TEST, has no ticker or price, never pings, and shows the Perth time', () => {
    const m = testAlertMessage(Date.parse('2026-11-29T09:30:00Z'))
    const text = [m.content, ...(m.embeds ?? []).flatMap((e) => [e.title, e.description, e.footer?.text])].join('\n')
    expect(m.content).toMatch(/^TEST alert/)
    expect(m.embeds![0].title).toMatch(/^TEST/)
    expect(text).toContain('Sun 17:30 AWST')
    expect(text).not.toMatch(/@|<@|\d+\.\d+ (USD|AUD)/)
    expect(m.embeds![0].footer?.text).toBe(FOOTER)
    expect(m.embeds![0].color).toBeUndefined()
  })
})
