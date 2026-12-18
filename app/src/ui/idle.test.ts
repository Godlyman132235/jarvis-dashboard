import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createIdleWatch, IDLE_MS } from './idle'

const MS = 1000
const ACTIVITY = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll', 'focus'] as const

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('IDLE_MS', () => {
  it('is two minutes', () => {
    expect(IDLE_MS).toBe(120000)
  })
})

describe('createIdleWatch', () => {
  it('becomes idle after ms with no activity, and calls the listener once at that moment', () => {
    const target = new EventTarget()
    const watch = createIdleWatch(target, MS, () => Date.now())
    const listener = vi.fn()
    watch.subscribe(listener)

    expect(watch.idle()).toBe(false)
    vi.advanceTimersByTime(MS - 1)
    expect(watch.idle()).toBe(false)
    expect(listener).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(watch.idle()).toBe(true)
    expect(listener).toHaveBeenCalledOnce()
  })

  it('activity resets the countdown', () => {
    const target = new EventTarget()
    const watch = createIdleWatch(target, MS, () => Date.now())
    const listener = vi.fn()
    watch.subscribe(listener)

    vi.advanceTimersByTime(600)
    target.dispatchEvent(new Event('pointermove'))

    vi.advanceTimersByTime(900) // now at 1500ms
    expect(watch.idle()).toBe(false)

    vi.advanceTimersByTime(100) // now at 1600ms: 1000ms since the last move
    expect(watch.idle()).toBe(true)
    expect(listener).toHaveBeenCalledOnce()
  })

  it('wakes on a keydown, calling the listener once, and ignores later moves', () => {
    const target = new EventTarget()
    const watch = createIdleWatch(target, MS, () => Date.now())
    const listener = vi.fn()
    watch.subscribe(listener)

    vi.advanceTimersByTime(MS)
    expect(watch.idle()).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)

    target.dispatchEvent(new Event('keydown'))
    expect(watch.idle()).toBe(false)
    expect(listener).toHaveBeenCalledTimes(2)

    for (let i = 0; i < 50; i++) target.dispatchEvent(new Event('pointermove'))
    expect(watch.idle()).toBe(false)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it.each(ACTIVITY)('a %s wakes it up', (kind) => {
    const target = new EventTarget()
    const watch = createIdleWatch(target, MS, () => Date.now())
    watch.subscribe(() => {})

    vi.advanceTimersByTime(MS)
    expect(watch.idle()).toBe(true)

    target.dispatchEvent(new Event(kind))
    expect(watch.idle()).toBe(false)
  })

  it('removes its listeners and timer when the last subscriber leaves', () => {
    const target = new EventTarget()
    const removeSpy = vi.spyOn(target, 'removeEventListener')
    const watch = createIdleWatch(target, MS, () => Date.now())
    const listener = vi.fn()
    const unsubscribe = watch.subscribe(listener)

    unsubscribe()
    expect(removeSpy).toHaveBeenCalledTimes(7)

    vi.advanceTimersByTime(MS * 5)
    expect(listener).not.toHaveBeenCalled()
  })

  it('starts fresh when subscribed again after a full unsubscribe', () => {
    const target = new EventTarget()
    const watch = createIdleWatch(target, MS, () => Date.now())
    const listener = vi.fn()
    const unsubscribe = watch.subscribe(listener)

    vi.advanceTimersByTime(MS)
    expect(watch.idle()).toBe(true)
    unsubscribe()

    watch.subscribe(listener)
    expect(watch.idle()).toBe(false)

    vi.advanceTimersByTime(MS - 1)
    expect(watch.idle()).toBe(false)

    vi.advanceTimersByTime(1)
    expect(watch.idle()).toBe(true)
  })
})
