import { motion, useMotionValue, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react'
import { useEffect, useRef, useSyncExternalStore, type RefObject } from 'react'
import { capDpr, glowAllowed, makeParticles, onPointerGone, particleCount, pointerLights, stepParticle, useAmbient, type Particle } from './motion'

/**
 * The layers behind every card (DESIGN.md, Elevation & Depth), back to front:
 * haze (a slow cyan drift + one canvas of at most 60 particles, 0.2x scroll), dot grid (0.5x scroll),
 * cursor light (420px, mouse only). Fixed, pointer-events off, no blur anywhere (only cards blur).
 * Reduce motion: the haze and dots stay, still; no particles, no cursor light, no parallax.
 * The drift and the particles keep going while another window or screen is in use; only a hidden window pauses them.
 * The cursor light goes out when the mouse leaves or another window is in use.
 */
export function Backdrop({ scroller }: { scroller: RefObject<HTMLDivElement | null> }) {
  const reduce = !!useReducedMotion()
  const ambient = useAmbient()
  // marks the page while another window is in use, so index.css can put out the keyboard-focus card edge
  useEffect(() => {
    const mark = () => document.documentElement.toggleAttribute('data-away', !document.hasFocus())
    mark()
    window.addEventListener('focus', mark)
    window.addEventListener('blur', mark)
    return () => {
      window.removeEventListener('focus', mark)
      window.removeEventListener('blur', mark)
    }
  }, [])
  const { scrollY } = useScroll({ container: scroller })
  // parallax: the haze moves at 0.2x the scroll (capped), the dots at 0.5x (wrapped to one 22px tile, so no edge shows)
  const hazeY = useTransform(scrollY, (v) => (reduce ? 0 : -Math.min(v * 0.2, 240)))
  const dotsY = useTransform(scrollY, (v) => (reduce ? 0 : -((v * 0.5) % 22)))

  return (
    <div aria-hidden className="backdrop pointer-events-none fixed inset-0 z-0 overflow-hidden" data-paused={ambient ? undefined : ''}>
      <motion.div className="absolute inset-x-0 -top-[10%] h-[130%]" style={{ y: hazeY }}>
        <div className="backdrop-haze absolute inset-0" />
        {!reduce && <Particles run={ambient} />}
      </motion.div>
      <motion.div className="backdrop-dots absolute inset-x-0 top-0 h-[calc(100%+22px)]" style={{ y: dotsY }} />
      {!reduce && <CursorLight />}
    </div>
  )
}

/** One canvas, at most 60 dots, sharpness capped at 2x, drawn at 30 fps (they move a few px a second). */
function Particles({ run }: { run: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const state = useRef<{ ps: Particle[]; w: number; h: number; dpr: number }>({ ps: [], w: 0, h: 0, dpr: 1 })

  // size the canvas and (re)scatter the dots when the window changes size
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const fit = () => {
      const w = c.clientWidth
      const h = c.clientHeight
      const dpr = capDpr(window.devicePixelRatio)
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
      state.current = { ps: makeParticles(particleCount(window.innerWidth, window.innerHeight, window.innerWidth < 768), w, h), w, h, dpr }
      draw(c, state.current)
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(c)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    const c = ref.current
    if (!c || !run) return
    let raf = 0
    let last = 0
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame)
      if (now - last < 33) return // ~30 fps is plenty for a slow drift
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 0
      last = now
      const s = state.current
      s.ps = s.ps.map((p) => stepParticle(p, dt, s.w, s.h))
      draw(c, s)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [run])

  return <canvas ref={ref} className="absolute inset-0 h-full w-full" />
}

function draw(c: HTMLCanvasElement, s: { ps: Particle[]; dpr: number }) {
  const ctx = c.getContext('2d')
  if (!ctx) return
  ctx.setTransform(s.dpr, 0, 0, s.dpr, 0, 0)
  ctx.clearRect(0, 0, c.width, c.height)
  for (const p of s.ps) {
    ctx.globalAlpha = p.a * (0.65 + 0.35 * Math.sin(p.tw))
    ctx.fillStyle = '#67e8ff'
    ctx.beginPath()
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
    ctx.fill()
  }
}

const FINE = '(hover: hover) and (pointer: fine) and (min-width: 768px)'
const subscribeFine = (l: () => void) => {
  const q = matchMedia(FINE)
  q.addEventListener('change', l)
  return () => q.removeEventListener('change', l)
}

/** A soft light about 420px wide that follows the mouse behind the cards. Off on touch and small screens. */
function CursorLight() {
  const fine = useSyncExternalStore(subscribeFine, glowAllowed, () => false)
  const x = useMotionValue(-1000)
  const y = useMotionValue(-1000)
  const on = useMotionValue(0)
  const sx = useSpring(x, { stiffness: 140, damping: 26, mass: 0.6 })
  const sy = useSpring(y, { stiffness: 140, damping: 26, mass: 0.6 })
  const opacity = useSpring(on, { stiffness: 80, damping: 20 })

  useEffect(() => {
    if (!fine) return
    const move = (e: PointerEvent) => {
      if (!pointerLights(e)) return
      if (on.get() === 0) {
        sx.jump(e.clientX) // appear under the pointer, not slide in from the corner
        sy.jump(e.clientY)
      }
      x.set(e.clientX)
      y.set(e.clientY)
      on.set(1)
    }
    window.addEventListener('pointermove', move, { passive: true })
    const unwatch = onPointerGone(() => on.set(0))
    return () => {
      window.removeEventListener('pointermove', move)
      unwatch()
    }
  }, [fine, x, y, on, sx, sy])

  if (!fine) return null
  return (
    <motion.div
      className="backdrop-cursor absolute -top-[420px] -left-[420px] h-[840px] w-[840px]"
      style={{ x: sx, y: sy, opacity }}
    />
  )
}
