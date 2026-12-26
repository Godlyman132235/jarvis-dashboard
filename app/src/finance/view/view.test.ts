// The lean: which way, how sure, the main reason, and what would change its mind.
import { describe, expect, it } from 'vitest'
import { bullBear, type BullBearInput, type Fact } from '../bullbear'
import { FLIP, HEADLINES, viewOf, type Lean } from './view'

const F = (value: number): Fact => ({ value, source: 'Src', asOf: '2026-12-01' })
/** every check has data and lands in the middle: no points either way */
const middle: BullBearInput = {
  currency: 'USD', price: F(150), revenueGrowth: F(0), earningsGrowth: F(0), pe: F(20), peMedian5y: F(20), target: F(150), high52: F(200), low52: F(100), move1y: F(5), sectorMove1y: { ...F(5), label: 'Fund' },
  netMargin: F(8), debtToEquity: F(1), currentRatio: F(1.2), dividendChange: F(0), dividendYield: null, beta: F(1), newsSentiment: { ...F(0), stories: 5 }, insiderBuys: F(0), insiderSells: F(0),
}
const see = (o: Partial<BullBearInput>, forces: Parameters<typeof viewOf>[0]['forces'] = []) => viewOf({ ...bullBear({ ...middle, ...o }), forces, bank: o.bank })
const lean = (v: ReturnType<typeof see>) => { if (v.why !== undefined) throw new Error(v.why); return v as Lean }
const good = { revenueGrowth: F(12), earningsGrowth: F(20), netMargin: F(30), debtToEquity: F(0.2) }
const bad = { revenueGrowth: F(-12), earningsGrowth: F(-20), netMargin: F(-3), debtToEquity: F(3) }

describe('viewOf', () => {
  it('leans with the weight of the points, and the main reason is a business result', () => {
    expect(lean(see(good))).toMatchObject({ lean: 'positive', sure: 'high', bull: 4, bear: 0 })
    expect(lean(see(bad))).toMatchObject({ lean: 'negative', sure: 'high', bull: 0, bear: 4 })
    expect(lean(see(good)).reasons[0]).toMatchObject({ text: expect.stringContaining('Revenue +12.0%'), source: 'Src', asOf: '2026-12-01' })
  })
  it('two even sides: no clear lean, and one thing each way that could tip it', () => {
    const v = lean(see({ revenueGrowth: F(12), earningsGrowth: F(-20), beta: F(1.6), target: F(180) }))
    expect(v).toMatchObject({ lean: 'none', together: 0 })
    expect(v.reasons.map((r) => r.side)).toEqual(['bull', 'bear'])
  })
  it('less data or a closer call is less sure', () => {
    const { bull, bear } = bullBear({ ...middle, ...good })
    const missing = (n: number) => lean(viewOf({ bull, bear, skipped: Array(n).fill('x'), forces: [] })).sure
    expect([missing(3), missing(6), missing(8)]).toEqual(['high', 'medium', 'low'])
    expect(lean(see({ ...good, earningsGrowth: F(0), pe: F(30), beta: F(1.6) }))).toMatchObject({ lean: 'positive', sure: 'low' })
  })
  it('is never highly sure of a lean that one point turning would undo', () => {
    expect(lean(see({ revenueGrowth: F(12), earningsGrowth: F(7), beta: F(1.6), dividendChange: F(-11) }))).toMatchObject({ lean: 'positive', sure: 'medium', together: 1 })
  })
  it('says no view rather than guess: too little data, or only a share price', () => {
    expect(viewOf({ bull: [], bear: [], skipped: [], forces: [] }).why).toContain('too few')
    expect(viewOf({ ...bullBear({ ...middle, ...good }), skipped: Array(9).fill('x'), forces: [] }).why).toContain('only 4 of 13')
    expect(see({ price: F(195), move1y: F(30), target: F(300) }).why).toContain('only its share price')
  })
  it('really would lose the lean if that many of its strongest points turned, and not with one fewer', () => {
    const turned: Partial<BullBearInput>[] = [{ revenueGrowth: F(-12) }, { earningsGrowth: F(-20) }, { netMargin: F(-3) }, { debtToEquity: F(3) }]
    const v = lean(see(good))
    expect(v.changes[0]).toBe(FLIP.revenue.bull)
    const after = (n: number) => lean(see(Object.assign({}, good, ...turned.slice(0, n)))).lean
    expect(after(v.together)).not.toBe('positive')
    expect(after(v.together - 1)).toBe('positive')
  })
  it('each "what would change its mind" is true: reaching it puts the point on the other side', () => {
    const reach: Record<string, [bull: Partial<BullBearInput>, bear: Partial<BullBearInput>]> = {
      revenue: [{ revenueGrowth: F(5) }, { revenueGrowth: F(-5) }], earnings: [{ earningsGrowth: F(5) }, { earningsGrowth: F(-5) }], margin: [{ netMargin: F(15) }, { netMargin: F(-0.1) }],
      pe: [{ pe: F(17) }, { pe: F(23) }], debt: [{ debtToEquity: F(0.5) }, { debtToEquity: F(2) }], sector: [{ move1y: F(10) }, { move1y: F(0) }], insiders: [{ insiderBuys: F(5) }, { insiderSells: F(2e6) }],
      liquidity: [{ currentRatio: F(1.5) }, { currentRatio: F(0.9) }], dividend: [{ dividendChange: F(10) }, { dividendChange: F(-10) }], range: [{ price: F(195), target: F(195) }, { price: F(105), target: F(105) }],
      target: [{ target: F(165) }, { target: F(135) }], beta: [{ beta: F(0.8) }, { beta: F(1.5) }], news: [{ newsSentiment: { ...F(0.2), stories: 3 } }, { newsSentiment: { ...F(-0.2), stories: 3 } }],
    }
    expect(Object.keys(reach).sort()).toEqual(Object.keys(FLIP).sort())
    for (const [id, [up, down]] of Object.entries(reach)) {
      expect(bullBear({ ...middle, ...up }).bull.map((p) => p.id), id).toEqual([id])
      expect(bullBear({ ...middle, ...down }).bear.map((p) => p.id), id).toEqual([id])
    }
  })
  it('driving forces count, but less than results', () => {
    const force = { id: 'rates', kind: 'outside', side: 'bear', label: 'Rates', text: 't', source: 's', asOf: '2026-12-20' } as const
    expect(lean(see(good, [force])).lean).toBe('positive')
    expect(lean(see(good, [force])).bear).toBe(1)
  })
  it('never uses order words or a score', () => {
    const words = [...Object.values(HEADLINES), ...Object.values(FLIP).flatMap((f) => [f.bull, f.bear])].join(' ')
    expect(words).not.toMatch(/\b(buy now|hold|avoid|sell now|should|recommend|out of 10|rating)\b/i)
    expect(Object.values(HEADLINES)).toEqual(['Leans positive', 'Leans negative', 'No clear lean either way'])
  })
})
