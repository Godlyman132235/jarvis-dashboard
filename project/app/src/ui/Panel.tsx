import { motion } from 'motion/react'
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { Expand } from './icons'
import { glowAllowed, onPointerGone, pointerLights, riseIn, scanTiming, stepGlow, useMorphId, type Point } from './motion'
import type { PageId } from './nav'

/** Home panels rise 12px from blurred to sharp as the page opens (ui/motion.ts). */
export const rise = riseIn

/** The 2px scan line along a glass card's top edge; each card passes at its own time (8–12 s). */
export function CardScan({ id }: { id: string }) {
  const t = scanTiming(id)
  return <span aria-hidden className="card-scan" style={{ '--scan-every': `${t.every}s`, '--scan-delay': `${t.delay}s` } as CSSProperties} />
}

/**
 * The card edge light. Pointer moves only store the position; one requestAnimationFrame loop reads the
 * card's box once, eases the light toward the pointer and writes --mx/--my straight onto the element
 * (no React re-render). The loop stops as soon as the light has caught up. --glow-on fades in CSS.
 * It goes out when the mouse leaves the card or the window, or another window is in use.
 * Off for touch / coarse pointers, small screens and reduced motion.
 */
function useCardGlow(enabled: boolean) {
  const [on] = useState(() => enabled && glowAllowed())
  const g = useRef({ el: null as HTMLElement | null, raf: 0, last: 0, cur: { x: 0, y: 0 } as Point, px: 0, py: 0, snap: true, leftAt: 0, lit: false })
  const off = () => {
    const s = g.current
    if (!s.lit) return
    s.lit = false
    s.leftAt = performance.now()
    s.el?.style.removeProperty('--glow-on') // back to the stylesheet value (0, or 1 while keyboard focus is inside)
  }
  useEffect(() => {
    const s = g.current
    const unwatch = on ? onPointerGone(off) : undefined
    return () => {
      unwatch?.()
      cancelAnimationFrame(s.raf)
    }
  }, [on])
  if (!on) return {}

  const frame = (now: number) => {
    const s = g.current
    const el = s.el
    if (!el) return void (s.raf = 0)
    const r = el.getBoundingClientRect() // the one read per frame, before any write
    const target = { x: s.px - r.left, y: s.py - r.top }
    const next = s.snap ? { ...target, settled: true } : stepGlow(s.cur, target, s.last ? now - s.last : 1000 / 60)
    s.snap = false
    s.cur = next
    el.style.setProperty('--mx', `${next.x.toFixed(1)}px`)
    el.style.setProperty('--my', `${next.y.toFixed(1)}px`)
    if (next.settled) {
      s.raf = 0
      s.last = 0
    } else {
      s.last = now
      s.raf = requestAnimationFrame(frame)
    }
  }
  const track = (e: PointerEvent<HTMLElement>) => {
    if (!pointerLights(e)) return
    const s = g.current
    s.el = e.currentTarget
    s.px = e.clientX
    s.py = e.clientY
    if (!s.lit) {
      s.lit = true
      // coming back while the light is still fading out: glide from where it is; otherwise appear under the pointer
      s.snap = performance.now() - s.leftAt > 450
      s.el.style.setProperty('--glow-on', '1')
    }
    if (!s.raf) s.raf = requestAnimationFrame(frame)
  }
  return { onPointerEnter: track, onPointerMove: track, onPointerLeave: off }
}

interface Props {
  id: PageId
  title: string
  onOpen: (id: PageId) => void
  /** "card" = the content brings its own padding (middle columns); "rail" = the panel pads its content (edge columns) */
  variant?: 'card' | 'rail'
  aside?: ReactNode
  className?: string
  children: ReactNode
}

/** A home-screen section on a glass card. Its title opens the full page; on wide screens the frame morphs into it (useMorphId). */
export function Panel({ id, title, onOpen, variant = 'card', aside, className = '', children }: Props) {
  const glow = useCardGlow(true)
  const morph = useMorphId()
  return (
    <motion.section
      variants={rise}
      layoutId={morph(`panel-${id}`)}
      {...glow}
      className={`card flex min-h-0 flex-col ${className}`}
      style={{ borderRadius: 14 }}
      aria-labelledby={`h-${id}`}
    >
      <CardScan id={id} />
      <header className="flex min-h-11 items-center gap-2 px-4 pt-2.5 pb-1.5">
        <h2 id={`h-${id}`} className="m-0 min-w-0">
          <button
            onClick={() => onOpen(id)}
            className="hud group -mx-2 flex min-h-8 items-center gap-2 rounded-md px-2 text-[15px] leading-none text-ink transition-colors hover:bg-arc/[0.07] hover:text-arc-hot"
          >
            <motion.span layoutId={morph(`title-${id}`)} className="inline-block">
              {title}
            </motion.span>
            <Expand className="h-3.5 w-3.5 shrink-0 text-faint transition-[color,translate] duration-200 group-hover:translate-x-px group-hover:-translate-y-px group-hover:text-arc group-focus-visible:text-arc" />
          </button>
        </h2>
        <div className="ml-auto flex items-center gap-2 text-[12px] text-faint">{aside}</div>
      </header>
      {variant === 'rail' ? <div className="flex min-h-0 flex-1 flex-col px-4 pb-3">{children}</div> : children}
    </motion.section>
  )
}
