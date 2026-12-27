// J18: the Sunday digest's rules, on a made-up week (Mon 28 Dec 2026 to Fri 1 Jan 2027; Sunday 3 Jan).
import { describe, expect, it } from 'vitest'
import { collectNews, digestMessage, digestNames, fittingNews, fxFrom, holdingMove, reasonFor, verdictFor, watchMove, type Close, type Row } from './digest'
import type { Lot } from './market'
import type { Decision } from '../finance/decisions'
import type { Story } from '../news/core'

const SUN = '2027-01-03'
const lot = (o: Partial<Lot>): Lot => ({ id: 'l', ticker: 'NVDA', exchange: 'US', date: '2026-06-01', units: 10, price: 90, fees: 5, currency: 'USD', source: 'manual', ...o })
const closes: Close[] = [
  { time: '2026-12-23', close: 99 },
  { time: '2026-12-24', close: 100 },
  { time: '2026-12-28', close: 104 },
  { time: '2026-12-31', close: 110 },
]
const fx = fxFrom({ USD: [{ date: '2026-12-24', rate: 1.5 }, { date: '2026-12-31', rate: 1.6 }] })

describe('the week in A$', () => {
  it('is last week’s close to this week’s, each at that day’s exchange rate', () => {
    // 10 × 100 × 1.5 = A$1,500 → 10 × 110 × 1.6 = A$1,760
    expect(holdingMove([lot({})], closes, 'USD', fx, SUN)).toMatchObject({ ok: true, aud: 26000, startAud: 150000, endDay: '2026-12-31', bought: false })
  })
  it('counts a lot bought this week from what he paid, and leaves out one bought after the last close', () => {
    const m = holdingMove([lot({}), lot({ id: 'm', date: '2026-12-28', units: 1, price: 105 }), lot({ id: 'n', date: '2027-01-02' })], closes, 'USD', fx, SUN)
    // plus 1 × (110 × 1.6 − 105 × 1.5) = A$18.50
    expect(m).toMatchObject({ ok: true, aud: 26000 + 1850, bought: true })
  })
  it('says why there is no figure, never a guess', () => {
    expect(holdingMove([lot({})], closes.slice(0, 2), 'USD', fx, SUN)).toEqual({ ok: false, missing: 'no closing price this week' })
    expect(holdingMove([lot({})], closes.slice(2), 'USD', fx, SUN)).toEqual({ ok: false, missing: 'no price from the week before' })
    expect(holdingMove([lot({})], closes, 'USD', fxFrom({ USD: null }), SUN)).toEqual({ ok: false, missing: 'no exchange rate' })
    expect(holdingMove([lot({})], closes, 'USD', fxFrom({ USD: [{ date: '2026-12-01', rate: 1.5 }] }), SUN)).toEqual({ ok: false, missing: 'no exchange rate' })
    expect(holdingMove([lot({})], [closes[1], { time: '2026-12-31', close: 30 }], 'USD', fx, SUN)).toMatchObject({ ok: false })
  })
  it('gives a watched name a price change only', () => {
    expect(watchMove(closes, 'USD', SUN)).toMatchObject({ ok: true, pct: expect.closeTo(10), aud: null })
  })
})

const story = (o: { title: string; day?: string; url?: string; tickers?: string[] }): Story => ({
  id: o.title, title: o.title, section: 'finance', regions: ['US'], topic: 'economy', badges: [], tickers: o.tickers ?? ['NVDA'], first: `${o.day ?? '2026-12-29'}T02:00:00Z`, last: `${o.day ?? '2026-12-29'}T03:00:00Z`, score: 1,
  articles: [{ outlet: 'abc', url: o.url ?? `https://example.com/${encodeURIComponent(o.title)}`, time: '2026-12-29T02:00:00Z', headline: o.title }],
})
const names = digestNames([lot({})], []).holdings

describe('the week’s news', () => {
  it('is kept after it leaves stories.json, once, and dropped after 8 days', () => {
    const now = new Date('2026-12-29T04:00:00Z')
    const one = collectNews(null, [story({ title: 'Nvidia shares surge' }), story({ title: 'Other', tickers: ['AMD'] })], names, () => 'ABC News', now)
    expect(one.NVDA).toHaveLength(1)
    const two = collectNews({ news: one }, [story({ title: 'Nvidia Shares Surge!', url: 'https://example.com/new' })], names, () => 'ABC News', now)
    expect(two).toEqual(one)
    expect(collectNews({ news: one }, [], names, () => '', new Date('2027-01-08T04:00:00Z'))).toEqual({})
  })
  it('only offers stories pointing the same way as the move, Claude’s read first', () => {
    const news = collectNews(null, [story({ title: 'Nvidia shares surge', url: 'https://a.example/up' }), story({ title: 'Nvidia shares plunge' }), story({ title: 'Nvidia holds a party' })], names, () => 'ABC', new Date('2026-12-29T04:00:00Z')).NVDA
    const none = () => undefined
    expect(fittingNews(news, 5, none, SUN).map((n) => n.title)).toEqual(['Nvidia shares surge'])
    expect(fittingNews(news, -5, none, SUN).map((n) => n.title)).toEqual(['Nvidia shares plunge'])
    expect(fittingNews(news, 0.4, none, SUN)).toEqual([])
    expect(fittingNews(news, 5, (u) => (u === 'https://a.example/up' ? { sentiment: -0.5 } : undefined), SUN)).toEqual([])
    expect(fittingNews(news, 5, none, '2027-01-10')).toEqual([])
  })
})

const note = (o: Partial<Decision>): Decision => ({ id: 'd1', ticker: 'NVDA', action: 'buy', day: '2026-06-01', reason: 'Data centre demand', price: null, later: '', created: '2026-06-01T00:00:00Z', updated: '2026-06-01T00:00:00Z', ...o })

describe('his reason', () => {
  it('comes from his latest buy or keep note, never one he removed', () => {
    const all = [note({}), note({ id: 'd2', action: 'keep', day: '2026-09-01' }), note({ id: 'd3', action: 'sell', day: '2026-10-01' }), note({ id: 'd4', day: '2026-11-01', removed: true })]
    expect(reasonFor(all, names[0], true)?.id).toBe('d2')
    expect(reasonFor([], names[0], true)).toBeNull()
  })
  it('takes this week’s check only, with a source for a doubt and no advice', () => {
    const file = (o: object, week = SUN) => ({ week, written: '2027-01-02T23:00:00Z', items: { d1: { verdict: 'doubt' as const, why: 'Orders fell, per the company.', url: 'https://a.example/x', ...o } } })
    expect(verdictFor(file({}), note({}), SUN)?.label).toBe('Something this week cuts against it')
    expect(verdictFor(file({}, '2026-12-27'), note({}), SUN)).toBeNull()
    expect(verdictFor(file({ url: null }), note({}), SUN)).toBeNull()
    expect(verdictFor(file({ why: 'Time to sell.' }), note({}), SUN)).toBeNull()
    expect(verdictFor(file({}), note({ updated: '2027-01-03T00:00:00Z' }), SUN)).toBeNull()
  })
})

describe('the message', () => {
  const link = (i: number) => `https://news.google.com/rss/articles/${String(i).repeat(450)}`.slice(0, 450)
  const long = (s: string): Row => ({
    name: { symbol: s, aliases: [s] }, move: watchMove(closes, 'USD', SUN), decision: note({ reason: `${'Customers stay. '.repeat(12)}END-OF-NOTE` }),
    news: [1, 2].map((i) => ({ day: '2026-12-29', title: `Headline ${i} ${'x'.repeat(140)}`, outlet: 'Reuters', urls: [link(i)] })),
    verdict: { label: 'Something this week cuts against it', why: 'Orders fell, per the company.', url: link(3) },
  })
  const text = (rows: Row[]) => digestMessage(rows, { owned: false, sunday: SUN }).embeds!.map((e) => e.description).join('\n\n')
  /** every link that was started is one of the whole addresses */
  const whole = (t: string) => expect([...t.matchAll(/\]\(/g)].length).toBe([1, 2, 3].reduce((n, i) => n + t.split(`](${link(i)})`).length - 1, 0))

  it('keeps his note, the check and its source when the news links are very long', () => {
    const t = text([long('NVDA')])
    expect(t).toContain('END-OF-NOTE')
    expect(t).toContain(`Something this week cuts against it: Orders fell, per the company. [source](${link(3)})`)
    expect(t).toContain(`](${link(1)})`)
    whole(t)
  })
  it('shows less news before it leaves a name out', () => {
    const rows = ['A', 'B', 'C', 'D', 'E'].map(long)
    const m = digestMessage(rows, { owned: false, sunday: SUN })
    const t = text(rows)
    expect(t).not.toMatch(/and \d+ more/)
    expect(t.match(/END-OF-NOTE/g)).toHaveLength(5)
    expect(t.match(/\[source\]/g)).toHaveLength(5)
    expect(t.match(/News pointing the same way/g)).toHaveLength(5)
    expect(m.embeds!.reduce((n, e) => n + e.description!.length + (e.footer?.text.length ?? 0), 0)).toBeLessThanOrEqual(6000)
    expect(m.embeds!.every((e) => e.description!.length <= 4096)).toBe(true)
    whole(t)
  })
  it('never shows a total of A$0 when there is no figure at all', () => {
    const rows: Row[] = [{ name: names[0], move: { ok: false, missing: 'no closing price this week' }, news: [], decision: null, verdict: null }]
    const m = digestMessage(rows, { owned: true, sunday: SUN })
    expect(m.content).toContain('[NO DATA')
    expect(m.content).not.toContain('A$')
  })
  it('stays inside Discord’s limits with many names and long notes', () => {
    const rows: Row[] = Array.from({ length: 30 }, (_, i) => ({ name: { symbol: `T${i}`, aliases: [`T${i}`] }, move: watchMove(closes, 'USD', SUN), news: [], decision: note({ reason: 'x'.repeat(500) }), verdict: null }))
    const m = digestMessage(rows, { owned: false, sunday: SUN })
    const total = m.embeds!.reduce((n, e) => n + e.description!.length + (e.footer?.text.length ?? 0), 0)
    expect(total).toBeLessThanOrEqual(6000)
    expect(m.embeds!.every((e) => e.description!.length <= 4096)).toBe(true)
    expect(m.embeds!.at(-1)!.description).toMatch(/and \d+ more/)
  })
})
