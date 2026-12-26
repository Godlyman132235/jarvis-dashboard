// What a risk widget fetches, and what it says from the answers (made-up prices).
import { describe, expect, test } from 'vitest'
import { addDays, type Recent, type Stress } from '../risk'
import { workOut } from './useRisk'

const TODAY = '2026-12-26'
/** 100 weekdays or so of closes, flat at 100 but for one day at `dip`. */
const days = (from: string, n: number, dip: number) => Array.from({ length: n }, (_, i) => [addDays(from, i), i === 50 ? dip : 100] as [string, number])
const hist = (currency: string, d: [string, number][], window?: unknown) => ({ symbol: 'X', name: null, currency, days: d, splits: [], source: 'Yahoo', asOf: '', ...(window ? { window } : {}) })

type Answers = Record<string, { data?: unknown; error?: string; stale?: boolean }>
function run(s: Parameters<typeof workOut>[0], held: { symbol: string; units: number }[], answer: (url: string) => Answers[string]) {
  const asked: string[] = []
  const out = workOut(s, held, <T,>(url: string) => {
    const a = answer(url) ?? {}
    return { data: (a.data as T) ?? null, error: a.error ?? null, stale: !!a.stale }
  }, TODAY, (url) => asked.push(url))
  return { ...out, asked }
}
const one = [{ symbol: 'NVDA', units: 2 }]
/** A$2 per US$ before the dip, A$1 from then on. */
const rates = { rates: Array.from({ length: 2000 }, (_, i) => ({ date: addDays('2021-12-01', i), rate: addDays('2021-12-01', i) < addDays('2026-08-01', 60) ? 2 : 1 })) }

describe('workOut', () => {
  test('empty portfolio: says so and fetches nothing', () => {
    for (const measure of ['volatility', 'drawdown', 'var', 'stress', 'together'] as const) {
      expect(run({ measure, symbol: 'PORTFOLIO' }, [], () => ({}))).toMatchObject({ risk: null, why: 'no holdings yet', asked: [] })
    }
  })
  const answers = (url: string) => (url.startsWith('/api/fxseries') ? { data: rates } : { data: hist('USD', days('2026-08-01', 100, 90)) })
  test('one holding, in A$: the US fall and the currency fall together', () => {
    const r = run({ measure: 'drawdown', symbol: 'PORTFOLIO' }, one, answers)
    // 2 units: A$400 at the start, then A$200 once the rate halves (day 60); the US$90 dip on day 50 is only −10%
    expect((r.risk as Recent).value).toBeCloseTo(-0.5, 10)
    expect((r.risk as Recent).now).toBe(200)
    expect(r.asked).toEqual(['/api/history?s=NVDA', expect.stringMatching(/^\/api\/fxseries\?base=USD&to=AUD&from=2021-/)])
  })
  test('one ticker stays in its own currency and needs no rates', () => {
    const r = run({ measure: 'drawdown', symbol: 'NVDA' }, [], answers)
    expect((r.risk as Recent).value).toBeCloseTo(-0.1, 10)
    expect(r.asked).toEqual(['/api/history?s=NVDA'])
  })
  const crashes = (url: string) => {
    if (url.startsWith('/api/fxseries')) return { data: rates }
    const q = new URL(url, 'http://x').searchParams
    const [from, to] = [q.get('from'), q.get('to')]
    if (!from) return { data: hist('USD', days('2026-08-01', 100, 90)) }
    // NVDA wasn't listed for the 2008 window here; the S&P 500 was
    if (q.get('s') === 'NVDA' && from.startsWith('2007')) return { data: { ...hist('USD', [], { from, to }), currency: null } }
    const low = q.get('s') === '^GSPC' ? 50 : 70
    return { data: hist('USD', [[from, 100], [addDays(from, 7), low], [to!, low]], { from, to }) }
  }
  test('crash test: asks for each crash and the index, and uses the index where the share is too young', () => {
    const r = run({ measure: 'stress', symbol: 'NVDA' }, [], crashes)
    const rows = (r.risk as Stress).rows
    expect(rows.map((x) => [x.id, +x.value!.toFixed(2), x.standIns.map((s) => s.name)])).toEqual([['2008', -0.5, ['S&P 500']], ['2020', -0.3, []], ['2022', -0.3, []]])
    expect(r.asked).toHaveLength(7)
    expect(r.asked).toContain('/api/history?s=%5EGSPC&from=2007-10-09&to=2009-03-09')
  })
  test('an older price service that ignores the dates is not read as "not listed then"', () => {
    const r = run({ measure: 'stress', symbol: 'NVDA' }, [], () => ({ data: hist('USD', days('2026-08-01', 100, 90)) }))
    expect(r).toMatchObject({ risk: null, why: expect.stringContaining('older than this app') })
  })
  test('loading, then a failure that may pass, then one that will not', () => {
    const s = { measure: 'var' as const, symbol: 'PORTFOLIO' }
    expect(run(s, one, () => ({})).why).toBe('loading')
    expect(run(s, one, () => ({ error: 'upstream 500' })).why).toBe('upstream 500')
    expect(run(s, one, () => ({ error: 'not found' })).why).toBe('NVDA: Yahoo has no price history for it')
  })
  test('prices that could not be refreshed are marked stale', () => {
    expect(run({ measure: 'var', symbol: 'NVDA' }, [], () => ({ data: hist('USD', days('2026-08-01', 100, 90)), stale: true })).stale).toBe(true)
  })
  test('the move-together table stops at 12 holdings and says how many are left', () => {
    const many = Array.from({ length: 15 }, (_, i) => ({ symbol: `T${i}`, units: 1 }))
    const r = run({ measure: 'together', symbol: 'PORTFOLIO' }, many, () => ({ data: hist('USD', days('2026-01-01', 300, 90)) }))
    expect(r.more).toBe(3)
    expect(r.asked).toHaveLength(12)
  })
})
