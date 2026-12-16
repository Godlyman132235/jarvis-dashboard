// Terminal building blocks (skill trading-terminal-ui): dense, mono numbers, never colour alone,
// source + time on every figure, [NO DATA: reason] instead of a zero.
import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { arrow, asOfLabel, pct, price as fmtPrice, tone, type Quote } from '../lib/market'

export function NoData({ reason, className = '' }: { reason: string; className?: string }) {
  return <span className={`num text-[11px] text-faint ${className}`}>[NO DATA: {reason}]</span>
}

export function StalePill({ at }: { at: string }) {
  return (
    <span className="num inline-flex items-center rounded-[4px] border border-warn/50 bg-warn/10 px-1 text-[10px] leading-[15px] text-warn" title={`Last good value from ${asOfLabel(at)}. The price service did not answer.`}>
      stale {asOfLabel(at)}
    </span>
  )
}

export function DelayedPill() {
  return (
    <span className="num rounded-[4px] border border-rule-2 px-1 text-[10px] leading-[15px] text-faint" title="ASX prices from Yahoo are about 20 minutes behind">
      delayed
    </span>
  )
}

/** Signed % with ▲/▼ (never colour alone). */
export function Move({ value, className = '' }: { value: number | null | undefined; className?: string }) {
  if (value === null || value === undefined) return <span className={`num text-faint ${className}`}>—</span>
  return (
    <span className={`num whitespace-nowrap ${tone(value)} ${className}`}>
      <span aria-hidden className="mr-0.5 text-[0.8em]">{arrow(value)}</span>
      {pct(value)}
    </span>
  )
}

/** Price that flashes briefly when it changes (not under reduced motion). */
export const LivePrice = memo(function LivePrice({ q, ccy, className = '' }: { q: Quote; ccy?: string | null; className?: string }) {
  const prev = useRef(q.price)
  const [flash, setFlash] = useState<'up' | 'down' | null>(null)
  useEffect(() => {
    if (q.price === prev.current) return
    const dir = q.price > prev.current ? 'up' : 'down'
    prev.current = q.price
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    setFlash(dir)
    const t = window.setTimeout(() => setFlash(null), 220)
    return () => window.clearTimeout(t)
  }, [q.price])
  return (
    <span className={`num rounded-[3px] transition-colors duration-200 ${flash === 'up' ? 'bg-up/25' : flash === 'down' ? 'bg-down/25' : ''} ${className}`} title={`${q.source}, ${asOfLabel(q.asOf)}`}>
      {fmtPrice(q.price, ccy)}
    </span>
  )
})

/** Panel title row: label left, source + as-of right. */
export function Head({ title, source, children, id }: { title: ReactNode; source?: ReactNode; children?: ReactNode; id?: string }) {
  return (
    <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule px-3 py-1.5">
      <h3 id={id} className="m-0 text-[11px] font-semibold tracking-[0.08em] text-mute uppercase">{title}</h3>
      {children}
      {source && <span className="ml-auto text-[10.5px] text-faint">{source}</span>}
    </div>
  )
}

export function Box({ children, className = '', label }: { children: ReactNode; className?: string; label?: string }) {
  return (
    <section aria-label={label} className={`min-w-0 overflow-hidden rounded-[10px] border border-rule bg-[#08111a] ${className}`}>
      {children}
    </section>
  )
}

export function Footer({ sources }: { sources: string }) {
  return (
    <p className="m-0 flex flex-wrap justify-between gap-2 border-t border-rule pt-2 text-[11px] text-faint">
      <span>Research only. Not financial advice.</span>
      <span>{sources}</span>
    </p>
  )
}
