// Bull case vs bear case: every check at its thresholds, mirrored sides, missing facts, source/date
// stamping, wording rules (research, not advice), median() and benchmarkFor().
//
// Tests marked `it.fails` document a REAL BUG in bullbear.ts: they pass today because the code is wrong,
// and will start failing (telling you to drop the `.fails`) the day the code is fixed.
import { describe, expect, it } from 'vitest'
import { benchmarkFor, bullBear, median, type BullBearInput, type Fact, type Point } from './bullbear'
import type { Industry } from '../lib/watchlist'

// ---------- helpers ----------
const F = (value: number, source = 'Src', asOf = '2026-12-01'): Fact => ({ value, source, asOf })
const blank = (): BullBearInput => ({
  currency: null, price: null, revenueGrowth: null, earningsGrowth: null, pe: null, peMedian5y: null, target: null,
  high52: null, low52: null, move1y: null, sectorMove1y: null, netMargin: null, debtToEquity: null, currentRatio: null,
  dividendChange: null, dividendYield: null, beta: null, newsSentiment: null, insiderBuys: null, insiderSells: null,
})
const mk = (o: Partial<BullBearInput> = {}): BullBearInput => ({ ...blank(), ...o })
type Result = ReturnType<typeof bullBear>
const all = (r: Result): Point[] => [...r.bull, ...r.bear]
const ids = (r: Result): string[] => all(r).map((p) => p.id)
const sideOf = (r: Result, id: string): 'bull' | 'bear' | null => (r.bull.some((p) => p.id === id) ? 'bull' : r.bear.some((p) => p.id === id) ? 'bear' : null)
const point = (r: Result, id: string): Point => {
  const p = all(r).find((x) => x.id === id)
  if (!p) throw new Error(`no point with id ${id}`)
  return p
}
/** the advice words that must never appear in a point (insiders legitimately say "bought"/"sold") */
const ADVICE = /\b(buy|sell|should|recommend|undervalued|overvalued)\b/i

/** Every check's label as listed under "not checked", in code order. */
const ALL_LABELS = [
  'revenue growth', 'earnings growth', 'P/E vs its 5-year median', "analysts' target price", '52-week range',
  '1-year move vs sector', 'net margin', 'debt / equity', 'current ratio', 'dividend trend', 'beta', 'news tone', 'insider trades',
]
const ALL_IDS = ['revenue', 'earnings', 'pe', 'target', 'range', 'sector', 'margin', 'debt', 'liquidity', 'dividend', 'beta', 'news', 'insiders']

// ---------- thresholds: one fact in, bull / bear / neither out ----------
type Row = [value: number, expected: 'bull' | 'bear' | null]
const SINGLE: { name: string; id: string; build: (v: number) => BullBearInput; rows: Row[] }[] = [
  {
    name: 'revenue growth (bull >= +5, bear <= -5)', id: 'revenue', build: (v) => mk({ revenueGrowth: F(v) }),
    rows: [[5, 'bull'], [5.01, 'bull'], [4.99, null], [0, null], [-4.99, null], [-5, 'bear'], [-5.01, 'bear'], [50, 'bull'], [-50, 'bear']],
  },
  {
    name: 'earnings growth (bull >= +5, bear <= -5)', id: 'earnings', build: (v) => mk({ earningsGrowth: F(v) }),
    rows: [[5, 'bull'], [4.99, null], [0, null], [-4.99, null], [-5, 'bear'], [200, 'bull'], [-200, 'bear']],
  },
  {
    // median fixed at 100, so the P/E value is the % of the median
    name: 'P/E vs 5y median (bull <= -15%, bear >= +15%)', id: 'pe', build: (v) => mk({ pe: F(v), peMedian5y: F(100) }),
    rows: [[85, 'bull'], [84.99, 'bull'], [85.01, null], [100, null], [114.99, null], [115.01, 'bear'], [150, 'bear'], [50, 'bull']],
  },
  {
    // price fixed at 100, so the target value is 100 + the % gap
    name: "analysts' target vs price (bull >= +10%, bear <= -10%)", id: 'target', build: (v) => mk({ target: F(v), price: F(100) }),
    rows: [[110, 'bull'], [110.01, 'bull'], [109.99, null], [100, null], [90.01, null], [89.99, 'bear'], [150, 'bull'], [50, 'bear']],
  },
  {
    // low 100, high 200: the price is the position x 100 + 100
    name: '52-week position (bull >= 0.9, bear <= 0.1)', id: 'range', build: (v) => mk({ price: F(v), high52: F(200), low52: F(100) }),
    rows: [[190, 'bull'], [189.99, null], [200, 'bull'], [150, null], [110.01, null], [110, 'bear'], [100, 'bear'], [105, 'bear']],
  },
  {
    // sector fixed at +10, so the gap is value - 10
    name: '1-year move vs sector (bull gap >= +5 pts, bear gap <= -5 pts)', id: 'sector',
    build: (v) => mk({ move1y: F(v), sectorMove1y: { ...F(10), label: 'Test fund' } }),
    rows: [[15, 'bull'], [14.99, null], [10, null], [5.01, null], [5, 'bear'], [4.99, 'bear'], [40, 'bull'], [-40, 'bear']],
  },
  {
    name: 'net margin (bull >= 15, bear < 0, 0 is neither)', id: 'margin', build: (v) => mk({ netMargin: F(v) }),
    rows: [[15, 'bull'], [14.99, null], [5, null], [0, null], [-0.01, 'bear'], [-20, 'bear'], [60, 'bull']],
  },
  {
    name: 'debt / equity (bull <= 0.5, bear >= 2)', id: 'debt', build: (v) => mk({ debtToEquity: F(v) }),
    rows: [[0, 'bull'], [0.5, 'bull'], [0.51, null], [1, null], [1.99, null], [2, 'bear'], [10, 'bear']],
  },
  {
    name: 'current ratio (bull >= 1.5, bear < 1, exactly 1 is neither)', id: 'liquidity', build: (v) => mk({ currentRatio: F(v) }),
    rows: [[1.5, 'bull'], [3, 'bull'], [1.49, null], [1.2, null], [1, null], [0.99, 'bear'], [0, 'bear']],
  },
  {
    name: 'dividend change (bull >= +10, bear <= -10)', id: 'dividend', build: (v) => mk({ dividendChange: F(v) }),
    rows: [[10, 'bull'], [9.99, null], [0, null], [-9.99, null], [-10, 'bear'], [100, 'bull'], [-100, 'bear']],
  },
  {
    name: 'beta (bull <= 0.8, bear >= 1.5)', id: 'beta', build: (v) => mk({ beta: F(v) }),
    rows: [[0.2, 'bull'], [0.8, 'bull'], [0.81, null], [1, null], [1.49, null], [1.5, 'bear'], [2.5, 'bear']],
  },
  {
    name: 'news tone with 2 stories (bull >= +0.15, bear <= -0.15)', id: 'news', build: (v) => mk({ newsSentiment: { ...F(v), stories: 2 } }),
    rows: [[0.15, 'bull'], [0.149, null], [0, null], [-0.149, null], [-0.15, 'bear'], [0.9, 'bull'], [-0.9, 'bear']],
  },
]

describe('bullBear: every check lands bull, bear or neither at its thresholds', () => {
  for (const c of SINGLE) {
    describe(c.name, () => {
      it.each(c.rows)('value %s lands on %s', (v, expected) => {
        const r = bullBear(c.build(v))
        // only this check can fire, and it fires on exactly the expected side
        expect(ids(r)).toEqual(expected ? [c.id] : [])
        expect(sideOf(r, c.id)).toBe(expected)
        for (const p of all(r)) {
          expect(p.text).not.toMatch(ADVICE)
          expect(p.text).not.toMatch(/undefined|NaN|Infinity/)
        }
      })
    })
  }

  it('news tone points need at least 2 scored stories: 1 or 0 stories gives no point and is not "skipped"', () => {
    for (const [stories, s] of [[1, 0.9], [1, -0.9], [0, 0.9], [0, -0.9]] as const) {
      const r = bullBear(mk({ newsSentiment: { ...F(s), stories } }))
      expect(all(r)).toEqual([])
      expect(r.skipped).not.toContain('news tone')
    }
    expect(sideOf(bullBear(mk({ newsSentiment: { ...F(0.9), stories: 2 } })), 'news')).toBe('bull')
  })

  describe('insiders (open-market buys vs sells, US$)', () => {
    it.each<[buys: number, sells: number, expected: 'bull' | 'bear' | null]>([
      [100, 0, 'bull'], // any buying and no selling
      [1, 0, 'bull'],
      [100, 99, 'bull'], // buys >= sells
      [100, 100, null], // equal: neither (the text says "more than")
      [99, 100, null], // sells a bit ahead, and far below the US$1M floor
      [0, 0, null], // nothing happened
      [0, 5, null], // tiny sale
      [0, 999_999, null], // just under US$1M
      [0, 1_000_000, 'bear'], // exactly US$1M, no buys (5 x max(0,1) = 5)
      [200_000, 1_000_000, 'bear'], // sells exactly 5 x buys
      [200_001, 1_000_000, null], // sells just under 5 x buys
      [1_000_000, 5_000_000, 'bear'], // 5 x at larger size
      [1_000_000, 4_999_999, null],
      [0, 50_000_000, 'bear'],
    ])('buys %s, sells %s lands on %s', (b, s, expected) => {
      const r = bullBear(mk({ insiderBuys: F(b, 'SEC Form 4'), insiderSells: F(s, 'SEC Form 4') }))
      expect(ids(r)).toEqual(expected ? ['insiders'] : [])
      expect(sideOf(r, 'insiders')).toBe(expected)
      for (const p of all(r)) expect(p.text).not.toMatch(ADVICE)
    })

    it('needs both numbers: either one missing is listed as skipped and gives no point', () => {
      for (const o of [{ insiderBuys: F(1e6), insiderSells: null }, { insiderBuys: null, insiderSells: F(1e7) }, {}]) {
        const r = bullBear(mk(o))
        expect(all(r)).toEqual([])
        expect(r.skipped).toContain('insider trades')
      }
    })

    it('writes money in short form (B, M, K, plain)', () => {
      const t = (b: number, s: number) => point(bullBear(mk({ insiderBuys: F(b), insiderSells: F(s) })), 'insiders').text
      expect(t(1.5e9, 999)).toContain('US$1.5B bought vs US$999 sold')
      expect(t(2.5e6, 1e6)).toContain('US$2.5M bought vs US$1.0M sold')
      expect(t(12_345, 0)).toContain('US$12K bought vs US$0 sold')
      const bear = point(bullBear(mk({ insiderBuys: F(0), insiderSells: F(7.25e6) })), 'insiders').text
      expect(bear).toContain('US$7.3M') // 7.25 rounds to 7.3 (toFixed)
      expect(bear).toContain('sold')
    })
  })

  // ---------- known real bugs: floating-point drift at the exact threshold ----------
  // bullbear.ts:84-85 computes r = (pe / median - 1) * 100. For pe 115 and median 100 that is
  // 14.999999999999991, so "+15% above the median" is NOT >= 15 and no bear point appears.
  // The mirror image (85 / 100 => -15.000000000000002) works, so the check is lopsided.
  it('fixed: P/E exactly +15% above its 5y median should be a bear point (float drift gives 14.999999999999991)', () => {
    expect(sideOf(bullBear(mk({ pe: F(115), peMedian5y: F(100) })), 'pe')).toBe('bear')
  })
  it('P/E exactly -15% below its 5y median is a bull point (works, unlike the +15% side)', () => {
    expect(sideOf(bullBear(mk({ pe: F(85), peMedian5y: F(100) })), 'pe')).toBe('bull')
  })
  // bullbear.ts:90-91 computes r = (target / price - 1) * 100. 90 / 100 gives -9.999999999999998,
  // so a target exactly 10% below the price is NOT <= -10 and no bear point appears.
  it('fixed: target exactly -10% from the price should be a bear point (float drift gives -9.999999999999998)', () => {
    expect(sideOf(bullBear(mk({ target: F(90), price: F(100) })), 'target')).toBe('bear')
  })
  it('target exactly +10% above the price is a bull point (works, unlike the -10% side)', () => {
    expect(sideOf(bullBear(mk({ target: F(110), price: F(100) })), 'target')).toBe('bull')
  })
})

describe('bullBear: mirror property', () => {
  it.each([5, 5.5, 10, 50, 300])('revenue and earnings: +%s lands bull, -%s lands bear', (v) => {
    for (const key of ['revenueGrowth', 'earningsGrowth'] as const) {
      const id = key === 'revenueGrowth' ? 'revenue' : 'earnings'
      const up = bullBear(mk({ [key]: F(v) }))
      const down = bullBear(mk({ [key]: F(-v) }))
      expect(sideOf(up, id)).toBe('bull')
      expect(sideOf(down, id)).toBe('bear')
      expect(up.bear).toEqual([])
      expect(down.bull).toEqual([])
      expect(point(up, id).text).toContain(`+${v.toFixed(1)}%`)
      expect(point(down, id).text).toContain(`−${v.toFixed(1)}%`) // true minus sign (U+2212)
    }
  })

  it.each([10, 25, 100])('dividend change: +%s lands bull, -%s lands bear', (v) => {
    expect(sideOf(bullBear(mk({ dividendChange: F(v) })), 'dividend')).toBe('bull')
    expect(sideOf(bullBear(mk({ dividendChange: F(-v) })), 'dividend')).toBe('bear')
  })

  it.each([15, 25, 80])('net margin: +%s lands bull, -%s lands bear', (v) => {
    expect(sideOf(bullBear(mk({ netMargin: F(v) })), 'margin')).toBe('bull')
    expect(sideOf(bullBear(mk({ netMargin: F(-v) })), 'margin')).toBe('bear')
  })

  it.each([0.2, 0.5, 0.9])('news tone: +%s lands bull, -%s lands bear', (v) => {
    expect(sideOf(bullBear(mk({ newsSentiment: { ...F(v), stories: 4 } })), 'news')).toBe('bull')
    expect(sideOf(bullBear(mk({ newsSentiment: { ...F(-v), stories: 4 } })), 'news')).toBe('bear')
  })

  it.each([20, 30, 60])('P/E %s%% below / above the 5y median lands bull / bear', (pct) => {
    expect(sideOf(bullBear(mk({ pe: F(100 - pct), peMedian5y: F(100) })), 'pe')).toBe('bull')
    expect(sideOf(bullBear(mk({ pe: F(100 + pct), peMedian5y: F(100) })), 'pe')).toBe('bear')
  })

  it.each([20, 30, 60])('analysts target %s%% above / below the price lands bull / bear', (pct) => {
    expect(sideOf(bullBear(mk({ target: F(100 + pct), price: F(100) })), 'target')).toBe('bull')
    expect(sideOf(bullBear(mk({ target: F(100 - pct), price: F(100) })), 'target')).toBe('bear')
  })

  it('sector: swapping the stock move and the sector move swaps the side', () => {
    const a = bullBear(mk({ move1y: F(30), sectorMove1y: { ...F(10), label: 'Fund' } }))
    const b = bullBear(mk({ move1y: F(10), sectorMove1y: { ...F(30), label: 'Fund' } }))
    expect(sideOf(a, 'sector')).toBe('bull')
    expect(sideOf(b, 'sector')).toBe('bear')
    expect(point(a, 'sector').text).toContain('ahead by 20.0 points')
    expect(point(b, 'sector').text).toContain('behind by 20.0 points')
  })

  it('52-week range: reflecting the price inside the range swaps the side', () => {
    const near = (px: number) => bullBear(mk({ price: F(px), high52: F(200), low52: F(100) }))
    expect(sideOf(near(195), 'range')).toBe('bull')
    expect(sideOf(near(105), 'range')).toBe('bear')
  })

  it('flipping the sign of the three growth facts in an all-bull input moves exactly those three to the bear side', () => {
    const flipped = bullBear({ ...RICH_BULL, revenueGrowth: F(-12), earningsGrowth: F(-20), dividendChange: F(-15) })
    for (const id of ['revenue', 'earnings', 'dividend']) expect(sideOf(flipped, id)).toBe('bear')
    expect(flipped.bear.map((p) => p.id).sort()).toEqual(['dividend', 'earnings', 'revenue'])
    expect(flipped.bull.map((p) => p.id).sort()).toEqual(ALL_IDS.filter((i) => !['revenue', 'earnings', 'dividend'].includes(i)).sort())
  })
})

// ---------- rich inputs: every one of the 13 checks fires ----------
const RICH_BULL: BullBearInput = mk({
  currency: 'USD', price: F(195, 'Yahoo', '2026-12-09T10:00:00Z'), revenueGrowth: F(12, 'Alpha Vantage'), earningsGrowth: F(20, 'Alpha Vantage'),
  pe: F(16, 'Yahoo ÷ SEC'), peMedian5y: F(25, 'Yahoo ÷ SEC'), target: F(230, 'Alpha Vantage'), high52: F(200, 'Yahoo'), low52: F(100, 'Yahoo'),
  move1y: F(30, 'Yahoo'), sectorMove1y: { ...F(10, 'Yahoo'), label: 'US technology (XLK fund)' }, netMargin: F(25, 'SEC'),
  debtToEquity: F(0.3, 'SEC'), currentRatio: F(2.2, 'SEC'), dividendChange: F(15, 'Yahoo'), beta: F(0.6, 'Alpha Vantage'),
  newsSentiment: { ...F(0.4, 'Alpha Vantage news'), stories: 5 }, insiderBuys: F(3e6, 'SEC Form 4'), insiderSells: F(1e5, 'SEC Form 4'),
})
const RICH_BEAR: BullBearInput = mk({
  currency: 'USD', price: F(105, 'Yahoo', '2026-12-09T10:00:00Z'), revenueGrowth: F(-12, 'Alpha Vantage'), earningsGrowth: F(-20, 'Alpha Vantage'),
  pe: F(40, 'Yahoo ÷ SEC'), peMedian5y: F(25, 'Yahoo ÷ SEC'), target: F(80, 'Alpha Vantage'), high52: F(200, 'Yahoo'), low52: F(100, 'Yahoo'),
  move1y: F(-20, 'Yahoo'), sectorMove1y: { ...F(10, 'Yahoo'), label: 'US technology (XLK fund)' }, netMargin: F(-5, 'SEC'),
  debtToEquity: F(3, 'SEC'), currentRatio: F(0.6, 'SEC'), dividendChange: F(-30, 'Yahoo'), beta: F(1.8, 'Alpha Vantage'),
  newsSentiment: { ...F(-0.4, 'Alpha Vantage news'), stories: 5 }, insiderBuys: F(0, 'SEC Form 4'), insiderSells: F(5e6, 'SEC Form 4'),
})

describe('bullBear: rich inputs', () => {
  it('an all-bull input puts all 13 checks on the bull side and skips nothing', () => {
    const r = bullBear(RICH_BULL)
    expect(r.skipped).toEqual([])
    expect(r.bear).toEqual([])
    expect(r.bull.map((p) => p.id).sort()).toEqual([...ALL_IDS].sort())
  })

  it('an all-bear input puts all 13 checks on the bear side and skips nothing', () => {
    const r = bullBear(RICH_BEAR)
    expect(r.skipped).toEqual([])
    expect(r.bull).toEqual([])
    expect(r.bear.map((p) => p.id).sort()).toEqual([...ALL_IDS].sort())
  })

  it('every point has non-empty text, source and asOf, and ids are unique per input', () => {
    for (const input of [RICH_BULL, RICH_BEAR]) {
      const pts = all(bullBear(input))
      for (const p of pts) {
        expect(p.text.trim().length).toBeGreaterThan(0)
        expect(p.source.trim().length).toBeGreaterThan(0)
        expect(p.asOf.trim().length).toBeGreaterThan(0)
        expect(p.side === 'bull' || p.side === 'bear').toBe(true)
      }
      expect(new Set(pts.map((p) => p.id)).size).toBe(pts.length)
    }
  })

  it('no point text contains advice words (the insider points say "bought"/"sold", which the regex does not catch)', () => {
    const texts = [RICH_BULL, RICH_BEAR].flatMap((i) => all(bullBear(i)).map((p) => p.text))
    expect(texts.length).toBe(26)
    const hits = texts.filter((t) => ADVICE.test(t))
    expect(hits).toEqual([])
    // the insider points really do use "bought" / "sold"
    expect(point(bullBear(RICH_BULL), 'insiders').text).toMatch(/\bbought\b.*\bsold\b/)
    expect(point(bullBear(RICH_BEAR), 'insiders').text).toMatch(/\bsold\b.*\bbought\b/)
    expect(ADVICE.test('Insiders bought more than they sold')).toBe(false)
    // sanity: the regex itself does catch real advice
    for (const bad of ['You should hold', 'Buy now', 'A strong sell', 'We recommend it', 'looks undervalued', 'Overvalued stock']) expect(ADVICE.test(bad)).toBe(true)
  })

  it('texts carry their number, and the target point says it is a forecast', () => {
    const bull = bullBear(RICH_BULL)
    expect(point(bull, 'revenue').text).toBe('Revenue +12.0% on the same quarter a year ago')
    expect(point(bull, 'earnings').text).toBe('Earnings +20.0% on the same quarter a year ago')
    expect(point(bull, 'pe').text).toContain('16.0×')
    expect(point(bull, 'pe').text).toContain('below its 5-year median of 25.0×')
    expect(point(bull, 'target').text).toContain('230.00')
    expect(point(bull, 'target').text).toContain('forecast, not a fact')
    expect(point(bull, 'range').text).toContain('52-week high')
    expect(point(bull, 'range').text).toContain('95%')
    expect(point(bull, 'sector').text).toContain('US technology (XLK fund)')
    expect(point(bull, 'margin').text).toContain('25.0%')
    expect(point(bull, 'debt').text).toContain('0.30×')
    expect(point(bull, 'debt').text).toContain('low')
    expect(point(bull, 'liquidity').text).toContain('2.20×')
    expect(point(bull, 'liquidity').text).toContain('cover')
    expect(point(bull, 'beta').text).toContain('0.60')
    expect(point(bull, 'beta').text).toContain('steadier')
    expect(point(bull, 'news').text).toContain('leans bullish')
    expect(point(bull, 'news').text).toContain('5 scored stories')

    const bear = bullBear(RICH_BEAR)
    expect(point(bear, 'revenue').text).toBe('Revenue −12.0% on the same quarter a year ago')
    expect(point(bear, 'pe').text).toContain('above its 5-year median of 25.0×')
    expect(point(bear, 'range').text).toContain('52-week low')
    expect(point(bear, 'margin').text).toContain('Loss-making')
    expect(point(bear, 'debt').text).toContain('high')
    expect(point(bear, 'liquidity').text).toContain("don't cover")
    expect(point(bear, 'beta').text).toContain('bigger swings')
    expect(point(bear, 'news').text).toContain('leans bearish')
  })
})

describe('bullBear: missing facts', () => {
  type Check = { label: string; id: string; facts: Partial<BullBearInput> }
  const CHECKS: Check[] = [
    { label: 'revenue growth', id: 'revenue', facts: { revenueGrowth: F(10) } },
    { label: 'earnings growth', id: 'earnings', facts: { earningsGrowth: F(10) } },
    { label: 'P/E vs its 5-year median', id: 'pe', facts: { pe: F(50), peMedian5y: F(100) } },
    { label: "analysts' target price", id: 'target', facts: { target: F(150), price: F(100) } },
    { label: '52-week range', id: 'range', facts: { price: F(195), high52: F(200), low52: F(100) } },
    { label: '1-year move vs sector', id: 'sector', facts: { move1y: F(20), sectorMove1y: { ...F(5), label: 'Test fund' } } },
    { label: 'net margin', id: 'margin', facts: { netMargin: F(20) } },
    { label: 'debt / equity', id: 'debt', facts: { debtToEquity: F(0.2) } },
    { label: 'current ratio', id: 'liquidity', facts: { currentRatio: F(2) } },
    { label: 'dividend trend', id: 'dividend', facts: { dividendChange: F(20) } },
    { label: 'beta', id: 'beta', facts: { beta: F(0.5) } },
    { label: 'news tone', id: 'news', facts: { newsSentiment: { ...F(0.5), stories: 3 } } },
    { label: 'insider trades', id: 'insiders', facts: { insiderBuys: F(1e6), insiderSells: F(0) } },
  ]

  it.each(CHECKS)('$label: all facts present gives a bull point and is not skipped', ({ label, id, facts }) => {
    const r = bullBear(mk(facts))
    expect(r.skipped).not.toContain(label)
    expect(sideOf(r, id)).toBe('bull')
  })

  for (const { label, id, facts } of CHECKS) {
    for (const key of Object.keys(facts) as (keyof BullBearInput)[]) {
      it(`${label}: ${String(key)} null gives no point and lists "${label}" under skipped`, () => {
        const r = bullBear(mk({ ...facts, [key]: null }))
        expect(r.skipped).toContain(label)
        expect(sideOf(r, id)).toBeNull()
        expect(r.skipped.filter((s) => s === label)).toHaveLength(1) // listed once even when several facts are missing
      })
    }
  }

  it('an all-null input gives empty bull and bear and lists every check in skipped, once each, in order', () => {
    const r = bullBear(blank())
    expect(r.bull).toEqual([])
    expect(r.bear).toEqual([])
    expect(r.skipped).toEqual(ALL_LABELS)
    expect(new Set(r.skipped).size).toBe(r.skipped.length)
  })

  it('a missing price skips the target and 52-week checks but leaves the others working', () => {
    const r = bullBear(mk({ target: F(150), high52: F(200), low52: F(100), revenueGrowth: F(10) }))
    expect(r.skipped).toEqual(expect.arrayContaining(["analysts' target price", '52-week range']))
    expect(ids(r)).toEqual(['revenue'])
  })

  it('currency and dividendYield are not used by any check (they never create points or skips)', () => {
    const r = bullBear(mk({ currency: 'AUD', dividendYield: F(9) }))
    expect(all(r)).toEqual([])
    expect(r.skipped).toEqual(ALL_LABELS)
  })

  describe('bank: true', () => {
    const risky = { debtToEquity: F(3), currentRatio: F(0.5) }

    it('without bank, the same debt and liquidity facts give two bear points', () => {
      const r = bullBear(mk(risky))
      expect(sideOf(r, 'debt')).toBe('bear')
      expect(sideOf(r, 'liquidity')).toBe('bear')
      expect(sideOf(bullBear(mk({ ...risky, bank: false })), 'debt')).toBe('bear')
    })

    it('with bank, debt and current ratio give no points even when the numbers are present', () => {
      const r = bullBear(mk({ ...risky, bank: true }))
      expect(all(r)).toEqual([])
      expect(r.skipped).not.toContain('debt / equity')
      expect(r.skipped).not.toContain('current ratio')
    })

    it('with bank and null debt facts, those two checks are not listed as skipped (they are not run at all)', () => {
      const r = bullBear(mk({ bank: true }))
      expect(r.skipped).not.toContain('debt / equity')
      expect(r.skipped).not.toContain('current ratio')
      expect(r.skipped).toEqual(ALL_LABELS.filter((l) => l !== 'debt / equity' && l !== 'current ratio'))
      expect(r.skipped).toHaveLength(11)
    })

    it('with bank, every other check still runs', () => {
      const r = bullBear({ ...RICH_BULL, bank: true })
      expect(r.bull.map((p) => p.id).sort()).toEqual(ALL_IDS.filter((i) => i !== 'debt' && i !== 'liquidity').sort())
      expect(r.skipped).toEqual([])
    })
  })
})

describe('bullBear: 52-week range edge cases', () => {
  it('high equal to low gives no point, no crash, and is not listed as skipped', () => {
    for (const px of [100, 90, 110]) {
      let r!: Result
      expect(() => { r = bullBear(mk({ price: F(px), high52: F(100), low52: F(100) })) }).not.toThrow()
      expect(all(r)).toEqual([])
      expect(r.skipped).not.toContain('52-week range')
    }
  })

  it('high below low (bad data) gives no point and no crash', () => {
    const r = bullBear(mk({ price: F(150), high52: F(100), low52: F(200) }))
    expect(all(r)).toEqual([])
  })

  it('the percentage in the text is the rounded position in the range', () => {
    const near = (px: number) => point(bullBear(mk({ price: F(px), high52: F(200), low52: F(100) })), 'range').text
    expect(near(190)).toContain('90% of the way')
    expect(near(195)).toContain('95% of the way')
    expect(near(110)).toContain('10% of the way')
    expect(near(105)).toContain('5% of the way')
  })

  it('a price above the 52-week high (stale high) is still a bull point and does not crash', () => {
    expect(sideOf(bullBear(mk({ price: F(250), high52: F(200), low52: F(100) })), 'range')).toBe('bull')
  })
})

describe('bullBear: source and asOf stamping', () => {
  it('a one-fact point carries that fact\'s source and date', () => {
    const p = point(bullBear(mk({ revenueGrowth: F(10, 'Alpha Vantage', '2026-09-30') })), 'revenue')
    expect(p.source).toBe('Alpha Vantage')
    expect(p.asOf).toBe('2026-09-30')
    expect(p.side).toBe('bull')
  })

  it('joins distinct sources with " + " in the order the facts are listed (target then price)', () => {
    const r = bullBear(mk({ target: F(150, 'Alpha Vantage', '2026-12-01'), price: F(100, 'Yahoo Finance', '2026-12-09T10:00:00Z') }))
    expect(point(r, 'target').source).toBe('Alpha Vantage + Yahoo Finance')
  })

  it('does not repeat a source that several facts share', () => {
    const r = bullBear(mk({ pe: F(50, 'Yahoo ÷ SEC'), peMedian5y: F(100, 'Yahoo ÷ SEC') }))
    expect(point(r, 'pe').source).toBe('Yahoo ÷ SEC')
    const r2 = bullBear(mk({ insiderBuys: F(1e6, 'SEC Form 4'), insiderSells: F(0, 'SEC Form 4') }))
    expect(point(r2, 'insiders').source).toBe('SEC Form 4')
  })

  it('three facts with two distinct sources list each once (52-week range: price, high, low)', () => {
    const r = bullBear(mk({ price: F(195, 'Yahoo'), high52: F(200, 'Yahoo'), low52: F(100, 'Other') }))
    expect(point(r, 'range').source).toBe('Yahoo + Other')
  })

  it('sector point joins the stock and sector sources', () => {
    const r = bullBear(mk({ move1y: F(30, 'Yahoo 1y'), sectorMove1y: { ...F(10, 'Yahoo ETF 1y'), label: 'Fund' } }))
    expect(point(r, 'sector').source).toBe('Yahoo 1y + Yahoo ETF 1y')
  })

  it('asOf is the latest date among the facts used, whatever their order', () => {
    const a = bullBear(mk({ target: F(150, 'A', '2026-12-01'), price: F(100, 'B', '2026-12-09T10:00:00Z') }))
    expect(point(a, 'target').asOf).toBe('2026-12-09T10:00:00Z')
    const b = bullBear(mk({ target: F(150, 'A', '2026-12-09T10:00:00Z'), price: F(100, 'B', '2026-12-01') }))
    expect(point(b, 'target').asOf).toBe('2026-12-09T10:00:00Z')
    const c = bullBear(mk({ price: F(195, 'Y', '2026-12-05'), high52: F(200, 'Y', '2026-12-08'), low52: F(100, 'Y', '2026-12-02') }))
    expect(point(c, 'range').asOf).toBe('2026-12-08')
  })

  it('asOf ignores facts the point does not use', () => {
    const r = bullBear(mk({ revenueGrowth: F(10, 'AV', '2026-09-30'), beta: F(0.5, 'AV', '2026-12-09') }))
    expect(point(r, 'revenue').asOf).toBe('2026-09-30')
    expect(point(r, 'beta').asOf).toBe('2026-12-09')
  })

  it('a date and a later time on the same day: the time (longer string) wins', () => {
    const r = bullBear(mk({ target: F(150, 'A', '2026-12-09'), price: F(100, 'B', '2026-12-09T05:00:00Z') }))
    expect(point(r, 'target').asOf).toBe('2026-12-09T05:00:00Z')
  })
})

describe('median', () => {
  it('odd length: the middle value', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([9])).toBe(9)
    expect(median([5, 1, 4, 2, 3])).toBe(3)
  })
  it('even length: the mean of the two middle values', () => {
    expect(median([4, 1, 3, 2])).toBe(2.5)
    expect(median([1, 2])).toBe(1.5)
    expect(median([10, 20, 30, 40, 50, 60])).toBe(35)
  })
  it('empty list is null', () => {
    expect(median([])).toBeNull()
  })
  it('sorts numerically (not as text) and handles negatives and duplicates', () => {
    expect(median([10, 9, 100])).toBe(10)
    expect(median([-5, -1, -3])).toBe(-3)
    expect(median([2, 2, 2, 8])).toBe(2)
    expect(median([0, 0])).toBe(0)
  })
  it('does not change the list it is given', () => {
    const xs = [3, 1, 2]
    median(xs)
    expect(xs).toEqual([3, 1, 2])
  })
})

describe('benchmarkFor', () => {
  const US: [Industry, string][] = [['defence', 'ITA'], ['energy', 'XLE'], ['banking-fintech', 'XLF'], ['ai-tech', 'XLK'], ['healthcare', 'XLV'], ['entertainment', 'XLC']]
  const ASX: [Industry, string][] = [['defence', '^AXNJ'], ['energy', '^AXEJ'], ['banking-fintech', '^AXFJ'], ['ai-tech', '^AXIJ'], ['healthcare', '^AXHJ'], ['entertainment', '^AXTJ']]
  const SECTORS: [string, string][] = [
    ['Technology', 'XLK'], ['Financial Services', 'XLF'], ['Finance', 'XLF'], ['Energy', 'XLE'], ['Healthcare', 'XLV'], ['Life Sciences', 'XLV'],
    ['Industrials', 'XLI'], ['Manufacturing', 'XLI'], ['Communication Services', 'XLC'], ['Consumer Cyclical', 'XLY'],
    ['Consumer Defensive', 'XLP'], ['Utilities', 'XLU'], ['Real Estate', 'XLRE'], ['Basic Materials', 'XLB'],
  ]

  it('ASX symbol + banking-fintech industry gives the ASX 200 Financials index ^AXFJ', () => {
    const b = benchmarkFor('CBA.AX', 'banking-fintech', null)
    expect(b.symbol).toBe('^AXFJ')
    expect(b.label).toBe('ASX 200 Financials')
  })
  it('US symbol + defence gives the ITA fund', () => {
    const b = benchmarkFor('LMT', 'defence', null)
    expect(b.symbol).toBe('ITA')
    expect(b.label).toContain('ITA')
  })
  it.each(US)('US + industry %s gives %s', (ind, sym) => {
    expect(benchmarkFor('XYZ', ind, null).symbol).toBe(sym)
  })
  it.each(ASX)('ASX + industry %s gives %s', (ind, sym) => {
    expect(benchmarkFor('XYZ.AX', ind, null).symbol).toBe(sym)
  })
  it('the .AX suffix is matched case-insensitively', () => {
    expect(benchmarkFor('cba.ax', 'banking-fintech', null).symbol).toBe('^AXFJ')
    expect(benchmarkFor('BHP.Ax', null, null).symbol).toBe('^AXJO')
  })
  it('US + no industry + Alpha Vantage sector Technology gives XLK, with the sector named in `why`', () => {
    const b = benchmarkFor('NVDA', null, 'Technology')
    expect(b.symbol).toBe('XLK')
    expect(b.why).toBe('Alpha Vantage sector: Technology')
  })
  it.each(SECTORS)('US + no industry + sector %s gives %s', (sector, sym) => {
    const b = benchmarkFor('XYZ', null, sector)
    expect(b.symbol).toBe(sym)
    expect(b.why).toContain(sector)
  })
  it('the watchlist industry wins over the Alpha Vantage sector', () => {
    expect(benchmarkFor('LMT', 'defence', 'Technology').symbol).toBe('ITA')
  })
  it('industry "other" has no fund of its own, so US falls back to the sector, then to SPY', () => {
    expect(benchmarkFor('XOM', 'other', 'Energy').symbol).toBe('XLE')
    expect(benchmarkFor('XYZ', 'other', null).symbol).toBe('SPY')
  })
  it('ASX never uses the US sector funds: sector is ignored and the whole ASX 200 is used', () => {
    expect(benchmarkFor('XYZ.AX', null, 'Technology').symbol).toBe('^AXJO')
    expect(benchmarkFor('XYZ.AX', 'other', 'Energy').symbol).toBe('^AXJO')
  })
  it('unknown everything falls back to SPY (US) and ^AXJO (ASX)', () => {
    const us = benchmarkFor('FOO', null, null)
    expect(us.symbol).toBe('SPY')
    expect(us.label).toContain('S&P 500')
    const au = benchmarkFor('FOO.AX', null, null)
    expect(au.symbol).toBe('^AXJO')
    expect(au.label).toBe('ASX 200')
  })
  it('an unknown or oddly cased sector falls back to SPY (sector names are matched exactly, title case)', () => {
    expect(benchmarkFor('FOO', null, 'Weird Sector').symbol).toBe('SPY')
    expect(benchmarkFor('FOO', null, 'technology').symbol).toBe('SPY')
    expect(benchmarkFor('FOO', null, '').symbol).toBe('SPY')
  })
  it('only a trailing ".AX" counts as ASX', () => {
    expect(benchmarkFor('AX', null, null).symbol).toBe('SPY')
    expect(benchmarkFor('FOO.AXX', null, null).symbol).toBe('SPY')
    expect(benchmarkFor('AX.FOO', null, null).symbol).toBe('SPY')
  })
  it('`why`, `symbol` and `label` are never empty, for any combination', () => {
    const industries: (Industry | null)[] = [null, 'defence', 'energy', 'banking-fintech', 'ai-tech', 'healthcare', 'entertainment', 'other']
    const sectors: (string | null)[] = [null, '', 'Technology', 'Nonsense', ...SECTORS.map(([s]) => s)]
    for (const sym of ['NVDA', 'CBA.AX', 'BRK-B', '']) {
      for (const ind of industries) {
        for (const sec of sectors) {
          const b = benchmarkFor(sym, ind, sec)
          expect(b.why.trim().length).toBeGreaterThan(0)
          expect(b.symbol.trim().length).toBeGreaterThan(0)
          expect(b.label.trim().length).toBeGreaterThan(0)
        }
      }
    }
  })
})
