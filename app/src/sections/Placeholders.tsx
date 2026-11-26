// Honest placeholders for sections built in later phases (product rule 2: no invented
// numbers, headlines or pins). Ghost shapes plus one plain line saying what arrives when.
import { Link } from '../ui/icons'

function Arrives({ children }: { children: React.ReactNode }) {
  return <p className="subtitle m-0 text-[14px]">{children}</p>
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
