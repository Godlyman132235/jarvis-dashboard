// The value widgets: what they fetch and wait for, and what is on screen (made-up company).
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Quote } from '../../lib/market'
import type { Accounts, AccountYear } from '../value'
import { inputsFor, okWidget, VALUE_INPUTS, VALUES, type SettingsOf } from './core'
import { workOut, type Sources } from './useValue'
import { plain, typed, ValueView } from './value'

const M = 1e6
const accounts = (symbol: string, over: Partial<AccountYear> = {}, currency = 'USD'): Accounts => ({
  symbol, currency, splits: [], source: 'Yahoo Finance yearly accounts', asOf: '2026-12-26T00:00:00Z',
  years: [2023, 2024, 2025, 2026].map((y) => ({ year: `${y}-06-30`, sales: (1000 + (y - 2023) * 50) * M, cogs: 600 * M, ebit: 200 * M, netIncome: 100 * M, currentAssets: 300 * M, equity: 500 * M, totalDebt: 250 * M, cash: 50 * M, depreciation: 40 * M, freeCashFlow: 100 * M, shares: 100 * M, yahooPb: 2.7, close: 20, fx: 1.5, ...over })),
})
const quote = (symbol: string, price: number, currency: string, stale = false) => ({ symbol, price, currency, asOf: '2026-12-24T03:00:00Z', source: 'Yahoo Finance', stale }) as unknown as Quote
const from = (api: Record<string, unknown>, quotes: Record<string, Quote | string>): Sources => ({
  api: <T,>(url: string) => { const x = api[url]; return typeof x === 'string' ? { data: null, error: x, stale: false } : { data: (x as T) ?? null, error: null, stale: false } },
  quote: (s) => { const x = quotes[s]; return typeof x === 'string' ? { quote: null, error: x } : { quote: x ?? null, error: null } },
})
const acc = (s: string) => `/api/accounts?s=${s}`
const tst = { [acc('TST.AX')]: accounts('TST.AX') }
const prices = { 'TST.AX': quote('TST.AX', 20, 'AUD'), 'USDAUD=X': quote('USDAUD=X', 1.5, 'AUD') }
const cash: SettingsOf['value'] = { measure: 'cashflow', symbol: 'TST.AX' }
const html = (s: SettingsOf['value'], f: Sources) => renderToStaticMarkup(<ValueView id="wval" s={s} a={workOut(s, f)} />)

describe('what it waits for', () => {
  it('loading, then a failure, in plain words', () => {
    expect(workOut(cash, from({}, {})).why).toBe('loading')
    expect(workOut(cash, from({ [acc('TST.AX')]: 'no yearly accounts for TST.AX' }, prices)).why).toBe('no yearly accounts for TST.AX')
    expect(workOut(cash, from({ [acc('TST.AX')]: 'unknown route' }, prices)).why).toMatch(/older than this app/)
    expect(workOut(cash, from(tst, { 'TST.AX': 'upstream 500' })).why).toBe('upstream 500')
  })
  it('A$ price, US$ accounts and no rate: no value, never the two mixed; his own rate will do', () => {
    const f = from(tst, { 'TST.AX': prices['TST.AX'], 'USDAUD=X': 'upstream 500' })
    expect(workOut(cash, f)).toMatchObject({ why: 'no exchange rate for USD to AUD (upstream 500)', inputs: [] })
    expect(workOut({ ...cash, fx: 1.5 }, f).inputs.find((i) => i.key === 'fx')).toMatchObject({ value: 1.5, usual: null, mine: true })
  })
  it('old prices are marked, with the oldest time', () => {
    expect(workOut(cash, from(tst, { ...prices, 'TST.AX': quote('TST.AX', 20, 'AUD', true) }))).toMatchObject({ stale: true, asOf: '2026-12-24T03:00:00Z' })
  })
})

describe('on screen', () => {
  it.each(VALUES)('%s: every input is there to change, with source, time and the small print', (measure) => {
    const out = html({ measure, symbol: 'TST.AX' }, from(tst, prices))
    for (const k of inputsFor(measure)) expect(out, k).toMatch(new RegExp(`<input[^>]*aria-label="${VALUE_INPUTS[k].label}`))
    expect(out).toContain('Yahoo Finance yearly accounts to 30 June 2026 · prices and rate')
    expect(out).toContain('turned into AUD first, at 1.5')
    expect(out).toContain('Research only. Not financial advice.')
    expect(out).not.toMatch(/NaN|undefined|Infinity/)
  })
  it('a range: low, middle and high, each with its growth, and the grid', () => {
    const out = html(cash, from(tst, prices))
    for (const x of ['Low', 'Middle', 'High']) expect(out).toContain(`>${x}</p>`)
    expect(out.match(/if cash grows/g)).toHaveLength(3)
    expect(out).toContain('What-if grid')
  })
  it('a bank is refused by name with what to use, and has no inputs', () => {
    const out = html(cash, from({ [acc('TST.AX')]: accounts('TST.AX', { currentAssets: undefined, cogs: undefined }) }, prices))
    expect(out).toMatch(/No value worked out\..*bank.*price to book/)
    expect(out).not.toContain('<input')
  })
  it('his own figure is marked and shows the way back', () => {
    const out = html({ ...cash, discount: 11 }, from(tst, prices))
    expect(out).toContain('Back to 9')
    expect(out).toContain('value="11"')
  })
  it('rivals side by side; one that can’t be read says why and the rest stay', () => {
    const f = from({ ...tst, [acc('RIV')]: accounts('RIV'), [acc('BAD')]: 'no yearly accounts for BAD' }, { ...prices, RIV: quote('RIV', 40, 'USD'), BAD: quote('BAD', 1, 'USD') })
    const out = html({ measure: 'multiples', symbol: 'TST.AX', rivals: ['RIV', 'BAD'] }, f)
    expect(out).toContain('40.0×') // US$40 × 100 million ÷ 100 million
    expect(out).toContain('[NO DATA: no yearly accounts for BAD]')
    expect(out).toContain('value="RIV, BAD"')
  })
  it('debts bigger than the business: said, not a minus price', () => {
    expect(html({ ...cash, netDebt: 1e6 }, from(tst, prices))).toContain('A$0 or less')
  })
})

it('reads what he types', () => {
  expect(['11,024.5', ' 9% ', '−3', '-3', '.5', ''].map(typed)).toEqual([11024.5, 9, -3, -3, 0.5, undefined])
  expect(['abc', '1e5', '9-', '1.2.3'].map(typed)).toEqual([null, null, null, null])
  expect([plain(11024.3), plain(-20.04), plain(0.4321)]).toEqual(['11,024', '−20', '0.432'])
})

it('money may not grow for ever faster than it is discounted, also against the usual settings', () => {
  const w = (settings: object) => okWidget({ id: 'wval', ticker: null, kind: 'value', title: 'x', settings: { measure: 'cashflow', symbol: 'TST.AX', ...settings }, size: 'm', order: 1, by: 'app', created: '2026-12-26T00:00:00Z', updated: '2026-12-26T00:00:00Z', placed: '2026-12-26T00:00:00Z' })
  expect([w({}), w({ terminal: 9 }), w({ discount: 2 }), w({ discount: 10, terminal: 9 })]).toEqual([true, false, false, true])
})
