// A chart that changes stock in place: the price line keeps its own pane and the volume bars stay under it.
// No browser here, so the chart library is a stand-in that does what the real one (5.2) does with panes:
// removing a pane's last series removes the pane (the ones below move up) unless it is told to keep it.
import { expect, it, vi } from 'vitest'

const h = vi.hoisted(() => {
  type Pane = { keep: boolean; series: { type: string; id: string }[] }
  const panes: Pane[] = [{ keep: false, series: [] }]
  const chart = {
    panes: () => panes.map((p) => ({ setHeight() {}, setPreserveEmptyPane: (v: boolean) => { p.keep = v } })),
    addSeries(type: string, opts: { title?: string }, at = 0) {
      while (panes.length <= at) panes.push({ keep: false, series: [] })
      const s = { type, id: opts.title ?? '', setData() {}, applyOptions() {} }
      panes[at].series.push(s)
      return s
    },
    removeSeries(s: { type: string; id: string }) {
      const i = panes.findIndex((p) => p.series.includes(s))
      panes[i].series.splice(panes[i].series.indexOf(s), 1)
      if (!panes[i].series.length && !panes[i].keep && panes.length > 1) panes.splice(i, 1)
    },
    applyOptions() {},
    priceScale: () => ({ applyOptions() {} }),
    timeScale: () => ({ fitContent() {}, subscribeSizeChange() {} }),
    subscribeCrosshairMove() {},
  }
  // just enough of React to run the component's effects again with new props
  const refs: { current: unknown }[] = []
  const deps: unknown[][] = []
  const at = { ref: 0, effect: 0 }
  return { panes, chart, refs, deps, at }
})
vi.mock('react', () => ({
  useRef: (v: unknown) => (h.refs[h.at.ref++] ??= { current: v }),
  useState: (v: unknown) => [v, () => {}],
  useEffect: (run: () => void, d: unknown[]) => {
    const i = h.at.effect++
    const old = h.deps[i]
    h.deps[i] = d
    if (!old || d.some((x, k) => x !== old[k])) run()
  },
}))
vi.mock('lightweight-charts', () => ({ createChart: () => h.chart, createSeriesMarkers: () => ({}), HistogramSeries: 'Histogram', LineSeries: 'Line', ColorType: {}, CrosshairMode: {}, LineStyle: {} }))
const { Chart } = await import('./Chart')

function show(symbol: string, price: number) {
  h.at.ref = h.at.effect = 0
  Chart({ mode: 'price', lines: [{ id: symbol, label: symbol, color: '#fff', data: [{ time: 100, value: price }] }], volume: [{ time: 100, value: 5_000_000, up: true }] })
}

it('switching between two loaded stocks keeps the price on top and the volume bars below', () => {
  const layout = () => h.panes.map((p) => p.series.map((s) => `${s.type} ${s.id}`.trim()))
  show('AAA', 10)
  expect(layout()).toEqual([['Line AAA'], ['Histogram']])
  for (const s of ['BBB', 'AAA', 'BBB']) {
    show(s, 20)
    expect(layout()).toEqual([[`Line ${s}`], ['Histogram']])
  }
})
