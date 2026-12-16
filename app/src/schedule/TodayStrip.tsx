import { useEffect, useMemo, useRef, useState } from 'react'
import { addDays, clock12Perth, prettyTime, timeRange, todayPerth } from '../lib/dates'
import { blocksOn, currentBlock, expandRepeats, hmToMin, iso, ms, nextBlock, wall, type Block } from '../lib/schedule'
import { DEFAULT_SCHED_HOURS, useStore, type SchedHours } from '../lib/store'
import { catColor } from './parts'
import './blocks.css'

const PAD_T = 8 // room above the first hour label (it sits 7px above its line)
const PAD_B = 18 // room below the last hour label

/** Settings → Schedule "Hours shown" in minutes from midnight (default the whole day, 00:00–24:00). */
function range(h: SchedHours = DEFAULT_SCHED_HOURS): { START: number; END: number } {
  const a = hmToMin(h.start)
  const z = h.end === '24:00' ? 1440 : hmToMin(h.end)
  return z > a ? { START: a, END: z } : { START: 0, END: 1440 }
}

/** Saved blocks with repeats expanded, yesterday to tomorrow (enough for now/next and today). */
function useTodayBlocks(): Block[] {
  const blocks = useStore((s) => s.blocks)
  const today = todayPerth()
  return useMemo(() => expandRepeats(blocks, iso(addDays(today, -1), '00:00'), iso(addDays(today, 2), '00:00')), [blocks, today])
}

function useNow() {
  const [t, setT] = useState(Date.now())
  useEffect(() => {
    const i = window.setInterval(() => setT(Date.now()), 30000)
    return () => window.clearInterval(i)
  }, [])
  return t
}

/** "Now: Study until 17:30" — names the current block even when it sits outside 06:00–23:00. */
function NowLine({ t }: { t: number }) {
  const blocks = useTodayBlocks()
  const cats = useStore((s) => s.schedCats)
  const cur = currentBlock(blocks, t)
  const nxt = nextBlock(blocks.filter((b) => b.source !== 'routine' || b.category !== 'Rest'), t)
  return (
    <div className="grid gap-0.5 text-[12.5px]" aria-live="polite">
      {cur ? (
        <p className="m-0 flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: catColor(cats, cur) }} aria-hidden />
          <span className="text-ink">{cur.title}</span>
          <span className="num text-mute">until {prettyTime(wall(cur.end).hm)}</span>
        </p>
      ) : (
        <p className="m-0 text-mute">Free right now</p>
      )}
      {nxt && wall(nxt.start).date === wall(t).date && (
        <p className="num m-0 text-[11.5px] text-faint">
          Next {prettyTime(wall(nxt.start).hm)} {nxt.title}
        </p>
      )}
    </div>
  )
}

/** Home right rail: today (06:00–24:00 by default) with blocks, red now-line, auto-scrolled to now. */
export function TodayStrip({ big = false }: { big?: boolean }) {
  const t = useNow()
  const blocks = useTodayBlocks()
  const cats = useStore((s) => s.schedCats)
  const pins = useStore((s) => s.pins)
  const { START, END } = range(useStore((s) => s.schedHours))
  const ref = useRef<HTMLDivElement>(null)
  // the hours fill the panel: size each hour from the panel's height (never below a readable minimum)
  const minPx = big ? 40 : 26
  const [fitPx, setFitPx] = useState<number | null>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => {
      const px = (el.clientHeight - PAD_T - PAD_B) / ((END - START) / 60)
      setFitPx((old) => (px > 0 && (old === null || Math.abs(old - px) > 0.5) ? px : old))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [START, END])
  const hourPx = Math.max(minPx, fitPx ?? (big ? 64 : 48))
  const today = todayPerth()
  const nowMin = wall(t).min
  const inDay = nowMin >= START && nowMin <= END
  const y = (min: number) => ((Math.min(Math.max(min, START), END) - START) / 60) * hourPx
  const dayStart = ms(iso(today, '00:00'))
  const items = blocksOn(blocks, today).map((b) => {
    const s = Math.max(0, (ms(b.start) - dayStart) / 60000)
    const e = Math.min(1440, (ms(b.end) - dayStart) / 60000)
    return { b, s, e }
  }).filter((x) => x.e > START && x.s < END)
  const cur = currentBlock(blocks, t)

  useEffect(() => {
    if (ref.current && inDay) ref.current.scrollTop = Math.max(0, y(nowMin) - ref.current.clientHeight / 3)
  }, []) // once

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <NowLine t={t} />
      <div ref={ref} className="scroll-quiet relative min-h-0 flex-1 overflow-y-auto">
        {/* PAD_T keeps the first hour's label from being clipped; PAD_B holds the last row, so nothing scrolls */}
        <div className="relative" style={{ height: ((END - START) / 60) * hourPx + PAD_B, marginTop: PAD_T }}>
          {Array.from({ length: (END - START) / 60 + 1 }, (_, i) => START / 60 + i).filter((h) => Number.isInteger(h)).map((h) => (
            <div key={h} className="absolute inset-x-0 flex items-start gap-2" style={{ top: (h * 60 - START) / 60 * hourPx }}>
              <span className={`num w-12 shrink-0 -translate-y-[7px] text-right text-[10.5px] text-faint ${inDay && Math.abs(nowMin - h * 60) < 14 ? 'invisible' : ''}`}>
                {prettyTime(`${h}:00`)}
              </span>
              <span className="h-px flex-1 bg-rule" />
            </div>
          ))}
          {items.map(({ b, s, e }) => {
            const routine = b.source === 'routine'
            const live = cur?.id === b.id
            const icons = (b.pins ?? []).map((p) => pins.find((x) => x.id === p)?.icon ?? '').join('')
            return (
              <div
                key={b.id}
                className={`jb absolute right-0 left-14 ${routine ? 'routine' : ''} ${live ? 'selected' : ''}`}
                style={{ position: 'absolute', top: y(s) + 1, height: Math.max(10, y(e) - y(s) - 2), ['--c' as string]: catColor(cats, b) }}
                title={`${b.title} ${timeRange(wall(b.start).hm, wall(b.end).hm)}`}
              >
                <div className="jb-in">
                  <div className="jb-title">{b.title}{icons && <span className="jb-pins">{icons}</span>}</div>
                  <div className="jb-time">{timeRange(wall(b.start).hm, wall(b.end).hm)}</div>
                </div>
              </div>
            )
          })}
          {inDay && (
            <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: y(nowMin), transition: 'top 1s linear' }} aria-label={`Now, ${clock12Perth()}`}>
              <span className="num w-12 shrink-0 -translate-y-px pr-0.5 text-right text-[10.5px] font-medium text-down">{clock12Perth()}</span>
              <span className="ml-2 h-2 w-2 -translate-x-1 rounded-full bg-down shadow-[0_0_10px_#E5484D]" />
              <span className="h-[1.5px] flex-1 -translate-x-1 bg-down/90" />
            </div>
          )}
        </div>
      </div>
      {!items.some((x) => x.b.source !== 'routine') && (
        <p className="subtitle m-0 text-[13.5px]">Nothing of your own planned today. Open Schedule and drag to add a block.</p>
      )}
    </div>
  )
}

/** Phone/tablet: the Now strip that leads the page. */
export function NowStrip() {
  const t = useNow()
  const blocks = useTodayBlocks()
  const { START, END } = range(useStore((s) => s.schedHours))
  const cats = useStore((s) => s.schedCats)
  const today = todayPerth()
  const dayStart = ms(iso(today, '00:00'))
  const pct = (min: number) => (Math.min(Math.max(min, START), END) - START) / (END - START) * 100
  const items = blocksOn(blocks, today).filter((b) => !(b.source === 'routine' && b.category === 'Rest'))
  // the rest of today as a readable list (the bar above only shows the shape of the day)
  const ahead = items
    .filter((b) => ms(b.end) > t && !(b.source === 'routine' && items.some((o) => o.source !== 'routine' && ms(o.start) < ms(b.end) && ms(o.end) > ms(b.start))))
    .sort((a, b) => ms(a.start) - ms(b.start))
  const MAX = 5
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <NowLine t={t} />
        <span className="num text-[13px] text-ink">{clock12Perth()}</span>
      </div>
      <div className="relative h-7" aria-hidden>
        <div className="absolute inset-x-0 top-1/2 h-px bg-rule" />
        {items.map((b) => {
          const s = (ms(b.start) - dayStart) / 60000
          const e = (ms(b.end) - dayStart) / 60000
          return (
            <span key={b.id} className="absolute top-1/2 h-2 -translate-y-1/2 rounded-full" style={{ left: `${pct(s)}%`, width: `${Math.max(1, pct(e) - pct(s))}%`, background: catColor(cats, b), opacity: b.source === 'routine' ? 0.45 : 0.9 }} />
          )
        })}
        {[3, 6, 9, 12, 15, 18, 21].filter((h) => h * 60 >= START && h * 60 < END).map((h) => (
          <span key={h} className="num absolute -top-1.5 -translate-x-1/2 text-[11px] text-faint" style={{ left: `${pct(h * 60)}%` }}>{prettyTime(`${h}:00`)}</span>
        ))}
        <span className="absolute top-1/2 h-4 w-[2px] -translate-y-1/2 rounded-full bg-down shadow-[0_0_8px_#E5484D]" style={{ left: `${pct(wall(t).min)}%` }} />
      </div>
      {ahead.length > 0 && (
        <ul className="m-0 mt-1 grid list-none gap-1 p-0" aria-label="Rest of today">
          {ahead.slice(0, MAX).map((b) => {
            const now = ms(b.start) <= t
            return (
              <li key={b.id} className={`flex min-w-0 items-baseline gap-2.5 rounded-lg px-2 py-1.5 ${now ? 'bg-white/[0.05]' : ''}`}>
                <span className="h-2 w-2 shrink-0 self-center rounded-full" style={{ background: catColor(cats, b), opacity: b.source === 'routine' ? 0.6 : 1 }} aria-hidden />
                <span className="num w-[116px] shrink-0 text-[12.5px] text-mute">{timeRange(wall(b.start).hm, wall(b.end).hm)}</span>
                <span className={`min-w-0 truncate text-[14px] ${b.source === 'routine' ? 'text-mute' : 'text-ink'}`}>
                  {b.title}
                  {b.location ? <span className="text-faint"> · {b.location}</span> : null}
                </span>
              </li>
            )
          })}
          {ahead.length > MAX && <li className="px-2 text-[12.5px] text-faint">+{ahead.length - MAX} more today</li>}
        </ul>
      )}
    </div>
  )
}
