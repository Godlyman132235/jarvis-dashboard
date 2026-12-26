// The value sums. First against the assistant's calculator on real BHP and Apple accounts (tests/fixtures/value.json, made
// by value-make.mjs), then hand sums on a made-up company.
import { describe, expect, it, test } from 'vitest'
import { normaliseAccounts } from '../../../api/_lib/proxy.js'
import saved from '../../../tests/fixtures/value.json'
import { cashFlowValue, companyNow, inputsOf, marginMeans, median, mismatch, ownPast, priceAssumes, refusal, rivalsMiddle, shareCheck, type Accounts, type AccountYear } from './value'
import type { SettingsOf, ValueInput } from './widgets/core'

type S = SettingsOf['value']
const r2 = (x: number) => Math.round(x * 100) / 100

describe('the same answers as the assistant’s calculator', () => {
  for (const [symbol, share] of Object.entries(saved.shares)) {
    const read = normaliseAccounts(share.raw, symbol) as unknown as { currency: string; years: AccountYear[] }
    const a: Accounts = { symbol, ...read, splits: [], source: '', asOf: '' }
    const live = { price: share.price, currency: share.currency }
    for (const [name, want] of Object.entries(share.answers)) {
      test(`${symbol}, ${name} settings`, () => {
        const settings = want.settings as Partial<Record<ValueInput, number>>
        const v = cashFlowValue(inputsOf({ measure: 'cashflow', symbol, ...settings }, a, live, share.fx))
        for (const [i, w] of [want.low, want.middle, want.high].entries()) {
          expect(r2(v.cases[i].perShare)).toBe(w.valuePerShare)
          expect(r2(v.cases[i].growth)).toBe(w.growthPercent)
          expect(r2(v.cases[i].lateShare! * 100)).toBe(w.terminalSharePercent)
        }
        // the calculator takes no growth for this one
        const { growth: _, ...rest } = settings
        expect(r2(priceAssumes(inputsOf({ measure: 'assumes', symbol, ...rest }, a, live, share.fx)).rows[1].growth! * 100)).toBe(want.priceAssumes)
      })
    }
    test(`${symbol}, the what-if grid with every figure typed in`, () => {
      const { answer, growth, fcf, ...g } = share.grid
      // typed in the share price's own currency, so the rate is 1
      const s: S = { measure: 'cashflow', symbol, ...g, growth: growth[0], freeCashFlow: fcf, fx: 1 }
      const { grid } = cashFlowValue(inputsOf(s, a, live, share.fx))
      expect(grid.discounts).toEqual(answer.discountPercent)
      expect(grid.terminals).toEqual(answer.terminalPercent)
      expect(grid.cells.map((row) => row.map((x) => r2(x!)))).toEqual(answer.valuePerShare)
    })
  }
})

// A made-up company reporting in US$, priced in A$ at 1.5. Free cash 90, 100, 110 → average 100; debt 250 less cash 50 = 200.
const M = 1e6
const year = (y: number, over: Partial<AccountYear> = {}): AccountYear => ({
  year: `${y}-06-30`, sales: 1000 * M * 1.04 ** (y - 2023), cogs: 600 * M, ebit: 200 * M, netIncome: 100 * M, currentAssets: 300 * M, equity: 500 * M, totalDebt: 250 * M, cash: 50 * M,
  yahooPb: ((15 + (y - 2023) * 3) / 1.5 * 100) / 500, depreciation: 40 * M, freeCashFlow: { 2023: 80, 2024: 90, 2025: 100, 2026: 110 }[y]! * M, shares: 100 * M, close: 15 + (y - 2023) * 3, fx: 1.5, ...over,
})
const co = (over: Partial<AccountYear> = {}, all: Partial<AccountYear> = {}): Accounts => ({ symbol: 'TST.AX', currency: 'USD', years: [2023, 2024, 2025, 2026].map((y) => year(y, { ...all, ...(y === 2026 ? over : {}) })), splits: [], source: '', asOf: '' })
const live = { price: 20, currency: 'AUD' }
const at = (s: Partial<S> & Pick<S, 'measure'>, a = co()) => inputsOf({ symbol: 'TST.AX', ...s }, a, live, 1.5)

describe('cash-flow value', () => {
  /** Five years at `g`, then 2.5% for ever, at 9%: in A$ after the US$ figures are turned at 1.5. */
  const hand = (g: number) => {
    let [pv, cash] = [0, 150]
    for (let i = 1; i <= 5; i++) pv += (cash *= 1 + g) / 1.09 ** i
    return (pv + (cash * 1.025) / 0.065 / 1.09 ** 5 - 300) / 100
  }
  it('US$ accounts are turned into A$ first; low, middle and high by hand', () => {
    const { cases } = cashFlowValue(at({ measure: 'cashflow' }))
    expect(cases.map((c) => +c.growth.toFixed(6))).toEqual([1, 4, 7])
    cases.forEach((c, i) => expect(c.perShare).toBeCloseTo(hand([0.01, 0.04, 0.07][i]), 9))
    expect(cases[1].gap).toBeCloseTo(hand(0.04) / 20 - 1, 9)
  })
  it('margin = how far the price is under the value, as a part of the value', () => {
    const { cases } = cashFlowValue(at({ measure: 'margin', price: 10 }))
    expect(cases[1].margin).toBeCloseTo(1 - 10 / hand(0.04), 9)
    expect(cashFlowValue(at({ measure: 'margin', netDebt: 1e6 })).cases[1].margin).toBeNull()
  })
  it('what a margin means: under 10% is noise, 25% counts', () => {
    expect([0.09, -0.09].map(marginMeans).every((x) => /noise/.test(x))).toBe(true)
    expect(marginMeans(0.25)).toMatch(/meaningful, if/)
    expect(marginMeans(0.2)).toMatch(/under the 25%/)
    expect(marginMeans(-0.2)).toMatch(/No margin/)
    expect(marginMeans(null)).toMatch(/debts are bigger/)
  })
  it('every figure can be his own, and says what the usual one is', () => {
    const own = { discount: 10, terminal: 2, growth: 5, spread: 1, years: 4, freeCashFlow: 50, netDebt: -10, shares: 80, price: 30, fx: 2 }
    const inputs = at({ measure: 'cashflow', ...own })
    expect(Object.fromEntries(inputs.map((i) => [i.key, i.value]))).toEqual(own)
    expect(inputs.every((i) => i.mine)).toBe(true)
    const usual = Object.fromEntries(inputs.map((i) => [i.key, +i.usual!.toFixed(6)]))
    expect(usual).toEqual({ discount: 9, terminal: 2.5, growth: 4, spread: 3, years: 5, freeCashFlow: 100, netDebt: 200, shares: 100, price: 20, fx: 1.5 })
    // each one changes the answer
    const was = cashFlowValue(at({ measure: 'cashflow' })).cases
    for (const [k, v] of Object.entries(own)) {
      const now = cashFlowValue(at({ measure: 'cashflow', [k]: v })).cases
      expect(k === 'price' ? now[1].gap !== was[1].gap : now[0].perShare !== was[0].perShare, k).toBe(true)
    }
  })
  it('past growth is kept between 0 and 10%; one currency shows no rate', () => {
    const growth = (sales: number) => at({ measure: 'cashflow' }, co({ sales: sales * M })).find((i) => i.key === 'growth')!.value
    expect([growth(8000), growth(500)]).toEqual([10, 0])
    expect(inputsOf({ measure: 'cashflow', symbol: 'TST.AX' }, { ...co(), currency: 'AUD' }, live, 1).some((i) => i.key === 'fx')).toBe(false)
  })
})

describe('what the price assumes', () => {
  it('goes back to the growth a price was made from, with a point either side of the discount rate', () => {
    const inputs = at({ measure: 'assumes' })
    const v = priceAssumes(inputs)
    expect(v.years).toBe(10)
    expect(v.rows.map((r) => r.discount)).toEqual([8, 9, 10])
    let [pv, cash] = [0, 150]
    for (let i = 1; i <= 10; i++) pv += (cash *= 1 + v.rows[1].growth!) / 1.09 ** i
    expect((pv + (cash * 1.025) / 0.065 / 1.09 ** 10 - 300) / 100).toBeCloseTo(20, 6)
    expect(v.rows[0].growth!).toBeLessThan(v.rows[2].growth!)
  })
  it('no steady growth fits: says none, never a number', () => {
    expect(priceAssumes(at({ measure: 'assumes', price: 1e7 })).rows[1].growth).toBeNull()
    expect(priceAssumes(at({ measure: 'assumes', terminal: 8.5 })).rows[0].growth).toBeNull()
  })
})

describe('refusals name the better method', () => {
  it.each([
    ['a bank', co({ currentAssets: undefined }), /bank.*price to book beside return on equity/],
    ['a big building year', co({ freeCashFlow: -5 * M }), /spent more cash than it made in its latest year.*multiples/],
    ['burning cash on average', co({ freeCashFlow: 20 * M }, { freeCashFlow: -60 * M }), /used up cash on average.*price to sales/],
    ['too short a record', { ...co(), years: co().years.slice(2) }, /fewer than three years.*multiples/],
    ['no debt figure', co({ totalDebt: undefined }), /missing/],
  ])('%s', (_, a, why) => expect(refusal(a)).toMatch(why))
  it('a steady company is not refused; pence are', () => {
    expect(refusal(co())).toBeNull()
    expect(mismatch(co(), live)).toBeNull()
    expect(mismatch(co(), { price: 1, currency: 'GBp' })).toMatch(/priced in GBp/)
  })
})

describe('a share count that doesn’t belong to the price', () => {
  const both = (over: Partial<AccountYear>) => shareCheck(co({}, over))
  it('five real shares in one, or ten in one: no value rather than one many times out', () => {
    expect(both({ shares: 500 * M })).toMatch(/isn’t one share in its accounts/)
    expect(both({ shares: 10 * M })).toMatch(/isn’t one share in its accounts/)
    expect(mismatch(co({}, { shares: 500 * M }), live)).toMatch(/isn’t one share/)
  })
  it('one odd year is fine; sales stand in when net assets are below zero; nothing to go on is a no', () => {
    expect(shareCheck(co({ yahooPb: 10 }))).toBeNull()
    expect(both({ equity: -1, close: 15, yahooPs: 1 })).toBeNull()
    expect(both({ equity: -1, close: 15, yahooPs: 0.2 })).toMatch(/isn’t one share/)
    expect(both({ yahooPb: undefined })).toMatch(/nothing shows whether/)
  })
})

describe('multiples', () => {
  it('by hand: A$20 at 1.5 is US$13.33 a share, 1,333 million in all', () => {
    const c = companyNow(co(), live, 1.5, 1)
    const cap = (20 / 1.5) * 100
    expect(c.now.pe.value).toBeCloseTo(cap / 100, 9)
    expect(c.now.pb.value).toBeCloseTo(cap / 500, 9)
    expect(c.now.ps.value).toBeCloseTo(cap / 1124.864, 9)
    expect(c.now.ev.value).toBeCloseTo((cap + 200) / 240, 9)
    expect(c.business.growth).toBeCloseTo(0.04, 9)
    expect(c.business).toMatchObject({ yield: 0.05, roe: 0.2 })
    expect(c.business.debt).toBeCloseTo(200 / 240, 9)
  })
  it('its own past: that year’s accounts at that day’s price and rate', () => {
    // prices 15, 18, 21, 24 at 1.5 = US$1,000 to 1,600 million against a profit of 100
    expect(ownPast(co()).pe).toEqual({ n: 4, low: 10, middle: 13, high: 16 })
    const gone = co({}, { close: null })
    expect(ownPast(gone).pe).toBeNull()
  })
  it('a loss has no P/E and a bank no EV/EBITDA: a reason, never a number', () => {
    expect(companyNow(co({ netIncome: -5 * M }), live, 1.5, null).now.pe).toEqual({ value: null, why: 'it made a loss' })
    const bank = companyNow(co({ currentAssets: undefined }), live, 1.5, null).now
    expect(bank.ev.why).toMatch(/bank/)
    expect(bank.pb.value).not.toBeNull()
  })
  it('his own profit is used', () => {
    const inputs = at({ measure: 'multiples', profit: 200 })
    expect(companyNow(co(), live, 1.5, null, inputs).now.pe.value).toBeCloseTo(2000 / 1.5 / 200, 9)
  })
  it('rivals: the middle of those that have one', () => {
    const one = (profit: number) => companyNow(co({ netIncome: profit * M }), live, 1.5, null)
    const { n, middle } = rivalsMiddle([one(100), one(50), one(-1)]).pe!
    expect(n).toBe(2)
    expect(middle).toBeCloseTo((2000 / 1.5 / 100 + 2000 / 1.5 / 50) / 2, 9)
    expect(rivalsMiddle([]).pe).toBeNull()
    expect([median([3, 1, 2]), median([4, 1, 2, 3]), median([])]).toEqual([2, 2.5, null])
  })
})
