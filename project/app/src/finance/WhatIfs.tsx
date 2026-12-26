// The what-if fan on a stock page: 10,000 made-up price paths (maths.ts), with what they assume printed on it.
// A range of what-ifs, never a forecast. Nothing is fetched or worked out until the box is nearly on screen, and the
// sums run in a worker, so the page stays quick on a phone.
import { useEffect, useMemo, useRef, useState } from 'react'
import { FEATURES } from '../edition'
import { useApi } from '../lib/live'
import { ccySymbol, displayTicker, pct, price, type FxDay } from '../lib/market'
import { mainCurrency, RUNS, SEED, whatIfs, type HistoryAnswer, type Way, type WhatIfs as Result } from './maths'
import { Box, Head, NoData, StalePill } from './ui'
import type { Done, Job } from './whatIfs.worker'

const dayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const yearsWord = (n: number) => (n === 1 ? '1 year' : `${n} years`)

// ---------- the sums, off the page ----------
let worker: Worker | null = null
let lastId = 0
const waiting = new Map<number, { args: Job['args']; done: (r: Done['result']) => void }>()
function runHere(id: number) {
  const job = waiting.get(id)
  waiting.delete(id)
  if (job) job.done(whatIfs(...job.args))
}
function ask(args: Job['args'], done: (r: Done['result']) => void): () => void {
  const id = ++lastId
  waiting.set(id, { args, done })
  try {
    if (!worker) {
      worker = new Worker(new URL('./whatIfs.worker.ts', import.meta.url), { type: 'module' })
      worker.onmessage = (e: MessageEvent<Done>) => {
        waiting.get(e.data.id)?.done(e.data.result)
        waiting.delete(e.data.id)
      }
      // it could not start: do the sums on the page, and try a new one next time
      worker.onerror = () => {
        worker = null
        for (const k of [...waiting.keys()]) runHere(k)
      }
    }
    worker.postMessage({ id, args } satisfies Job)
  } catch {
    window.setTimeout(() => runHere(id), 0)
  }
  return () => void waiting.delete(id)
}

/** True once the element is nearly on screen. */
function useNear(ref: React.RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false)
  useEffect(() => {
    if (near || !ref.current) return
    const seen = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setNear(true), { rootMargin: '400px' })
    seen.observe(ref.current)
    return () => seen.disconnect()
  }, [near, ref])
  return near
}

// ---------- the picture ----------

/** Round prices for the scale. The scale is by ratio (each step up is the same % move), so a wide fan gets steps like 1, 2, 5, 10. */
export function priceTicks(lo: number, hi: number): number[] {
  if (!(hi > lo) || !(lo > 0)) return [lo]
  if (hi / lo > 6) {
    const within = (ms: number[]) => {
      const all: number[] = []
      for (let e = Math.floor(Math.log10(lo)); e <= Math.log10(hi); e++) for (const m of ms) all.push(+(m * 10 ** e).toPrecision(12))
      return all.filter((x) => x >= lo && x <= hi)
    }
    const few = within([1, 2, 5])
    const inside = few.length < 4 ? within([1, 1.5, 2, 3, 5, 7]) : few
    return inside.length > 6 ? inside.filter((_, i) => i % Math.ceil(inside.length / 6) === 0) : inside
  }
  const rough = (hi - lo) / 5
  const unit = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * unit).find((s) => s >= rough) ?? 10 * unit
  const out: number[] = []
  for (let k = Math.ceil(lo / step); k * step <= hi; k++) out.push(+(k * step).toPrecision(12))
  return out
}

export function FanPicture({ r }: { r: Result }) {
  const g = useMemo(() => {
    const all = [...r.past.map((d) => d.price), ...r.bands[0], ...r.bands[4]]
    const [min, max] = [Math.min(...all), Math.max(...all)]
    const pad = Math.max(0.01, Math.log(max / min) * 0.04)
    const [lo, hi] = [Math.log(min) - pad, Math.log(max) + pad]
    const back = r.past.length - 1
    const days = back + r.at.at(-1)!
    const x = (d: number) => ((back + d) / days) * 100
    const y = (p: number) => ((hi - Math.log(p)) / (hi - lo)) * 100
    const line = (ps: [number, number][]) => ps.map(([d, p]) => `${x(d).toFixed(2)},${y(p).toFixed(2)}`).join(' ')
    const row = (i: number) => r.at.map((d, k): [number, number] => [d, r.bands[i][k]])
    return {
      now: x(0),
      start: y(r.start.price),
      past: line(r.past.map((d, i) => [i - back, d.price])),
      wide: line([...row(4), ...row(0).reverse()]),
      half: line([...row(3), ...row(1).reverse()]),
      middle: line(row(2)),
      ticks: priceTicks(Math.exp(lo), Math.exp(hi)).map((p) => ({ p, y: y(p) })).filter((t) => t.y > 3 && t.y < 97),
    }
  }, [r])
  const tick = (p: number) => `${ccySymbol(r.currency)}${p.toLocaleString('en-AU', { maximumFractionDigits: p < 1 ? 4 : 2 })}`
  const gutter = { marginRight: Math.max(4, ...g.ticks.map((t) => tick(t.p).length)) * 6.4 + 8 }
  const end = r.bands.map((b) => price(b.at(-1)!, r.currency))
  return (
    <div className="px-3 pt-3">
      <div className="relative h-[230px] sm:h-[270px]" style={gutter} role="img"
        aria-label={`Fan of what-ifs from ${price(r.start.price, r.currency)}: after ${yearsWord(r.years)}, 9 in 10 ended between ${end[0]} and ${end[4]}, the middle one at ${end[2]}`}>
        <svg aria-hidden className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none">
          {g.ticks.map((t) => <line key={t.p} x1="0" x2="100" y1={t.y} y2={t.y} className="stroke-rule" strokeOpacity="0.7" vectorEffect="non-scaling-stroke" />)}
          <polygon points={g.wide} className="fill-arc/20" />
          <polygon points={g.half} className="fill-arc/35" />
          <line x1={g.now} x2="100" y1={g.start} y2={g.start} className="stroke-mute" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
          <line x1={g.now} x2={g.now} y1="0" y2="100" className="stroke-rule-2" vectorEffect="non-scaling-stroke" />
          <polyline points={g.middle} fill="none" className="stroke-ice" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          <polyline points={g.past} fill="none" className="stroke-mute" strokeWidth="1.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        </svg>
        {g.ticks.map((t) => <span key={t.p} aria-hidden className="num absolute left-full ml-2 -translate-y-1/2 text-[10.5px] leading-none whitespace-nowrap text-faint" style={{ top: `${t.y}%` }}>{tick(t.p)}</span>)}
        <span aria-hidden className="absolute top-0 -translate-x-full pr-1.5 text-[10.5px] text-mute" style={{ left: `${g.now}%` }}>real past</span>
        <span aria-hidden className="absolute top-0 pl-1.5 text-[10.5px] text-arc-hot" style={{ left: `${g.now}%` }}>what-ifs</span>
      </div>
      <div aria-hidden className="relative mt-1 h-4 text-[10.5px] text-faint" style={gutter}>
        <span className="absolute left-0">{dayOf(r.past[0].date).replace(/^\d+ /, '')}</span>
        <span className="absolute -translate-x-1/2" style={{ left: `${g.now}%` }}>{dayOf(r.start.date).replace(/ \d+$/, '')}</span>
        <span className="absolute right-0">+{yearsWord(r.years)}</span>
      </div>
    </div>
  )
}

// top to bottom like the picture; `i` = the row of LEVELS
const ROWS = [
  { i: 4, text: '1 in 20 ended above', key: 'h-2.5 bg-arc/20' },
  { i: 3, text: '1 in 4 ended above', key: 'h-2.5 bg-arc/45' },
  { i: 2, text: 'The middle one', key: 'h-0.5 bg-ice' },
  { i: 1, text: '1 in 4 ended below', key: 'h-2.5 bg-arc/45' },
  { i: 0, text: '1 in 20 ended below', key: 'h-2.5 bg-arc/20' },
]

export function Readout({ r }: { r: Result }) {
  const yearly = pct(r.growth * 100, 0)
  const swings = `±${Math.round(r.swings * 100)}%`
  return (
    <div className="min-w-0 px-3 pt-2 pb-3">
      <p className="m-0 pb-1 text-[12px] text-mute">After {yearsWord(r.years)}, of {RUNS.toLocaleString('en-AU')} what-ifs</p>
      <table className="num w-full border-collapse text-[12.5px]" aria-label={`Where the what-ifs ended after ${yearsWord(r.years)}`}>
        <tbody>
          {ROWS.map(({ i, text, key }) => {
            const p = r.bands[i].at(-1)!
            return (
              <tr key={i} className="border-b border-rule/50">
                <th scope="row" className="py-1 text-left font-sans font-normal text-mute"><span aria-hidden className={`mr-2 inline-block w-3 rounded-[2px] align-middle ${key}`} />{text}</th>
                <td className="px-2 text-right text-ink">{price(p, r.currency)}</td>
                <td className="w-[4.5rem] text-right text-mute">{pct((p / r.start.price - 1) * 100, 0)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="m-0 mt-2 text-[12.5px] text-ink">{Math.round(r.below * 100)} in 100 ended below the start, {price(r.start.price, r.currency)}.</p>
      <div className="mt-2 space-y-1 text-[11.5px] leading-[16px] text-mute">
        <p className="m-0">
          <b className="font-semibold text-ink">Assumes</b>{' '}
          {r.way === 'smooth'
            ? `every day is a random step, with the growth (${yearly} a year) and swings (${swings} a year) of its real past. Sudden crashes are rarer here than in real life.`
            : `the future is made of random 21-day stretches of its real past, crashes included. That past moved ${yearly} a year, with swings of ${swings} a year.`}
          {' '}If the past was unusually good or bad, so is this fan.
        </p>
        <p className="m-0">
          Past used: {dayOf(r.from)} to {dayOf(r.start.date)} ({r.moves.toLocaleString('en-AU')} daily moves{r.perYear === 365 ? '; it trades every day, so a year is 365 of them' : ''}).
          {' '}Dividends count as put back in; fees and tax are left out.
        </p>
      </div>
    </div>
  )
}

const WAYS: { id: Way; label: string; hint: string }[] = [
  { id: 'smooth', label: 'Smooth', hint: 'Random steps with its average growth and swings' },
  { id: 'replay', label: 'Replay the past', hint: 'Random stretches of its real past, crashes included' },
]

function Choice<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { id: T; label: string; hint?: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex items-center gap-0.5" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.id} role="radio" aria-checked={value === o.id} title={o.hint} onClick={() => onChange(o.id)}
          className={`rounded-[5px] px-1.5 py-0.5 text-[11.5px] whitespace-nowrap pointer-coarse:min-h-10 pointer-coarse:px-2.5 ${value === o.id ? 'bg-arc/15 text-arc-hot' : 'text-mute hover:text-ink'}`}>{o.label}</button>
      ))}
    </div>
  )
}

/** On with "My widgets" (FEATURES.pinned): the friend's Dashboard gets both in step J16. */
export function WhatIfs({ symbol }: { symbol: string }) {
  return FEATURES.pinned ? <WhatIfsBox symbol={symbol} /> : null
}

function WhatIfsBox({ symbol }: { symbol: string }) {
  const box = useRef<HTMLDivElement>(null)
  const near = useNear(box)
  const [way, setWay] = useState<Way>('smooth')
  const [years, setYears] = useState(1)
  const [inAud, setInAud] = useState(false)
  const h = useApi<HistoryAnswer>(near ? `/api/history?s=${encodeURIComponent(symbol)}` : null, 60 * 60_000)
  const own = h.data?.currency ? mainCurrency(h.data.currency).code : null
  const foreign = own !== null && own !== 'AUD'
  const aud = inAud && foreign
  // from a week early, so the first close has a rate even after a weekend
  const from = aud && h.data?.days.length ? new Date(Date.parse(h.data.days[0][0]) - 7 * 86_400_000).toISOString().slice(0, 10) : null
  const fx = useApi<{ rates: FxDay[]; source: string }>(from ? `/api/fxseries?base=${own}&to=AUD&from=${from}` : null, 60 * 60_000)
  const rates = aud ? fx.data?.rates ?? null : null

  const [out, setOut] = useState<Done['result'] | null>(null)
  useEffect(() => {
    if (!h.data || (aud && !rates)) return
    return ask([h.data, { way, years, fx: rates }], setOut)
  }, [h.data, way, years, aud, rates])

  const failed = (!h.data && h.error) || (aud && !rates && fx.error ? `exchange rates: ${fx.error}` : null) || (out && 'why' in out ? out.why : null)
  const r = !failed && out && !('why' in out) ? out : null
  // the old fan stays, dimmed, for the moment the new one takes
  const busy = !!r && (r.way !== way || r.years !== years || (foreign && (r.currency === 'AUD') !== aud))
  return (
    <div ref={box}>
      <Box label="What-if fan">
        <Head title={`What-if fan · ${displayTicker(symbol)}`}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:ml-auto">
            <Choice label="How the paths are made" value={way} onChange={setWay} options={WAYS} />
            <Choice label="How far ahead" value={years} onChange={setYears} options={[{ id: 1, label: '1 year' }, { id: 5, label: '5 years' }]} />
            {foreign && <Choice label="Currency" value={aud ? 'AUD' : own} onChange={(c) => setInAud(c === 'AUD')} options={[{ id: own, label: ccySymbol(own).trim() }, { id: 'AUD', label: 'A$' }]} />}
          </div>
        </Head>
        <p className="m-0 border-b border-rule/60 px-3 py-2 text-[12.5px] text-ink">A range of what-ifs, <b className="font-semibold">not a forecast</b>. Nobody knows which path, if any, will happen.</p>
        {failed ? <div className="px-3 py-6"><NoData reason={failed} /></div> : r ? (
          <div className={`transition-opacity lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] ${busy ? 'opacity-50' : ''}`} aria-busy={busy}>
            <FanPicture r={r} />
            <Readout r={r} />
          </div>
        ) : <div className="grid h-[540px] place-items-center lg:h-[300px]" aria-label="Working out the what-ifs"><span className="ghost h-3 w-40" /></div>}
        <div className="space-y-0.5 border-t border-rule/60 px-3 py-2 text-[10.5px] leading-[15px] text-faint">
          <p className="m-0 flex flex-wrap items-center gap-x-2">
            <span>{h.data?.source ?? 'Yahoo Finance daily closes'}{r ? `, to ${dayOf(r.start.date)}` : ''}{aud && fx.data ? ` · ${fx.data.source}` : ''}</span>
            {h.stale && h.at && <StalePill at={h.at} />}
          </p>
          {r && (
            <p className="m-0">
              {foreign && (r.currency === 'AUD' ? 'In A$ at each day’s rate, so past currency moves are part of the fan. ' : `In ${ccySymbol(r.currency).trim()}: moves against the A$ are not included. `)}
              {r.pauses > 0 && `Trading stopped for over 10 days ${r.pauses === 1 ? 'once' : `${r.pauses} times`}; each time counts as one day’s move. `}
              Equal steps on the price scale are equal % moves. Same picture every time (seed {SEED}) until there is a new daily close.
            </p>
          )}
          <p className="m-0">Research only. Not financial advice.</p>
        </div>
      </Box>
    </div>
  )
}
