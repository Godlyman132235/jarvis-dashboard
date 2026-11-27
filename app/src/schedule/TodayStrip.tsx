import { useEffect, useRef, useState } from 'react'
import { clockPerth, todayPerth } from '../lib/dates'
import { blocksOn, currentBlock, iso, ms, nextBlock, wall } from '../lib/schedule'
import { useStore } from '../lib/store'
import { catColor } from './parts'
import './blocks.css'

const START = 6 * 60
const END = 23 * 60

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
  const blocks = useStore((s) => s.blocks)
  const cats = useStore((s) => s.schedCats)
  const cur = currentBlock(blocks, t)
  const nxt = nextBlock(blocks.filter((b) => b.source !== 'routine' || b.category !== 'Rest'), t)
  return (
    <div className="grid gap-0.5 text-[12.5px]" aria-live="polite">
      {cur ? (
        <p className="m-0 flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full" style={{ background: catColor(cats, cur) }} aria-hidden />
          <span className="text-ink">{cur.title}</span>
          <span className="num text-mute">until {wall(cur.end).hm}</span>
        </p>
      ) : (
        <p className="m-0 text-mute">Free right now</p>
      )}
      {nxt && wall(nxt.start).date === wall(t).date && (
        <p className="num m-0 text-[11.5px] text-faint">
          Next {wall(nxt.start).hm} {nxt.title}
        </p>
      )}
    </div>
  )
}

/** Home right rail: today 06:00–23:00 with blocks, red now-line, auto-scrolled to now. */
export function TodayStrip({ big = false }: { big?: boolean }) {
  const t = useNow()
  const blocks = useStore((s) => s.blocks)
  const cats = useStore((s) => s.schedCats)
  const pins = useStore((s) => s.pins)
  const ref = useRef<HTMLDivElement>(null)
  const hourPx = big ? 64 : 48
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
        <div className="relative" style={{ height: ((END - START) / 60) * hourPx + 12 }}>
          {Array.from({ length: 18 }, (_, i) => 6 + i).map((h) => (
            <div key={h} className="absolute inset-x-0 flex items-start gap-2" style={{ top: (h - 6) * hourPx }}>
              <span className={`num w-9 shrink-0 -translate-y-[7px] text-right text-[10.5px] text-faint ${inDay && Math.abs(nowMin - h * 60) < 14 ? 'invisible' : ''}`}>
                {String(h).padStart(2, '0')}:00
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
                className={`jb absolute right-0 left-11 ${routine ? 'routine' : ''} ${live ? 'selected' : ''}`}
                style={{ position: 'absolute', top: y(s) + 1, height: Math.max(16, y(e) - y(s) - 2), ['--c' as string]: catColor(cats, b) }}
                title={`${b.title} ${wall(b.start).hm}–${wall(b.end).hm}`}
              >
                <span className="jb-title">{b.title}</span>
                {icons && <span className="jb-pins">{icons}</span>}
                {y(e) - y(s) > 30 && <div className="jb-time">{wall(b.start).hm}–{wall(b.end).hm}</div>}
              </div>
            )
          })}
          {inDay && (
            <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: y(nowMin), transition: 'top 1s linear' }} aria-label={`Now, ${clockPerth()}`}>
              <span className="num w-9 shrink-0 -translate-y-px pr-0.5 text-right text-[10.5px] font-medium text-down">{clockPerth()}</span>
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
  const blocks = useStore((s) => s.blocks)
  const cats = useStore((s) => s.schedCats)
  const today = todayPerth()
  const dayStart = ms(iso(today, '00:00'))
  const pct = (min: number) => (Math.min(Math.max(min, START), END) - START) / (END - START) * 100
  const items = blocksOn(blocks, today).filter((b) => !(b.source === 'routine' && b.category === 'Rest'))
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-3">
        <NowLine t={t} />
        <span className="num text-[13px] text-ink">{clockPerth()}</span>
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
        {[6, 9, 12, 15, 18, 21].map((h) => (
          <span key={h} className="num absolute -top-1 -translate-x-1/2 text-[9.5px] text-faint" style={{ left: `${pct(h * 60)}%` }}>{h}</span>
        ))}
        <span className="absolute top-1/2 h-4 w-[2px] -translate-y-1/2 rounded-full bg-down shadow-[0_0_8px_#E5484D]" style={{ left: `${pct(wall(t).min)}%` }} />
      </div>
    </div>
  )
}
