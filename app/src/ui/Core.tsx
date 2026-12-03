import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useStore } from '../lib/store'
import {
  ANSWERED_MS, CORE_SPEED, breath, coreEase, coreMood, coreTilt, lerp, nextCoreChange, smoothing, usePageVisible, useReduceMotionLive,
  type CoreMood,
} from './motion'

/**
 * The living core (DESIGN.md "The Living Core", icon A "Dial core" from the approved mock-ups).
 * Three thin rings (the outer one broken like a dial) turning at different speeds, four ticks and an
 * ice-white centre. One shared mood for every core on screen:
 *   idle      breathes on a 4 s cycle, rings turn slowly;
 *   thinking  spins up while Sahaj types or an ask was sent in the last 30 min;
 *   answered  a soft flash when Jarvis's answer arrives, then it winds back down to idle.
 * Only transform and opacity move. Reduce motion: no movement at all; the centre is just brighter
 * while thinking. Paused while the window is hidden.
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

/** The core as plain SVG, no motion (icons, the Glance window, the widget and reduced motion). */
export function CoreArt({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" className={className} aria-hidden focusable="false">
      <CoreParts id={useId().replace(/:/g, '')} />
    </svg>
  )
}

interface PartRefs {
  outer?: React.Ref<SVGGElement>
  middle?: React.Ref<SVGGElement>
  glow?: React.Ref<SVGGElement>
  flash?: React.Ref<SVGCircleElement>
}

function CoreParts({ id, refs = {} }: { id: string; refs?: PartRefs }) {
  return (
    <>
      <defs>
        <radialGradient id={`cg${id}`} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#e4fbff" />
          <stop offset=".55" stopColor="#67e8ff" />
          <stop offset="1" stopColor="#1ccbe8" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* outer dial ring + ticks at 12, 3, 6 and 9 */}
      <g ref={refs.outer} className="core-spin">
        <circle cx="20" cy="20" r="18.5" fill="none" stroke="#1ccbe8" strokeOpacity=".55" strokeWidth="1" strokeDasharray={DIAL} transform="rotate(-20 20 20)" />
      </g>
      <path d="M20 .8v2.6M20 36.6v2.6M.8 20h2.6M36.6 20h2.6" stroke="#67e8ff" strokeOpacity=".8" strokeWidth="1.4" strokeLinecap="round" />
      {/* middle ring with one gap, turning the other way */}
      <g ref={refs.middle} className="core-spin">
        <circle cx="20" cy="20" r="13" fill="none" stroke="#67e8ff" strokeOpacity=".85" strokeWidth="1.2" strokeDasharray="58 6" transform="rotate(35 20 20)" />
      </g>
      <circle cx="20" cy="20" r="8.5" fill="none" stroke="#1ccbe8" strokeOpacity=".5" strokeWidth="1" />
      {/* the centre: bloom (breathes) and the ice-white heart */}
      <g ref={refs.glow} className="core-glow">
        <circle cx="20" cy="20" r="7" fill={`url(#cg${id})`} />
      </g>
      <circle ref={refs.flash} cx="20" cy="20" r="9" fill={`url(#cg${id})`} opacity="0" className="core-spin" />
      <circle cx="20" cy="20" r="2.6" fill="#e4fbff" />
    </>
  )
}

/** Base ring speeds at idle, degrees per second: outer one turn per 40 s, middle one per 24 s the other way. */
const OUTER_DPS = 9
const MIDDLE_DPS = -15
/** True for a mouse or trackpad (tilting toward a finger makes no sense). */
const finePointer = () => typeof matchMedia !== 'undefined' && matchMedia('(hover: hover) and (pointer: fine)').matches

/** The living core. `size` 28 in the Ask bar, 22 in the header. Decorative: hidden from screen readers. */
export function Core({ size = 28, className = '' }: { size?: number; className?: string }) {
  const mood = useCoreMood()
  const reduce = useReduceMotionLive()
  const visible = usePageVisible()
  const id = useId().replace(/:/g, '')
  const wrap = useRef<HTMLSpanElement>(null)
  const outer = useRef<SVGGElement>(null)
  const middle = useRef<SVGGElement>(null)
  const glow = useRef<SVGGElement>(null)
  const flash = useRef<SVGCircleElement>(null)
  const moodRef = useRef(mood)
  useEffect(() => {
    moodRef.current = mood
  }, [mood])
  // ring angles and speed survive pauses and state changes, so nothing ever jumps
  const st = useRef({ seen: 'idle' as CoreMood, flashAt: 0, a: Math.random() * 360, b: Math.random() * 360, speed: 1, t: 0, rx: 0, ry: 0, tx: 0, ty: 0 })

  useEffect(() => {
    if (reduce || !visible) return
    const s = st.current
    const tilt = finePointer()
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !wrap.current) return
      const r = wrap.current.getBoundingClientRect()
      const t = coreTilt(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2))
      s.tx = t.rx
      s.ty = t.ry
    }
    if (tilt) window.addEventListener('pointermove', onMove, { passive: true })
    let raf = 0
    let last = performance.now()
    const frame = (nowMs: number) => {
      const dt = Math.min(100, nowMs - last)
      last = nowMs
      const m = moodRef.current
      if (m !== s.seen) {
        if (m === 'answered') s.flashAt = nowMs
        s.seen = m
      }
      s.speed = coreEase(s.speed, CORE_SPEED[m], dt)
      s.a = (s.a + (OUTER_DPS * s.speed * dt) / 1000) % 360
      s.b = (s.b + (MIDDLE_DPS * s.speed * dt) / 1000) % 360
      // breathing: 4 s at rest, quicker as it spins up
      const period = 4000 / Math.max(1, s.speed / 2)
      s.t += dt * (4000 / period)
      const br = breath(s.t, 4000)
      const spun = Math.min(1, (s.speed - 1) / 5) // 0 at idle, 1 at full thinking speed
      outer.current?.style.setProperty('transform', `rotate(${s.a.toFixed(2)}deg)`)
      middle.current?.style.setProperty('transform', `rotate(${s.b.toFixed(2)}deg)`)
      if (glow.current) {
        glow.current.style.opacity = (0.7 + 0.3 * Math.max(br, spun)).toFixed(3)
        glow.current.style.transform = `scale(${(0.94 + 0.1 * br + 0.08 * spun).toFixed(3)})`
      }
      if (flash.current) {
        const p = s.flashAt ? (nowMs - s.flashAt) / 900 : 1 // flash fades over 0.9 s
        flash.current.style.opacity = p < 1 ? (0.9 * (1 - p) * (1 - p)).toFixed(3) : '0'
        flash.current.style.transform = `scale(${(1 + 0.9 * Math.min(1, p)).toFixed(3)})`
      }
      if (tilt && wrap.current) {
        const k = smoothing(dt, 0.08)
        s.rx = lerp(s.rx, s.tx, k)
        s.ry = lerp(s.ry, s.ty, k)
        wrap.current.style.transform = `perspective(120px) rotateX(${s.rx.toFixed(2)}deg) rotateY(${s.ry.toFixed(2)}deg)`
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', onMove)
      // hand back to the still drawing (reduce motion switched on, or the window hidden)
      for (const el of [glow.current, flash.current, wrap.current]) el?.removeAttribute('style')
      if (wrap.current) Object.assign(wrap.current.style, { width: `${size}px`, height: `${size}px` })
    }
  }, [reduce, visible, size])

  return (
    <span
      ref={wrap}
      aria-hidden
      data-mood={mood}
      className={`core inline-grid shrink-0 place-items-center ${className}`}
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox="0 0 40 40" focusable="false" overflow="visible">
        <CoreParts id={id} refs={{ outer, middle, glow, flash }} />
      </svg>
    </span>
  )
}
