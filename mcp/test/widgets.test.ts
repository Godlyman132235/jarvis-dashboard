// The five widget tools against a fake GitHub and a fake price service (no live calls).
import { beforeEach, describe, expect, it } from 'vitest'
import { widgetsOn, type AnyWidget, type WidgetFile } from '../../app/src/finance/widgets/core'
import { DataClient } from '../src/github'
import { Jarvis } from '../src/jarvis'
import type { Api } from '../src/finance'
import { validate } from '../src/validate'
import { FakeGithub } from './fakeGithub'

const PATH = 'portfolio/widgets.json'
let clock = Date.parse('2026-12-26T01:00:00Z')
const api: Api = async <T>(path: string) => {
  const list = new URL(`http://x${path}`).searchParams.get('s')!.split(',')
  return Object.fromEntries(list.map((s) => [s, s === 'ZZZZ' ? { error: 'not found' } : { symbol: s, price: 1 }])) as T
}
let gh: FakeGithub
let j: Jarvis
const file = () => gh.json<WidgetFile>(PATH)
const live = (t: string | null = null) => widgetsOn(file(), t)
const idIn = (s: string) => /\[(w[a-z0-9]+)\]/.exec(s)![1]
beforeEach(() => {
  gh = new FakeGithub()
  j = new Jarvis(new DataClient({ token: 'test', fetch: gh.fetch }), () => new Date((clock += 60_000)), api)
})

describe('widget tools', () => {
  it('pins all six kinds; the file follows its schema and holds no price', async () => {
    const src = [{ name: 'Report', url: 'https://example.com/r', accessed: '2026-12-24' }]
    await j.widgets.add({ kind: 'note', title: 'Note', text: 'Hi' })
    await j.widgets.add({ kind: 'research', title: 'Iron ore', ticker: 'bhp.ax', text: 'Both sides', sources: src })
    await j.widgets.add({ kind: 'line', title: 'BHP', symbols: 'bhp.ax, ^axjo' })
    await j.widgets.add({ kind: 'columns', title: 'Today', symbols: 'holdings', metric: 'day' })
    await j.widgets.add({ kind: 'table', title: 'Table', symbols: ['nvda', 'aapl'], metrics: ['price', 'pe'] })
    await j.widgets.add({ kind: 'figure', title: 'P/E', ticker: 'NVDA', metric: 'pe' })
    expect(validate(PATH, file())).toBeNull()
    expect(live().map((w) => w.kind)).toEqual(['note', 'line', 'columns', 'table'])
    expect(live()[1].settings).toEqual({ symbols: ['BHP.AX', '^AXJO'], range: '1Y', show: 'percent' })
    expect(live('BHP.AX')[0].title).toBe('Iron ore')
    expect(live('NVDA')[0]).toMatchObject({ settings: { symbol: 'NVDA', metric: 'pe' }, size: 's', by: 'jarvis' })
  })
  it('refuses unknown kinds, tickers that don’t exist, advice-free rules broken by missing sources, and extra settings', async () => {
    await expect(j.widgets.add({ kind: 'heatmap', title: 'x' })).rejects.toThrow(/no "heatmap" widget/)
    await expect(j.widgets.add({ kind: 'figure', title: 'x', symbol: 'ZZZZ', metric: 'day' })).rejects.toThrow(/Couldn't find ZZZZ/)
    await expect(j.widgets.add({ kind: 'research', title: 'x', text: 'y' })).rejects.toThrow(/sources/)
    await expect(j.widgets.add({ kind: 'note', title: 'x', text: 'y', metric: 'day' })).rejects.toThrow(/no "metric" setting/)
    expect(gh.writes).toBe(0)
  })
  it('says when a figure is not free for a ticker', async () => {
    expect(await j.widgets.add({ kind: 'table', title: 'T', symbols: ['BHP.AX', 'NVDA'], metrics: ['pe'] })).toMatch(/P\/E will say \[NO DATA\] for BHP\.AX/)
  })
  it('changes by title, removes, and undoes step by step', async () => {
    const id = idIn(await j.widgets.add({ kind: 'line', title: 'BHP chart', symbols: ['BHP.AX'] }))
    await j.widgets.update({ widget: 'bhp', range: '5Y', title: 'BHP, 5 years' })
    expect(live()[0]).toMatchObject({ title: 'BHP, 5 years', settings: { symbols: ['BHP.AX'], range: '5Y' } })
    await expect(j.widgets.update({ widget: id, range: '5Y' })).rejects.toThrow(/nothing was changed/)
    await j.widgets.remove({ widget: id })
    expect(live()).toHaveLength(0)
    expect(await j.widgets.list()).toMatch(/No widgets pinned.*\nRemoved .*BHP, 5 years/)
    expect(await j.widgets.undo({})).toMatch(/^Undone: remove of "BHP, 5 years" \(by Jarvis/)
    expect(live()).toHaveLength(1)
    await j.widgets.undo({ widget: 'BHP, 5 years' })
    expect(live()[0]).toMatchObject({ title: 'BHP chart', settings: { range: '1Y' } })
    expect(file().history.map((c) => c.action)).toEqual(['add', 'change', 'remove', 'undo', 'undo'])
    expect(validate(PATH, file())).toBeNull()
  })
  it('undoes one older change by its id and keeps the later ones; the same thing twice goes newest first', async () => {
    const id = idIn(await j.widgets.add({ kind: 'note', title: 'One', text: 'a' }))
    await j.widgets.update({ widget: id, title: 'Two' })
    await j.widgets.update({ widget: id, text: 'b' })
    await j.widgets.update({ widget: id, text: 'c' })
    const [, title, b, c] = file().history.map((x) => x.id)
    await j.widgets.undo({ change: title })
    expect(live()[0]).toMatchObject({ title: 'One', settings: { text: 'c' } })
    await expect(j.widgets.undo({ change: b })).rejects.toThrow(`Undo that one first: change ${c}`)
    await j.widgets.undo({})
    await j.widgets.undo({})
    expect(live()[0]).toMatchObject({ title: 'One', settings: { text: 'a' } })
    expect(validate(PATH, file())).toBeNull()
  })
  it('two with the same words: asks which, never guesses', async () => {
    await j.widgets.add({ kind: 'note', title: 'BHP one', text: 'a' })
    await j.widgets.add({ kind: 'note', title: 'BHP two', text: 'b' })
    await expect(j.widgets.remove({ widget: 'bhp' })).rejects.toThrow(/matches 2 widgets/)
  })
  it('keeps a move he made at the same moment', async () => {
    await j.widgets.add({ kind: 'note', title: 'One', text: 'a' })
    gh.beforeNextPut = () => {
      const f = file()
      Object.assign(f.widgets[0], { size: 'l', placed: '2026-12-31T00:00:00Z' })
      gh.set(PATH, f)
    }
    await j.widgets.update({ widget: 'One', text: 'b' })
    expect(live()[0]).toMatchObject({ size: 'l', settings: { text: 'b' } })
  })
  it('a save that landed but lost its answer is not made twice', async () => {
    let drop = true
    const flaky = (async (url: string, init?: RequestInit) => {
      const res = await gh.fetch(url, init)
      if (init?.method === 'PUT' && drop) {
        drop = false
        throw new TypeError('fetch failed')
      }
      return res
    }) as typeof fetch
    j = new Jarvis(new DataClient({ token: 'test', fetch: flaky, netPauseMs: 0 }), () => new Date((clock += 60_000)), api)
    await j.widgets.add({ kind: 'note', title: 'Once', text: 'a' })
    expect(file().widgets).toHaveLength(1)
    expect(file().history).toHaveLength(1)
  })
  it('one damaged record blocks nothing, and is listed with the reason', async () => {
    gh.set(PATH, { v: 1, widgets: [{ id: 'w-broken', ticker: null, kind: 'line', title: 'Broken' } as AnyWidget], history: [] })
    await j.widgets.add({ kind: 'note', title: 'Fine', text: 'a' })
    expect(live()).toHaveLength(2)
    expect(await j.widgets.list()).toMatch(/Broken .*CAN'T BE DRAWN: its settings are missing/)
    await j.widgets.remove({ widget: 'w-broken' })
    expect(live().map((w) => w.title)).toEqual(['Fine'])
  })
  it('a file it doesn’t understand is left alone', async () => {
    gh.set(PATH, { v: 2, widgets: [] })
    await expect(j.widgets.add({ kind: 'note', title: 'x', text: 'y' })).rejects.toThrow(/left alone/)
    expect(gh.writes).toBe(0)
  })
})

describe('risk widgets', () => {
  it('pins each measure; the Portfolio page means the whole portfolio, a stock page that stock', async () => {
    for (const measure of ['volatility', 'drawdown', 'var', 'stress', 'together']) await j.widgets.add({ kind: 'risk', title: measure, measure })
    await j.widgets.add({ kind: 'risk', title: 'BHP swings', measure: 'volatility', ticker: 'bhp.ax' })
    expect(validate(PATH, file())).toBeNull()
    expect(live().map((w) => [w.settings, w.size])).toEqual(['volatility', 'drawdown', 'var', 'stress', 'together'].map((measure) => [{ measure, symbol: 'PORTFOLIO' }, measure === 'together' ? 'l' : 'm']))
    expect(live('BHP.AX')[0].settings).toEqual({ measure: 'volatility', symbol: 'BHP.AX' })
    await expect(j.widgets.add({ kind: 'risk', title: 'x', measure: 'together', symbol: 'NVDA' })).rejects.toThrow(/PORTFOLIO/)
    await expect(j.widgets.add({ kind: 'risk', title: 'x', measure: 'sharpe' })).rejects.toThrow(/measure must be one of/)
  })
})

describe('value widgets', () => {
  it('pins each one on the stock’s page, takes his own figures and gives them back', async () => {
    for (const measure of ['cashflow', 'assumes', 'margin']) await j.widgets.add({ kind: 'value', title: measure, measure, ticker: 'bhp.ax' })
    await j.widgets.add({ kind: 'value', title: 'multiples', measure: 'multiples', ticker: 'BHP.AX', rivals: ['nvda'] })
    expect(validate(PATH, file())).toBeNull()
    expect(live('BHP.AX').map((w) => w.settings)).toEqual([...['cashflow', 'assumes', 'margin'].map((measure) => ({ measure, symbol: 'BHP.AX' })), { measure: 'multiples', symbol: 'BHP.AX', rivals: ['NVDA'] }])
    await j.widgets.update({ widget: 'cashflow', discount: 11, growth: 6 })
    expect(live('BHP.AX')[0].settings).toEqual({ measure: 'cashflow', symbol: 'BHP.AX', discount: 11, growth: 6 })
    await j.widgets.update({ widget: 'cashflow', discount: null })
    expect(live('BHP.AX')[0].settings).toEqual({ measure: 'cashflow', symbol: 'BHP.AX', growth: 6 })
    expect(validate(PATH, file())).toBeNull()
  })
  it('refuses the whole portfolio, a rival that doesn’t exist and settings that make no sense', async () => {
    await expect(j.widgets.add({ kind: 'value', title: 'x', measure: 'cashflow' })).rejects.toThrow(/one ticker/)
    await expect(j.widgets.add({ kind: 'value', title: 'x', measure: 'multiples', ticker: 'BHP.AX', rivals: ['ZZZZ'] })).rejects.toThrow(/Couldn't find ZZZZ/)
    await expect(j.widgets.add({ kind: 'value', title: 'x', measure: 'cashflow', ticker: 'BHP.AX', discount: 2 })).rejects.toThrow(/higher than the long-run growth/)
  })
})

describe('business widgets', () => {
  it('pins each one on the stock’s page, wide where it is a table', async () => {
    for (const measure of ['statements', 'score', 'buying']) await j.widgets.add({ kind: 'business', title: measure, measure, ticker: 'bhp.ax' })
    await j.widgets.add({ kind: 'business', title: 'rivals', measure: 'rivals', ticker: 'BHP.AX', rivals: ['nvda'] })
    expect(validate(PATH, file())).toBeNull()
    expect(live('BHP.AX').map((w) => w.size)).toEqual(['l', 'm', 'm', 'l'])
    expect(live('BHP.AX')[3].settings).toEqual({ measure: 'rivals', symbol: 'BHP.AX', rivals: ['NVDA'] })
  })
  it('refuses the whole portfolio and a rival that doesn’t exist', async () => {
    await expect(j.widgets.add({ kind: 'business', title: 'x', measure: 'score' })).rejects.toThrow(/one ticker/)
    await expect(j.widgets.add({ kind: 'business', title: 'x', measure: 'rivals', ticker: 'BHP.AX', rivals: ['ZZZZ'] })).rejects.toThrow(/Couldn't find ZZZZ/)
  })
})
