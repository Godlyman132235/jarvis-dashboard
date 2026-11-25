// Honest placeholders for sections built in later phases (product rule 2: no invented
// numbers, headlines or pins). Ghost shapes plus one plain line saying what arrives when.
import { useEffect, useRef, useState } from 'react'
import { clockPerth, minutesNowPerth } from '../lib/dates'
import { Link } from '../ui/icons'

function Arrives({ children }: { children: React.ReactNode }) {
  return <p className="subtitle m-0 text-[14px]">{children}</p>
}

/** Portfolio chart frame: grid and series names only, no lines, no numbers. */
export function PortfolioGhost({ big = false }: { big?: boolean }) {
  const series = [
    { name: 'My holdings', color: '#F26B2B' },
    { name: 'Nasdaq', color: '#5B8CFF' },
    { name: 'S&P 500', color: '#B38CFF' },
    { name: 'ASX 200', color: '#2BB673' },
  ]
  return (
    <div className={`flex min-h-0 flex-1 flex-col px-4 pb-4 ${big ? 'gap-4' : 'gap-3'}`}>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {series.map((s) => (
          <span key={s.name} className="inline-flex items-center gap-1.5 text-[11.5px] text-mute">
            <span className="h-[2px] w-3 rounded-full opacity-60" style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
      <div className={`relative min-h-[120px] flex-1 ${big ? 'min-h-[360px]' : ''}`}>
        <svg className="absolute inset-0 h-full w-full" preserveAspectRatio="none" viewBox="0 0 100 100" aria-hidden>
          {[20, 40, 60, 80].map((y) => (
            <line key={y} x1="0" x2="100" y1={y} y2={y} stroke="#262838" strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
          ))}
          {[16.6, 33.3, 50, 66.6, 83.3].map((x) => (
            <line key={x} y1="0" y2="100" x1={x} x2={x} stroke="#1f2030" strokeWidth="0.4" vectorEffect="non-scaling-stroke" />
          ))}
          <line x1="0" x2="100" y1="50" y2="50" stroke="#333548" strokeDasharray="2 3" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="absolute inset-0 grid place-items-center">
          <span className="num rounded-md bg-night/80 px-2 py-1 text-[11.5px] text-faint">[NO DATA: prices arrive in Phase 4]</span>
        </div>
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Arrives>Today's moves for every holding, beside the three indexes.</Arrives>
        <span className="text-[11px] text-faint">Research only. Not financial advice.</span>
      </div>
    </div>
  )
}

function GhostRows({ n, bar }: { n: number; bar: 'sentiment' | 'lean' }) {
  return (
    <ul className="m-0 space-y-3.5 p-0" aria-hidden>
      {Array.from({ length: n }, (_, i) => (
        <li key={i} className="list-none">
          <div className="ghost h-3" style={{ width: `${88 - ((i * 17) % 34)}%` }} />
          <div className="ghost mt-1.5 h-2.5" style={{ width: `${52 - ((i * 11) % 20)}%` }} />
          <div className="mt-2 flex items-center gap-2">
            <span className="text-[10px] text-faint">{bar === 'sentiment' ? 'Bearish' : 'Far left'}</span>
            <span className="h-[3px] flex-1 rounded-full bg-gradient-to-r from-white/[0.05] via-white/[0.09] to-white/[0.05]" />
            <span className="text-[10px] text-faint">{bar === 'sentiment' ? 'Bullish' : 'Far right'}</span>
          </div>
        </li>
      ))}
    </ul>
  )
}

/** The thread that says "these two panels are linked" (Sahaj's sketch). */
export function LinkThread({ label }: { label: string }) {
  return (
    <div className="relative -my-1.5 flex h-3 items-center justify-center" aria-hidden>
      <span className="absolute inset-y-[-6px] left-1/2 w-px bg-gradient-to-b from-transparent via-ember/50 to-transparent" />
      <span className="relative z-10 inline-flex items-center gap-1 rounded-full border border-rule bg-night px-2 py-px text-[10.5px] text-faint">
        <Link className="h-3 w-3 text-ember/80" />
        {label}
      </span>
    </div>
  )
}

export function FinanceNewsGhost({ big = false }: { big?: boolean }) {
  return (
    <div className="scroll-quiet min-h-0 flex-1 space-y-4 overflow-hidden px-4 pb-4">
      <Arrives>Market shocks and company news for what you hold and watch. Arrives in Phase 5.</Arrives>
      <GhostRows n={big ? 8 : 4} bar="sentiment" />
    </div>
  )
}

export function WorldNewsGhost({ big = false }: { big?: boolean }) {
  return (
    <div className="scroll-quiet min-h-0 flex-1 space-y-4 overflow-hidden px-4 pb-4">
      <Arrives>India, Australia and the USA first, then the world, with every side's outlets. Arrives in Phase 5.</Arrives>
      <GhostRows n={big ? 8 : 4} bar="lean" />
    </div>
  )
}

/** Equirectangular graticule: 30° lines, equator a touch stronger. No pins until Phase 6. */
export function MapGhost({ big = false }: { big?: boolean }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4">
      <div className={`relative min-h-[120px] flex-1 overflow-hidden rounded-lg border border-rule bg-[#0d0e15] ${big ? 'min-h-[420px]' : ''}`}>
        <svg className="absolute inset-0 h-full w-full" viewBox="0 0 360 180" preserveAspectRatio="xMidYMid slice" aria-hidden>
          <defs>
            <radialGradient id="mapglow" cx="78%" cy="62%" r="45%">
              <stop offset="0" stopColor="#1A2240" stopOpacity="0.9" />
              <stop offset="1" stopColor="#1A2240" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect width="360" height="180" fill="url(#mapglow)" />
          {Array.from({ length: 11 }, (_, i) => (i + 1) * 30).map((x) => (
            <line key={x} x1={x} x2={x} y1="0" y2="180" stroke="#262838" strokeWidth="0.5" />
          ))}
          {[30, 60, 120, 150].map((y) => (
            <line key={y} x1="0" x2="360" y1={y} y2={y} stroke="#262838" strokeWidth="0.5" />
          ))}
          <line x1="0" x2="360" y1="90" y2="90" stroke="#333548" strokeWidth="0.8" />
          {[66.5, 113.5].map((y) => (
            <line key={y} x1="0" x2="360" y1={y} y2={y} stroke="#262838" strokeWidth="0.5" strokeDasharray="2 3" />
          ))}
        </svg>
        <span className="num absolute right-2 bottom-2 rounded bg-night/80 px-1.5 py-0.5 text-[10.5px] text-faint">[NO DATA: map layers in Phase 6]</span>
      </div>
      <Arrives>Pick the layers: conflicts, elections, disasters, markets.</Arrives>
    </div>
  )
}

const START = 6 * 60
const END = 23 * 60

function useMinute() {
  const [m, setM] = useState(minutesNowPerth)
  useEffect(() => {
    const t = window.setInterval(() => setM(minutesNowPerth()), 30000)
    return () => window.clearInterval(t)
  }, [])
  return m
}

/** Right rail: today's ruler 06:00–23:00 with a red now-line. Blocks arrive in Phase 3. */
export function ScheduleRuler({ big = false }: { big?: boolean }) {
  const now = useMinute()
  const ref = useRef<HTMLDivElement>(null)
  const hourPx = big ? 64 : 48
  const inDay = now >= START && now <= END
  const top = ((Math.min(Math.max(now, START), END) - START) / 60) * hourPx
  useEffect(() => {
    if (ref.current && inDay) ref.current.scrollTop = Math.max(0, top - ref.current.clientHeight / 3)
  }, []) // once, on open
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div ref={ref} className="scroll-quiet relative min-h-0 flex-1 overflow-y-auto">
        <div className="relative" style={{ height: (END - START) / 60 * hourPx + 12 }}>
          {Array.from({ length: 18 }, (_, i) => 6 + i).map((h) => (
            <div key={h} className="absolute inset-x-0 flex items-start gap-2" style={{ top: (h - 6) * hourPx }}>
              <span className={`num w-9 shrink-0 -translate-y-[7px] text-right text-[10.5px] text-faint ${inDay && Math.abs(now - h * 60) < 14 ? 'invisible' : ''}`}>{String(h).padStart(2, '0')}:00</span>
              <span className="h-px flex-1 bg-rule" />
            </div>
          ))}
          {inDay && (
            <div className="absolute inset-x-0 z-10 flex items-center" style={{ top, transition: 'top 1s linear' }} aria-label={`Now, ${clockPerth()}`}>
              <span className="num w-9 shrink-0 -translate-y-px pr-0.5 text-right text-[10.5px] font-medium text-down">{clockPerth()}</span>
              <span className="ml-2 h-2 w-2 -translate-x-1 rounded-full bg-down shadow-[0_0_10px_#E5484D]" />
              <span className="h-[1.5px] flex-1 -translate-x-1 bg-down/90" />
            </div>
          )}
        </div>
      </div>
      <Arrives>Your blocks, pins and the standard week arrive in Phase 3.</Arrives>
    </div>
  )
}

/** Phone/tablet: the compact "Now strip" that leads the page. */
export function NowStrip() {
  const now = useMinute()
  const pct = Math.min(Math.max((now - START) / (END - START), 0), 1) * 100
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <span className="num text-[13px] text-ink">{clockPerth()}</span>
        <span className="text-[11.5px] text-faint">Schedule arrives in Phase 3</span>
      </div>
      <div className="relative h-6">
        <div className="absolute inset-x-0 top-1/2 h-px bg-rule" />
        {[6, 9, 12, 15, 18, 21].map((h) => (
          <span key={h} className="num absolute top-0 -translate-x-1/2 text-[9.5px] text-faint" style={{ left: `${((h * 60 - START) / (END - START)) * 100}%` }}>
            {h}
          </span>
        ))}
        <span className="absolute top-1/2 h-3 w-[2px] -translate-y-1/2 rounded-full bg-down shadow-[0_0_8px_#E5484D]" style={{ left: `${pct}%` }} />
      </div>
    </div>
  )
}
