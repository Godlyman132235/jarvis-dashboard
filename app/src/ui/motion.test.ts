import { describe, expect, it } from 'vitest'
import { capDpr, lerp, makeParticles, motionLevel, particleCount, presetsFor, riseGroup, riseIn, scanTiming, smoothing, stepGlow, stepParticle } from './motion'

describe('card glow easing', () => {
  it('lerp moves a fraction of the way', () => {
    expect(lerp(0, 100, 0.18)).toBeCloseTo(18)
    expect(lerp(50, 50, 0.5)).toBe(50)
  })

  it('moves 18% per 60 Hz frame and the same distance per second at 120 Hz', () => {
    expect(smoothing(1000 / 60)).toBeCloseTo(0.18)
    const twoHalfFrames = 1 - (1 - smoothing(1000 / 120)) ** 2
    expect(twoHalfFrames).toBeCloseTo(0.18)
  })

  it('caps a long pause so the light never overshoots', () => {
    expect(smoothing(5000)).toBe(smoothing(100))
    expect(smoothing(5000)).toBeLessThanOrEqual(1)
    expect(smoothing(-10)).toBe(0)
  })

  it('eases toward the pointer and settles (loop can stop)', () => {
    let p = { x: 0, y: 0 }
    const target = { x: 200, y: 80 }
    const first = stepGlow(p, target, 1000 / 60)
    expect(first.settled).toBe(false)
    expect(first.x).toBeCloseTo(36)
    let frames = 0
    let s = first
    while (!s.settled && frames < 200) {
      p = s
      s = stepGlow(p, target, 1000 / 60)
      frames++
    }
    expect(s.settled).toBe(true)
    expect(s).toMatchObject(target) // snaps exactly onto the target when settled
    expect(frames).toBeLessThan(60) // under a second at 60 fps
  })

  it('is settled at once when already on the target', () => {
    expect(stepGlow({ x: 10, y: 10 }, { x: 10.2, y: 9.9 }, 16).settled).toBe(true)
  })
})

describe('motion presets', () => {
  it('picks none for reduced motion, light under 768px, full otherwise', () => {
    expect(motionLevel(true, false)).toBe('none')
    expect(motionLevel(true, true)).toBe('none')
    expect(motionLevel(false, true)).toBe('light')
    expect(motionLevel(false, false)).toBe('full')
  })

  it('reduced motion is opacity only (no scale, slide, height or layout)', () => {
    const p = presetsFor('none')
    for (const k of ['popup', 'hoverCard', 'listItem', 'drawer', 'page', 'scrim'] as const) {
      for (const state of [p[k].initial, p[k].animate, p[k].exit]) {
        const keys = Object.keys(state).filter((x) => x !== 'transition')
        expect(keys).toEqual(['opacity'])
      }
    }
    expect(p.listItem.layout).toBe(false)
  })

  it('popups spring from 96% on desktop and do not scale on phones', () => {
    expect(presetsFor('full').popup.initial).toMatchObject({ opacity: 0, scale: 0.96 })
    expect(presetsFor('full').popup.animate.transition).toMatchObject({ type: 'spring' })
    expect(presetsFor('light').popup.initial).not.toHaveProperty('scale')
  })

  it('exits are quicker than entrances', () => {
    const p = presetsFor('full')
    const exitDur = (p.popup.exit.transition as { duration: number }).duration
    expect(exitDur).toBeLessThanOrEqual(0.15)
  })

  it('list rows keep layout animation so siblings slide instead of jumping', () => {
    expect(presetsFor('full').listItem.layout).toBe('position')
    expect(presetsFor('light').listItem.layout).toBe('position')
  })
})

describe('ambient motion helpers (UI stage 2)', () => {
  it('gives each card its own scan timing, 8–12 s apart, first pass within 8 s, stable across loads', () => {
    const ids = ['todo', 'portfolio', 'finance', 'map', 'world', 'schedule', 'habits']
    const ts = ids.map(scanTiming)
    for (const t of ts) {
      expect(t.every).toBeGreaterThanOrEqual(8)
      expect(t.every).toBeLessThanOrEqual(12)
      expect(t.delay).toBeGreaterThanOrEqual(0)
      expect(t.delay).toBeLessThanOrEqual(8)
    }
    expect(scanTiming('map')).toEqual(scanTiming('map'))
    expect(new Set(ts.map((t) => `${t.every}/${t.delay}`)).size).toBeGreaterThan(4)
  })

  it('caps canvas sharpness at 2x and never goes below 1x', () => {
    expect(capDpr(3)).toBe(2)
    expect(capDpr(1.5)).toBe(1.5)
    expect(capDpr(undefined)).toBe(1)
    expect(capDpr(0)).toBe(1)
  })

  it('never draws more than 60 particles, and half as many on phones', () => {
    expect(particleCount(3840, 2160, false)).toBe(60)
    expect(particleCount(1470, 895, false)).toBe(60)
    expect(particleCount(390, 844, true)).toBe(Math.round(Math.round((390 * 844) / 22000) / 2))
    expect(particleCount(390, 844, true)).toBeLessThanOrEqual(30)
    expect(particleCount(0, 0, false)).toBe(0)
  })

  it('scatters particles inside the area with soft sizes and brightness', () => {
    let i = 0
    const seq = [0, 0.25, 0.5, 0.75, 0.99]
    const ps = makeParticles(20, 800, 600, () => seq[i++ % seq.length])
    expect(ps).toHaveLength(20)
    for (const p of ps) {
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x).toBeLessThan(800)
      expect(p.r).toBeGreaterThanOrEqual(0.5)
      expect(p.r).toBeLessThanOrEqual(1.6)
      expect(p.a).toBeLessThanOrEqual(0.5)
      expect(p.vy).toBeLessThan(0) // always rising
    }
  })

  it('moves a particle slowly and wraps it at the edges', () => {
    const p = { x: 100, y: 100, r: 1, a: 0.3, vx: 2, vy: -4, tw: 0 }
    const q = stepParticle(p, 0.5, 800, 600)
    expect(q.x).toBeCloseTo(101)
    expect(q.y).toBeCloseTo(98)
    expect(stepParticle({ ...p, y: -3.9 }, 0.1, 800, 600).y).toBe(604) // off the top → back in at the bottom
    expect(stepParticle({ ...p, x: 803.9 }, 0.1, 800, 600).x).toBe(-4) // off the right → back in on the left
  })

  it('rise-in ends with no filter, so glass cards inside keep their blur', () => {
    expect(riseIn.hidden).toMatchObject({ opacity: 0, y: 12 })
    expect(riseIn.show.transitionEnd.filter).toBe('none')
    expect(riseGroup.show.transition.staggerChildren).toBe(0.04)
  })
})
