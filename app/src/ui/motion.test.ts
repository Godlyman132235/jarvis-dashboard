import { describe, expect, it } from 'vitest'
import { lerp, motionLevel, presetsFor, smoothing, stepGlow } from './motion'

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
