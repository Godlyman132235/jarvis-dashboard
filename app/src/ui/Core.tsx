import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useStore } from '../lib/store'
import {
  ANSWERED_MS, CORE_SPEED, coreMood, coreTilt, nextCoreChange, useAmbient, useAttentive, usePageVisible, useReduceMotionLive,
  type CoreMood,
} from './motion'

/**
 * The living core (DESIGN.md "The Living Core", icon A "Dial core" from the approved mock-ups, v2).
 * Three thin rings turning at different speeds: the outer dial (with a travelling spark), the middle
 * ring with a comet arc sweeping the other way, a notched inner ring; four ticks and an ice-white
 * centre. One shared mood for every core on screen:
 *   idle      breathes on a 4 s cycle, rings turn slowly;
 *   thinking  spins up while Sahaj types or an ask was sent in the last 30 min;
 *   answered  a soft flash when Jarvis's answer arrives, then it winds back down to idle.
 * Battery: each ring is its own layer turned by a Web Animation (transform/opacity only, run by the
 * graphics chip, no per-frame script). Idle motion stops when the window is in the background or
 * unused for 90 s; thinking keeps going while the window is in front. Reduce motion: no movement at
 * all; the centre is just brighter while thinking.
 */

// ---- one shared signal: is Sahaj typing, and until when does "answered" last ----

const sig = { typing: false, answeredUntil: 0 }
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}

/** The Ask bar reports whether there is text in it. */
export function setCoreTyping(typing: boolean) {
  if (sig.typing === typing) return
  sig.typing = typing
  emit()
}

function markAnswered(now: number) {
  sig.answeredUntil = now + ANSWERED_MS
  emit()
}

/** An answer counts as new if it turned up since this screen opened and Jarvis wrote it in the last 10 min
 *  (so opening the app on a new device doesn't flash for old answers). */
const FRESH_ANSWER_MS = 10 * 60_000

/** The core's state right now, shared by every core on screen. */
export function useCoreMood(): CoreMood {
  const requests = useStore((s) => s.requests)
  const typing = useSyncExternalStore(subscribe, () => sig.typing, () => false)
  const answeredUntil = useSyncExternalStore(subscribe, () => sig.answeredUntil, () => 0)
  const [, setTick] = useState(0)
  const pending = useMemo(() => requests.filter((r) => r.status === 'pending').map((r) => r.created), [requests])

  // a new answer arrived → answered
  const doneIds = useRef<Set<string> | null>(null)
  useEffect(() => {
    const done = requests.filter((r) => r.status === 'done')
    const prev = doneIds.current
    doneIds.current = new Set(done.map((r) => r.id))
    if (!prev) return
    const now = Date.now()
    const fresh = done.some((r) => !prev.has(r.id) && r.doneAt && Math.abs(now - Date.parse(r.doneAt)) < FRESH_ANSWER_MS)
    if (fresh) markAnswered(now)
  }, [requests])

  const now = Date.now()
  const inputs = { typing, pending, answeredUntil, now }
  const mood = coreMood(inputs)

  // wake up when the state would change by itself (answer flash ends, an ask ages out)
  const wait = nextCoreChange(inputs)
  useEffect(() => {
    if (wait === null) return
    const t = window.setTimeout(() => setTick((n) => n + 1), Math.min(wait + 20, 2 ** 31 - 1))
    return () => window.clearTimeout(t)
  }, [wait, mood])

  return mood
}

// ---- the drawing ----

/** Arc lengths for the outer dial ring (r 18.5): long runs with short gaps, like a dial. */
const DIAL = '20 3 6 3 30 3 6 3'
const ICE = '#e4fbff'
const HOT = '#67e8ff'
const ARC = '#1ccbe8'

/** Outer layer: the dial ring and its spark (turns clockwise). */
const OuterRing = () => (
  <>
    <circle cx="20" cy="20" r="18.5" fill="none" stroke={ARC} strokeOpacity=".55" strokeWidth="1" strokeDasharray={DIAL} transform="rotate(-20 20 20)" />
    <circle cx="29.25" cy="3.98" r="1" fill={ICE} />
  </>
)
/** Middle layer: a faint full ring and a comet arc, bright head at the top, tail fading behind it
 *  (turns anticlockwise, head first). */
const MiddleRing = ({ id }: { id: string }) => (
  <>
    <defs>
      <linearGradient id={`ct${id}`} gradientUnits="userSpaceOnUse" x1="26.5" y1="31.26" x2="20" y2="7">
        <stop offset="0" stopColor={HOT} stopOpacity="0" />
        <stop offset=".7" stopColor={HOT} stopOpacity=".7" />
        <stop offset="1" stopColor={ICE} />
      </linearGradient>
    </defs>
    <circle cx="20" cy="20" r="13" fill="none" stroke={HOT} strokeOpacity=".22" strokeWidth="1" />
    <path d="M26.5 31.26A13 13 0 0 0 20 7" fill="none" stroke={`url(#ct${id})`} strokeWidth="1.6" strokeLinecap="round" />
    <circle cx="20" cy="7" r="1.25" fill={ICE} />
  </>
)
/** Inner layer: a notched ring (turns clockwise, slowest). */
const InnerRing = () => <circle cx="20" cy="20" r="8.5" fill="none" stroke={ARC} strokeOpacity=".6" strokeWidth="1" strokeDasharray="11.3 2 11.3 2 11.3 2 11.3 2" />
const Ticks = () => <path d="M20 .8v2.6M20 36.6v2.6M.8 20h2.6M36.6 20h2.6" stroke={HOT} strokeOpacity=".8" strokeWidth="1.4" strokeLinecap="round" />
const Bloom = ({ id, r = 7 }: { id: string; r?: number }) => (
  <>
    <defs>
      <radialGradient id={`cg${id}`} cx="50%" cy="50%" r="50%">
        <stop offset="0" stopColor={ICE} />
        <stop offset=".55" stopColor={HOT} />
        <stop offset="1" stopColor={ARC} stopOpacity="0" />
      </radialGradient>
    </defs>
    <circle cx="20" cy="20" r={r} fill={`url(#cg${id})`} />
  </>
)
const Heart = () => <circle cx="20" cy="20" r="2.6" fill={ICE} />

/** The core as plain SVG, no motion (icons, the Glance window, the widget). */
export function CoreArt({ size = 28, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden focusable="false">
      <OuterRing />
      <Ticks />
      <MiddleRing id={id} />
      <InnerRing />
      <Bloom id={id} />
      <Heart />
    </svg>
  )
}

/** One stacked layer of the core: its own small drawing, turned as a whole. */
function Layer({ k, children }: { k?: React.Ref<HTMLSpanElement>; children: React.ReactNode }) {
  return (
    <span ref={k} className="core-layer">
      <svg viewBox="0 0 40 40" focusable="false" overflow="visible">
        {children}
      </svg>
    </span>
  )
}

/** Idle ring speeds: outer one turn per 40 s, middle one per 24 s the other way, inner per 60 s. */
const TURN_MS = { outer: 40_000, middle: 24_000, inner: 60_000 }
const SPIN = [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }]
const SPIN_BACK = [{ transform: 'rotate(0deg)' }, { transform: 'rotate(-360deg)' }]
/** True for a mouse or trackpad (tilting toward a finger makes no sense). */
const finePointer = () => typeof matchMedia !== 'undefined' && matchMedia('(hover: hover) and (pointer: fine)').matches

/** The living core. `size` 28 in the Ask bar, 22 in the header. Decorative: hidden from screen readers. */
export function Core({ size = 28, className = '' }: { size?: number; className?: string }) {
  const mood = useCoreMood()
  const reduce = useReduceMotionLive()
  const ambient = useAmbient()
  const visible = usePageVisible()
  const attentive = useAttentive()
  const inFront = visible && attentive
  // idle motion only while Sahaj is using Jarvis; thinking/answered keep going while the window is in front
  const run = !reduce && (ambient || (mood !== 'idle' && inFront))
  const id = useId().replace(/:/g, '')
  const wrap = useRef<HTMLSpanElement>(null)
  const outer = useRef<HTMLSpanElement>(null)
  const middle = useRef<HTMLSpanElement>(null)
  const inner = useRef<HTMLSpanElement>(null)
  const glow = useRef<HTMLSpanElement>(null)
  const ripple = useRef<HTMLSpanElement>(null)
  const anims = useRef<{ rings: Animation[]; glow: Animation } | null>(null)
  const speed = useRef(1)

  // build the animations once (paused); random start angles so two cores never move in step
  useEffect(() => {
    if (reduce || !outer.current?.animate) return
    const ring = (el: HTMLSpanElement | null, ms: number, back = false) => {
      const a = el!.animate(back ? SPIN_BACK : SPIN, { duration: ms, iterations: Infinity })
      a.currentTime = Math.random() * ms
      a.pause()
      return a
    }
    const rings = [ring(outer.current, TURN_MS.outer), ring(middle.current, TURN_MS.middle, true), ring(inner.current, TURN_MS.inner)]
    const g = glow.current!.animate(
      [{ opacity: 0.7, transform: 'scale(0.94)' }, { opacity: 1, transform: 'scale(1.04)' }],
      { duration: 2000, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out' },
    )
    g.pause()
    anims.current = { rings, glow: g }
    speed.current = 1
    return () => {
      rings.forEach((a) => a.cancel())
      g.cancel()
      anims.current = null
    }
  }, [reduce])

  // play / pause (holds its angle, so nothing jumps when it wakes)
  useEffect(() => {
    const a = anims.current
    if (!a) return
    for (const x of [...a.rings, a.glow]) run ? x.play() : x.pause()
  }, [run, reduce])

  // speed: ease between idle and thinking in a few steps over ~0.9 s (no per-frame work)
  useEffect(() => {
    const a = anims.current
    if (!a || !run) return
    const from = speed.current
    const to = CORE_SPEED[mood]
    if (from === to) return
    const steps = 6
    const timers: number[] = []
    for (let i = 1; i <= steps; i++) {
      timers.push(
        window.setTimeout(() => {
          const t = i / steps
          const v = from + (to - from) * (1 - (1 - t) * (1 - t))
          speed.current = v
          a.rings.forEach((x) => x.updatePlaybackRate(v))
          a.glow.updatePlaybackRate(Math.max(1, v / 2))
        }, i * 150),
      )
    }
    return () => timers.forEach((t) => window.clearTimeout(t))
  }, [mood, run])

  // answered: one ripple out from the centre
  useEffect(() => {
    if (mood !== 'answered' || reduce || !ripple.current?.animate) return
    ripple.current.animate(
      [{ opacity: 0.9, transform: 'scale(0.6)' }, { opacity: 0, transform: 'scale(1.9)' }],
      { duration: 900, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' },
    )
  }, [mood, reduce])

  // turns slightly toward the mouse (a CSS transition eases it; no animation loop)
  useEffect(() => {
    if (!run || !finePointer()) return
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !wrap.current) return
      const r = wrap.current.getBoundingClientRect()
      const t = coreTilt(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2))
      wrap.current.style.transform = `perspective(120px) rotateX(${t.rx.toFixed(1)}deg) rotateY(${t.ry.toFixed(1)}deg)`
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    return () => window.removeEventListener('pointermove', onMove)
  }, [run])

  return (
    <span
      ref={wrap}
      aria-hidden
      data-mood={mood}
      className={`core relative inline-block shrink-0 ${className}`}
      style={{ width: size, height: size }}
    >
      <Layer k={outer}>
        <OuterRing />
      </Layer>
      <Layer>
        <Ticks />
      </Layer>
      <Layer k={middle}>
        <MiddleRing id={id} />
      </Layer>
      <Layer k={inner}>
        <InnerRing />
      </Layer>
      <Layer k={glow}>
        <Bloom id={`${id}g`} />
      </Layer>
      <span ref={ripple} className="core-layer core-ripple" />
      <Layer>
        <Heart />
      </Layer>
    </span>
  )
}
