// TradingView Lightweight Charts v5 wrapper in the Jarvis tokens. Created once per mount,
// data swapped with setData when the range changes, removed on unmount. Times are UTC
// seconds in the data and shown in Perth time.
import {
  ColorType,
  createChart,
  createSeriesMarkers,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type ISeriesMarkersPluginApi,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts'
import { useEffect, useRef, useState } from 'react'
import { pointAt } from './hover'
import { canvasSizes, isBlurry, whenSettled } from './sharp'

export interface Line {
  id: string
  label: string
  color: string
  /** value = % change (drawn); price = the real price/value at that moment (shown on hover) */
  data: { time: number; value: number; price?: number }[]
  /** currency of `price` (none for index levels) */
  ccy?: string
  width?: 1 | 2 | 3 | 4
  muted?: boolean
}

const perth = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Perth', ...opts })
const fTime = perth({ hour: 'numeric', minute: '2-digit', hour12: true })
const fDay = perth({ day: 'numeric', month: 'short' })
const fMonth = perth({ month: 'short', year: '2-digit' })
const fYear = perth({ year: 'numeric' })
const fDayFull = perth({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const fFull = perth({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })

const toDate = (t: Time) => new Date((t as number) * 1000)

export function Chart({
  lines,
  mode,
  volume,
  height = 320,
  intraday = false,
  onPick,
  endLabels = true,
  markers,
  onHover,
}: {
  lines: Line[]
  /** 'percent' = every line already in % change; 'price' = raw prices */
  mode: 'percent' | 'price' | 'ratio'
  volume?: { time: number; value: number; up: boolean }[]
  height?: number | '100%'
  intraday?: boolean
  onPick?: (id: string) => void
  /** ticker label beside each line's last value (off in small charts, where the legend shows it) */
  endLabels?: boolean
  /** small marks on a line (e.g. news about that ticker), snapped to the line's nearest earlier point */
  markers?: Record<string, { time: number; text: string }[]>
  /** the time (UTC seconds) under the crosshair, or null when it leaves the chart */
  onHover?: (time: number | null) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(false)
  const chart = useRef<IChartApi | null>(null)
  const series = useRef(new Map<string, ISeriesApi<'Line'>>())
  const vol = useRef<ISeriesApi<'Histogram'> | null>(null)
  const marks = useRef(new Map<string, ISeriesMarkersPluginApi<Time>>())
  const fitted = useRef('')
  const zoomed = useRef(false) // Zoom is on: keep your view when prices refresh
  const zero = useRef<{ s: ISeriesApi<'Line'>; line: IPriceLine } | null>(null)
  const guides = useRef(new Map<string, IPriceLine>()) // one gray guide per line, at that line's level under the cursor
  const labels = useRef(new Map<string, string>())
  const cur = useRef({ lines, intraday }) // latest data for the crosshair handler
  useEffect(() => {
    cur.current = { lines, intraday }
  }, [lines, intraday])
  const hover = useRef(onHover)
  useEffect(() => {
    hover.current = onHover
  }, [onHover])

  useEffect(() => {
    const el = box.current!
    const c = createChart(el, {
      autoSize: true,
      // off until Zoom is pressed: by default the chart takes the wheel and the finger, so the page stops scrolling
      handleScroll: false,
      handleScale: false,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: '#b4c9d2', fontFamily: "'IBM Plex Mono', ui-monospace, monospace", fontSize: 12, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: 'rgba(147,173,184,0.12)' } },
      // the top margin keeps lines clear of the Zoom button
      rightPriceScale: { borderColor: '#12303d', scaleMargins: { top: typeof height === 'number' ? Math.max(0.08, 32 / height) : 0.16, bottom: 0.08 } },
      timeScale: { borderColor: '#12303d', rightOffset: 4, fixLeftEdge: true, fixRightEdge: true, lockVisibleTimeRangeOnResize: true },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: '#4d6a77', labelBackgroundColor: '#12303d' }, horzLine: { visible: false, labelVisible: false } },
      localization: { locale: 'en-AU', timeFormatter: (t: Time) => fFull.format(toDate(t)) },
    })
    chart.current = c
    const move = (p: MouseEventParams<Time>) => {
      const t = p.time === undefined || !p.point ? null : (p.time as number)
      hover.current?.(t)
      // a gray guide on every line at its own value at the hovered time (not at the cursor's height);
      // a line with no point at that time gets none (never filled from a neighbour)
      for (const [id, s] of series.current) {
        const line = cur.current.lines.find((l) => l.id === id)
        const d = t === null || !line ? undefined : pointAt(line.data, t, cur.current.intraday)
        const g = guides.current.get(id)
        if (d?.value === undefined) {
          if (g) {
            s.removePriceLine(g)
            guides.current.delete(id)
          }
        } else if (g) g.applyOptions({ price: d.value })
        else
          guides.current.set(id, s.createPriceLine({ price: d.value, color: '#8A8B99', lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, axisLabelColor: '#3A3C4E', axisLabelTextColor: '#E6E6EE', title: labels.current.get(id) ?? '' }))
      }
    }
    c.subscribeCrosshairMove(move)
    const s = series.current
    return () => {
      zero.current = null
      c.unsubscribeCrosshairMove(move)
      c.remove()
      guides.current.clear()
      labels.current.clear()
      chart.current = null
      s.clear()
      vol.current = null
    }
  }, [])

  const toggleZoom = () => {
    const on = !zoom
    setZoom(on)
    zoomed.current = on
    chart.current?.applyOptions({ handleScroll: on, handleScale: on })
    if (!on) chart.current?.timeScale().fitContent()
  }

  // axis labels: times for intraday, days/months/years otherwise
  useEffect(() => {
    chart.current?.applyOptions({
      // daily bars are stamped at an exchange's open, so show the date only, never a misleading clock time
      localization: { timeFormatter: (t: Time) => (intraday ? fFull : fDayFull).format(toDate(t)) },
      timeScale: {
        timeVisible: intraday,
        tickMarkFormatter: (t: Time, type: number) => {
          const d = toDate(t)
          if (type === 0) return fYear.format(d)
          if (type === 1) return fMonth.format(d)
          if (type === 2) return fDay.format(d)
          return fTime.format(d).replace(/\s/g, '').toLowerCase()
        },
      },
    })
  }, [intraday])

  useEffect(() => {
    const c = chart.current
    if (!c) return
    const fmt =
      mode === 'percent'
        ? (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)}%`
        : mode === 'ratio'
          ? (v: number) => `${v.toFixed(1)}×`
          : (v: number) => v.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 4 : 2 })
    const live = new Set(lines.map((l) => l.id))
    for (const [id, s] of series.current)
      if (!live.has(id)) {
        c.removeSeries(s)
        series.current.delete(id)
        marks.current.delete(id)
        guides.current.delete(id)
      }
    for (const l of lines) {
      let s = series.current.get(l.id)
      labels.current.set(l.id, l.label)
      const opts = {
        color: l.color,
        lineWidth: l.width ?? 2,
        title: endLabels ? l.label : '', // the label at the line's end, in its colour
        priceLineVisible: false,
        // small charts: the legend above lists every value; stacked axis tags overlapped and clipped
        lastValueVisible: endLabels,
        crosshairMarkerRadius: 4,
        priceFormat: { type: 'custom' as const, formatter: fmt, minMove: 0.01 },
      }
      if (!s) {
        s = c.addSeries(LineSeries, opts)
        series.current.set(l.id, s)
      } else s.applyOptions(opts)
      s.setData(l.data.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })))
    }
    if (volume?.length) {
      if (!vol.current) {
        vol.current = c.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceLineVisible: false, lastValueVisible: false }, 1)
        c.panes()[1]?.setHeight(70)
      }
      vol.current.setData(volume.map((v) => ({ time: v.time as UTCTimestamp, value: v.value, color: v.up ? 'rgba(43,182,115,0.45)' : 'rgba(229,72,77,0.45)' })))
    } else if (vol.current) {
      c.removeSeries(vol.current)
      vol.current = null
    }
    // the 0% line (where everything started) reads stronger than the grid
    const base = mode === 'percent' && lines[0] ? series.current.get(lines[0].id) : undefined
    if (zero.current?.s !== base) {
      if (zero.current && [...series.current.values()].includes(zero.current.s)) zero.current.s.removePriceLine(zero.current.line)
      zero.current = base ? { s: base, line: base.createPriceLine({ price: 0, color: 'rgba(180,201,210,0.45)', lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: false, title: '' }) } : null
    }
    // fit to the data only when the set of lines changes (a new range), so a 60 s price poll keeps your zoom
    const key = lines.map((l) => `${l.id}:${l.data[0]?.time ?? ''}`).join('|')
    if (key !== fitted.current) {
      c.timeScale().fitContent()
      fitted.current = key
    }
  }, [lines, mode, volume, endLabels])

  // after an opening animation: redraw at full resolution and show the whole range again (see sharp.ts)
  useEffect(() => {
    const el = box.current!
    let raf = 0
    const restore = () => {
      el.style.width = ''
      el.style.height = ''
    }
    const stop = whenSettled(el, () => {
      const fit = () => void (!zoomed.current && chart.current?.timeScale().fitContent())
      if (!isBlurry(canvasSizes(el), window.devicePixelRatio)) return fit()
      // the library measures again only when the size changes: 2px smaller for one frame, then back
      el.style.width = 'calc(100% - 2px)'
      el.style.height = 'calc(100% - 2px)'
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(() => {
          restore()
          raf = requestAnimationFrame(fit)
        })
      })
    })
    return () => {
      stop()
      cancelAnimationFrame(raf)
      restore()
    }
  }, [lines, height])

  useEffect(() => {
    for (const l of lines) {
      const s = series.current.get(l.id)
      if (!s) continue
      const want = markers?.[l.id] ?? []
      const times = l.data.map((p) => p.time)
      const placed = new Map<number, string[]>()
      for (const m of want) {
        // a marker must sit on an existing point: the last one at or before the news time
        let t: number | null = null
        for (const x of times) if (x <= m.time) t = x
        if (t === null) continue
        placed.set(t, [...(placed.get(t) ?? []), m.text])
      }
      const list = [...placed.entries()].sort((a, b) => a[0] - b[0]).map(([t, txt]) => ({ time: t as UTCTimestamp, position: 'aboveBar' as const, shape: 'circle' as const, color: l.color, size: 0.6, text: txt.length > 1 ? `${txt.length} news` : 'news' }))
      let api = marks.current.get(l.id)
      if (!api && list.length) {
        api = createSeriesMarkers(s, list)
        marks.current.set(l.id, api)
      } else api?.setMarkers(list)
    }
  }, [lines, markers])

  // click near a line selects it (phase 5 will filter finance news by it)
  useEffect(() => {
    const c = chart.current
    if (!c || !onPick) return
    const h = (p: { point?: { x: number; y: number }; time?: Time }) => {
      if (!p.point || p.time === undefined) return
      let best: [string, number] | null = null
      for (const [id, s] of series.current) {
        const d = s.data().find((x) => x.time === p.time) as { value?: number } | undefined
        if (d?.value === undefined) continue
        const y = s.priceToCoordinate(d.value)
        if (y === null) continue
        const dist = Math.abs(y - p.point.y)
        if (!best || dist < best[1]) best = [id, dist]
      }
      if (best && best[1] < 24) onPick(best[0])
    }
    c.subscribeClick(h)
    return () => c.unsubscribeClick(h)
  }, [onPick])

  return (
    <div className={`relative w-full rounded-md ${zoom ? 'ring-1 ring-arc/50' : ''}`} style={{ height }}>
      <div ref={box} className="h-full w-full" role="img" aria-label={`Chart: ${lines.map((l) => l.label).join(', ')}`} />
      {lines.length > 0 && (
        <button type="button" onClick={toggleZoom} aria-pressed={zoom} title={zoom ? 'Back to the full chart, and normal scrolling' : 'Zoom with scroll or pinch, drag to move'}
          className={`absolute top-1 left-1 z-10 rounded-full border px-2.5 py-0.5 text-[11px] pointer-coarse:after:absolute pointer-coarse:after:-inset-2.5 pointer-coarse:after:content-[''] ${zoom ? 'border-arc bg-arc font-semibold text-[#021016]' : 'border-rule-2 bg-night/80 text-mute hover:text-ink'}`}>
          {zoom ? 'Done' : 'Zoom'}
        </button>
      )}
    </div>
  )
}
