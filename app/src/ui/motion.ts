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

// ---- rise-in (panels and rows, DESIGN.md: rise 12px, blurred to sharp, fade, 40ms apart) ----

/** Parent: children rise one after another, 40ms apart. */
export const riseGroup = {
  hidden: {},
  show: { transition: { staggerChildren: 0.04, delayChildren: 0.08 } },
}
/** Child: rises 12px from blurred to sharp. The filter ends as 'none', because any filter left on a parent
 *  (even blur(0)) would stop the glass cards inside it from blurring what is behind them. */
export const riseIn = {
  hidden: { opacity: 0, y: 12, filter: 'blur(6px)' },
  show: {
    opacity: 1, y: 0, filter: 'blur(0px)',
    transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] as const },
    transitionEnd: { filter: 'none' },
  },
}

// ---- ambient motion (backdrop and card scan lines) ----

/** Small stable hash of a string (FNV-1a), so each card gets its own timing on every load. */
export function hashString(s: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/** A card's scan line: one pass every 8–12 s, first one 0–8 s after load, different per card. */
export function scanTiming(id: string): { every: number; delay: number } {
  const h = hashString(id)
  return { every: 8 + (h % 41) / 10, delay: ((h >>> 8) % 81) / 10 }
}

/** Canvas sharpness: the screen's pixel ratio, capped at 2x (a 3x phone draws a third fewer pixels). */
export const capDpr = (dpr: number | undefined): number => Math.min(2, Math.max(1, dpr || 1))

/** Haze particles: at most 60, about one per 22,000 px² of window, half as many on phones. */
export function particleCount(w: number, h: number, narrow: boolean): number {
  const n = Math.min(60, Math.round((w * h) / 22000))
  return Math.max(0, narrow ? Math.round(n / 2) : n)
}

export interface Particle { x: number; y: number; r: number; a: number; vx: number; vy: number; tw: number }

/** Scatter n particles over a w×h area. `rand` is injectable so tests are stable. */
export function makeParticles(n: number, w: number, h: number, rand: () => number = Math.random): Particle[] {
  return Array.from({ length: n }, () => ({
    x: rand() * w,
    y: rand() * h,
    r: 0.5 + rand() * 1.1, // 0.5–1.6 px
    a: 0.12 + rand() * 0.38, // 12–50% bright
    vx: (rand() - 0.5) * 4, // px per second: a slow drift
    vy: -(1.5 + rand() * 4.5), // always rising a little
    tw: rand() * Math.PI * 2, // twinkle phase
  }))
}

/** Move one particle dt seconds; it wraps around the edges so the count never changes. */
export function stepParticle(p: Particle, dt: number, w: number, h: number): Particle {
  const m = 4 // margin, so a dot leaves fully before it reappears
  let x = p.x + p.vx * dt
  let y = p.y + p.vy * dt
  if (x < -m) x = w + m
  else if (x > w + m) x = -m
  if (y < -m) y = h + m
  else if (y > h + m) y = -m
  return { ...p, x, y, tw: p.tw + dt * 0.8 }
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

/** The wide layout (Tailwind xl), where home cards have fixed heights and may morph into their full page. */
export const MORPH = '(min-width: 1280px)'
const wmq = typeof matchMedia !== 'undefined' ? matchMedia(MORPH) : null
const subscribeWide = (l: () => void) => {
  wmq?.addEventListener('change', l)
  return () => wmq?.removeEventListener('change', l)
}
/**
 * The shared layoutId of a card or title, or undefined on phones and tablets. A shared layout animation
 * resizes by scaling, which stretches the text inside: tall cards on a phone went up to 5x while a page
 * opened, and squashed whenever a tab changed the card's height. There, pages fade at their real size.
 */
export const morphId = (wide: boolean, id: string): string | undefined => (wide ? id : undefined)
export function useMorphId(): (id: string) => string | undefined {
  const wide = useSyncExternalStore(subscribeWide, () => !!wmq?.matches, () => false)
  return (id) => morphId(wide, id)
}

const subscribeVisible = (l: () => void) => {
  document.addEventListener('visibilitychange', l)
  return () => document.removeEventListener('visibilitychange', l)
}
/** True while the window is on screen. Ambient motion pauses when it is hidden (battery). */
export function usePageVisible(): boolean {
  return useSyncExternalStore(subscribeVisible, () => document.visibilityState !== 'hidden', () => true)
}

const REDUCE = '(prefers-reduced-motion: reduce)'
const rmq = typeof matchMedia !== 'undefined' ? matchMedia(REDUCE) : null
const subscribeReduce = (l: () => void) => {
  rmq?.addEventListener('change', l)
  return () => rmq?.removeEventListener('change', l)
}
/** The Mac's Reduce motion setting, kept live (motion's own hook reads it only once, at load). */
export function useReduceMotionLive(): boolean {
  return useSyncExternalStore(subscribeReduce, () => !!rmq?.matches, () => false)
}

// ---- attention: is Sahaj looking at Jarvis right now? (battery: Mac Energy Impact) ----
/** After this long with no mouse, key, scroll or touch, ambient motion stops until the next input. */
export const IDLE_MS = 90_000
/** Pure: the window is in front and was used in the last IDLE_MS. */
export const isAttentive = (focused: boolean, lastInput: number, now: number): boolean => focused && now - lastInput < IDLE_MS

const att = { focused: true, lastInput: Date.now(), on: true, timer: 0 }
const attSubs = new Set<() => void>()
function attCheck() {
  window.clearTimeout(att.timer)
  const now = Date.now()
  const on = isAttentive(att.focused, att.lastInput, now)
  if (on !== att.on) {
    att.on = on
    attSubs.forEach((l) => l())
  }
  if (on) att.timer = window.setTimeout(attCheck, att.lastInput + IDLE_MS - now + 50)
}
let attWired = false
function wireAttention() {
  if (attWired || typeof window === 'undefined') return
  attWired = true
  att.focused = typeof document.hasFocus === 'function' ? document.hasFocus() : true
  const input = () => {
    att.lastInput = Date.now()
    if (!att.on) attCheck() // cheap: only does work when waking up from idle
  }
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) window.addEventListener(ev, input, { passive: true, capture: true })
  window.addEventListener('focus', () => ((att.focused = true), input()))
  window.addEventListener('blur', () => ((att.focused = false), attCheck()))
  attCheck()
}
const subscribeAtt = (l: () => void) => {
  wireAttention()
  attSubs.add(l)
  return () => void attSubs.delete(l)
}
/** True while the window is in front and was used in the last 90 s. */
export function useAttentive(): boolean {
  return useSyncExternalStore(subscribeAtt, () => att.on, () => true)
}

/** True when ambient motion should run right now: motion allowed, the window visible, in front and in use.
 *  Everything ambient (haze, particles, scan lines, the idle core) stops otherwise, so a Jarvis window left
 *  open behind other apps costs next to nothing. */
export function useAmbient(): boolean {
  const reduce = useReduceMotionLive()
  const attentive = useAttentive()
  return usePageVisible() && attentive && !reduce
}

/** True when the card glow should run: a fine pointer that can hover, wide screen, motion allowed. */
export function glowAllowed(): boolean {
  if (typeof matchMedia === 'undefined') return false
  return (
    matchMedia('(hover: hover) and (pointer: fine) and (min-width: 768px)').matches &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

// ---- the living core (ui/Core.tsx; DESIGN.md "The Living Core") ----

export type CoreMood = 'idle' | 'thinking' | 'answered'

/** An ask counts as "Jarvis is working on it" for 30 min after it is sent. Asks can wait for days until
 *  Sahaj says "check my requests", and a core spinning for days would be noise, not news. */
export const THINKING_WINDOW_MS = 30 * 60_000
/** How long the core shows "answered" (a soft flash, then it slows back to idle). */
export const ANSWERED_MS = 2400

export interface CoreInputs {
  /** Text in the Ask bar right now. */
  typing: boolean
  /** `created` times of asks still waiting for Jarvis. */
  pending: string[]
  /** Until when the last answer's "answered" state lasts (ms since epoch; 0 = none). */
  answeredUntil: number
  now: number
}

const recent = (iso: string, now: number) => {
  const t = Date.parse(iso)
  return Number.isFinite(t) && now - t < THINKING_WINDOW_MS && t - now < 60_000 // a clock a little ahead still counts
}

/** Which state the core is in. Typing wins, then a fresh answer, then a recently sent ask. */
export function coreMood({ typing, pending, answeredUntil, now }: CoreInputs): CoreMood {
  if (typing) return 'thinking'
  if (now < answeredUntil) return 'answered'
  if (pending.some((iso) => recent(iso, now))) return 'thinking'
  return 'idle'
}

/** Milliseconds until coreMood could change by itself (an answer ending, an ask ageing out), or null. */
export function nextCoreChange({ pending, answeredUntil, now }: CoreInputs): number | null {
  const times = [answeredUntil, ...pending.filter((iso) => recent(iso, now)).map((iso) => Date.parse(iso) + THINKING_WINDOW_MS)]
  const next = times.filter((t) => t > now).sort((a, b) => a - b)[0]
  return next === undefined ? null : next - now
}

/** Ring speed for each state, as a multiple of the idle speed. Answered aims at idle; the slow ease is the "settle". */
export const CORE_SPEED: Record<CoreMood, number> = { idle: 1, thinking: 6, answered: 1 }
/** Spin up quickly (0.12 per 60 Hz frame), settle slowly (0.035), so it winds down over about a second. */
export const coreEase = (cur: number, target: number, dtMs: number): number =>
  lerp(cur, target, smoothing(dtMs, target > cur ? 0.12 : 0.035))

/** Breathing (4 s cycle at rest, faster while thinking): 0..1, starting and ending dim. */
export const breath = (tMs: number, periodMs: number): number => 0.5 - 0.5 * Math.cos((2 * Math.PI * tMs) / periodMs)

/** How far the core tilts toward the pointer: up to `max` degrees, full tilt at 600 px away. */
export function coreTilt(dx: number, dy: number, max = 14): { rx: number; ry: number } {
  const k = (v: number) => Math.max(-1, Math.min(1, v / 600)) * max
  return { rx: -k(dy), ry: k(dx) }
}
