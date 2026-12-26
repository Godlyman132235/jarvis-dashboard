// The "My widgets" section as first render, with made-up records: a wrong one is a small error, never a broken page.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import samples from '../../../../tests/fixtures/widgets.json'
import { EMPTY, mergeFile, removeWidget, type WidgetFile } from './core'

const h = vi.hoisted(() => ({ file: null as unknown, pinned: true }))
vi.mock('../../lib/store', () => ({ useStore: <T,>(select: (s: unknown) => T) => select({ widgets: h.file, lots: [], watch: [] }), getState: () => ({ widgets: h.file }), setState: () => {}, CACHES: [] }))
vi.mock('../../lib/live', async (orig) => ({ ...(await orig<typeof import('../../lib/live')>()), useQuotes: () => ({}), useApiTick: () => 0 }))
vi.mock('../../edition', () => ({ APP_NAME: 'Jarvis', IS_JARVIS: true, FEATURES: { get pinned() { return h.pinned } } }))
vi.mock('../Chart', () => ({ Chart: () => <i>chart</i> }))
const { Widgets } = await import('./Widgets')

const show = (file: WidgetFile, ticker: string | null = null) => {
  h.file = file
  return renderToStaticMarkup(<Widgets ticker={ticker} onOpen={() => {}} />)
}
const file = (widgets: unknown[]) => mergeFile(EMPTY, { v: 1, widgets, history: [] } as unknown as WidgetFile)
afterEach(() => void (h.pinned = true))

describe('My widgets', () => {
  it('draws every good sample, and removed ones not at all', () => {
    const html = show(file(samples.good.map((w) => ({ ...w, ticker: null }))))
    expect(html.match(/data-widget=/g)).toHaveLength(samples.good.length - 1)
    expect(html).not.toContain('can’t be drawn')
    expect(html).not.toContain('data-widget="wtab001"')
  })
  it('a wrong record shows a small error with the reason; the others still draw', () => {
    const all = file([samples.good[0], ...samples.bad, 'nonsense', null, 7])
    const html = show(all)
    const shown = all.widgets.length
    expect(html.match(/can’t be drawn/g)).toHaveLength(shown - 2) // the good one, and the one whose only fault was its id: it gets a new one
    expect(html).toContain('Hello')
    expect(html).toContain('this app has no &quot;heatmap&quot; widget')
    expect(html).not.toContain('<b>x</b>')
  })
  it('shows only a stock’s own widgets on its page, and nothing at all when it never had one', () => {
    const f = file(samples.good)
    expect(show(f, 'BHP.AX')).toContain('data-widget="wres001"')
    expect(show(f, 'BHP.AX')).not.toContain('wnote01')
    expect(show(f, 'CBA.AX')).toBe('')
  })
  it('a stock page keeps its section after the last widget is removed, so it can be undone', () => {
    const f = removeWidget(file(samples.good), 'wres001', { by: 'app', now: '2026-12-26T01:00:00Z', id: 'c1' })
    expect(show(f, 'BHP.AX')).toContain('History')
  })
  it('the empty Portfolio page says how to get one; the friend’s Dashboard has no section', () => {
    expect(show(EMPTY)).toContain('No widgets here')
    h.pinned = false
    expect(show(file(samples.good))).toBe('')
  })
})

describe('risk widgets', () => {
  const risk = (measure: string) => ({ ...samples.good[0], id: `wr-${measure}`, kind: 'risk', title: measure, settings: { measure, symbol: 'PORTFOLIO' } })
  it('each has its one-line meaning, and an empty portfolio says so', () => {
    const html = show(file(['volatility', 'drawdown', 'var', 'stress', 'together'].map(risk)))
    expect(html.match(/\[NO DATA: no holdings yet\]/g)).toHaveLength(5)
    for (const words of ['bumpier ride', 'worst moment', '1 trading day in 20', 'three past crashes', 'rise and fall as one']) expect(html).toContain(words)
    expect(html.match(/Research only\. Not financial advice\./g)).toHaveLength(5)
  })
})
