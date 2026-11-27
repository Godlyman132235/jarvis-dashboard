import { useReducedMotion, type TargetAndTransition, type Transition } from 'motion/react'
import { useSyncExternalStore } from 'react'

/**
 * Shared motion for the whole app (00-core B2: respect prefers-reduced-motion, lighter motion under 768px).
 * Only transform and opacity move, so it stays at 60 fps. Height is used only for list rows and the
 * New task drawer, where the space itself has to open or close.
 */

// ---- card glow maths (pure; Panel.tsx drives it from requestAnimationFrame) ----

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/** How far to move toward the target this frame. 0.18 per 60 Hz frame, same feel at 120 Hz or after a dropped frame. */
export function smoothing(dtMs: number, perFrame = 0.18): number {
  const frames = Math.max(0, Math.min(dtMs, 100)) / (1000 / 60)
  return 1 - Math.pow(1 - perFrame, frames)
}

export interface Point { x: number; y: number }

/** One frame of the glow easing toward the pointer. `settled` = close enough to stop the loop. */
export function stepGlow(cur: Point, target: Point, dtMs: number, eps = 0.5): Point & { settled: boolean } {
  const t = smoothing(dtMs)
  const x = lerp(cur.x, target.x, t)
  const y = lerp(cur.y, target.y, t)
  const settled = Math.abs(target.x - x) < eps && Math.abs(target.y - y) < eps
  return settled ? { ...target, settled } : { x, y, settled }
}

// ---- presets ----

/** full = desktop; light = phones (no scale, shorter); none = reduced motion (opacity only). */
export type MotionLevel = 'full' | 'light' | 'none'

export function motionLevel(reduce: boolean, narrow: boolean): MotionLevel {
  return reduce ? 'none' : narrow ? 'light' : 'full'
}

export interface Preset {
  initial: TargetAndTransition
  animate: TargetAndTransition
  exit: TargetAndTransition
  transition?: Transition
}
export interface Presets {
  level: MotionLevel
  /** Dialogs, popovers, toasts: spring in from 96%, quick fade out. */
  popup: Preset
  /** Small hover cards and tooltips. */
  hoverCard: Preset
  /** To-do rows: room opens, row fades in; siblings slide (layout) instead of jumping. */
  listItem: Preset & { layout: 'position' | false }
  /** Inline drawers (New task). */
  drawer: Preset
  /** Full-page content after a section opens. */
  page: Preset
  /** Dimmed backdrop behind a popup. */
  scrim: Preset
}

const OUT = [0.22, 1, 0.36, 1] as const
const quickOut = (d: number): Transition => ({ duration: d, ease: 'easeIn' })

export function presetsFor(level: MotionLevel): Presets {
  const none = level === 'none'
  const full = level === 'full'
  const fade = (d: number): Preset => ({
    initial: { opacity: 0 },
    animate: { opacity: 1, transition: { duration: d } },
    exit: { opacity: 0, transition: quickOut(d * 0.7) },
  })
  if (none)
    return {
      level,
      popup: fade(0.12),
      hoverCard: fade(0.1),
      listItem: { ...fade(0.12), layout: false },
      drawer: fade(0.12),
      page: fade(0.12),
      scrim: fade(0.12),
    }
  return {
    level,
    popup: {
      initial: full ? { opacity: 0, scale: 0.96, y: 6 } : { opacity: 0, y: 12 },
      animate: {
        opacity: 1, scale: 1, y: 0,
        transition: full ? { type: 'spring', stiffness: 460, damping: 34, mass: 0.8 } : { duration: 0.2, ease: OUT },
      },
      exit: { opacity: 0, scale: full ? 0.98 : 1, y: full ? 2 : 6, transition: quickOut(0.12) },
    },
    hoverCard: {
      initial: { opacity: 0, scale: full ? 0.97 : 1 },
      animate: { opacity: 1, scale: 1, transition: { duration: 0.16, ease: OUT } },
      exit: { opacity: 0, scale: full ? 0.98 : 1, transition: quickOut(0.1) },
    },
    listItem: {
      initial: { opacity: 0, height: 0 },
      animate: { opacity: 1, height: 'auto', transition: { duration: full ? 0.28 : 0.2, ease: OUT } },
      exit: { opacity: 0, height: 0, transition: { duration: full ? 0.2 : 0.16, ease: OUT } },
      layout: 'position',
    },
    drawer: {
      initial: { height: 0, opacity: 0 },
      animate: { height: 'auto', opacity: 1, transition: { duration: full ? 0.28 : 0.2, ease: OUT } },
      exit: { height: 0, opacity: 0, transition: { duration: 0.18, ease: OUT } },
    },
    page: {
      initial: { opacity: 0, y: full ? 8 : 4 },
      animate: { opacity: 1, y: 0, transition: { delay: full ? 0.1 : 0.04, duration: 0.26, ease: OUT } },
      exit: { opacity: 0, transition: quickOut(0.1) },
    },
    scrim: fade(full ? 0.2 : 0.16),
  }
}

// ---- hooks ----

const NARROW = '(max-width: 767px)'
const mq = typeof matchMedia !== 'undefined' ? matchMedia(NARROW) : null
const subscribeNarrow = (l: () => void) => {
  mq?.addEventListener('change', l)
  return () => mq?.removeEventListener('change', l)
}
const isNarrow = () => !!mq?.matches

const cache = new Map<MotionLevel, Presets>()

/** The motion presets for this device right now (reduced motion → opacity only; phones → lighter). */
export function useReducedMotionSafe(): Presets {
  const reduce = !!useReducedMotion()
  const narrow = useSyncExternalStore(subscribeNarrow, isNarrow, () => false)
  const level = motionLevel(reduce, narrow)
  let p = cache.get(level)
  if (!p) cache.set(level, (p = presetsFor(level)))
  return p
}

/** True when the card glow should run: a fine pointer that can hover, wide screen, motion allowed. */
export function glowAllowed(): boolean {
  if (typeof matchMedia === 'undefined') return false
  return (
    matchMedia('(hover: hover) and (pointer: fine) and (min-width: 768px)').matches &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}
