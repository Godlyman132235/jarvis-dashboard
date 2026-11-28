import { motion } from 'motion/react'
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Expand } from './icons'
import { glowAllowed, stepGlow, type Point } from './motion'
import type { PageId } from './nav'

export const rise = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] as const } },
}

/**
 * The card edge light. Pointer moves only store the position; one requestAnimationFrame loop reads the
 * card's box once, eases the light toward the pointer and writes --mx/--my straight onto the element
 * (no React re-render). The loop stops as soon as the light has caught up. --glow-on fades in CSS.
 * Off for touch / coarse pointers, small screens and reduced motion.
 */
function useCardGlow(enabled: boolean) {
  const [on] = useState(() => enabled && glowAllowed())
  const g = useRef({ el: null as HTMLElement | null, raf: 0, last: 0, cur: { x: 0, y: 0 } as Point, px: 0, py: 0, snap: true, leftAt: 0 })
  useEffect(() => () => cancelAnimationFrame(g.current.raf), [])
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
    if (e.pointerType !== 'mouse') return false
    const s = g.current
    s.el = e.currentTarget
    s.px = e.clientX
    s.py = e.clientY
    if (!s.raf) s.raf = requestAnimationFrame(frame)
    return true
  }
  return {
    onPointerEnter: (e: PointerEvent<HTMLElement>) => {
      const s = g.current
      // coming back while the light is still fading out: glide from where it is; otherwise appear under the pointer
      s.snap = performance.now() - s.leftAt > 450
      if (track(e)) e.currentTarget.style.setProperty('--glow-on', '1')
    },
    onPointerMove: track,
    onPointerLeave: (e: PointerEvent<HTMLElement>) => {
      g.current.leftAt = performance.now()
      e.currentTarget.style.removeProperty('--glow-on') // back to the stylesheet value (0, or 1 while keyboard focus is inside)
    },
  }
}

interface Props {
  id: PageId
  title: string
  onOpen: (id: PageId) => void
  /** "card" = middle columns, "rail" = edge columns (no card chrome) */
  variant?: 'card' | 'rail'
  aside?: ReactNode
  className?: string
  children: ReactNode
}

/** A home-screen section. Its title opens the full page; the frame morphs into it (shared layoutId). */
export function Panel({ id, title, onOpen, variant = 'card', aside, className = '', children }: Props) {
  const glow = useCardGlow(variant === 'card')
  return (
    <motion.section
      variants={rise}
      layoutId={`panel-${id}`}
      {...glow}
      className={`${variant === 'card' ? 'card' : ''} flex min-h-0 flex-col ${className}`}
      style={{ borderRadius: variant === 'card' ? 12 : 0 }}
      aria-labelledby={`h-${id}`}
    >
      <header className={`flex min-h-11 items-center gap-2 ${variant === 'card' ? 'px-4 pt-2.5 pb-1.5' : 'pb-1.5'}`}>
        <h2 id={`h-${id}`} className="m-0 min-w-0">
          <button
            onClick={() => onOpen(id)}
            className="group -mx-2 flex min-h-8 items-center gap-2 rounded-lg px-2 text-[15px] font-[560] tracking-[-0.012em] text-ink transition-colors hover:bg-white/[0.04]"
          >
            <motion.span layoutId={`title-${id}`} className="inline-block">
              {title}
            </motion.span>
            <Expand className="h-3.5 w-3.5 shrink-0 text-faint transition-[color,translate] duration-200 group-hover:translate-x-px group-hover:-translate-y-px group-hover:text-ember group-focus-visible:text-ember" />
          </button>
        </h2>
        <div className="ml-auto flex items-center gap-2 text-[12px] text-faint">{aside}</div>
      </header>
      {children}
    </motion.section>
  )
}
