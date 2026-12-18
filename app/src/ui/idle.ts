import { useSyncExternalStore } from 'react'

/**
 * "Nobody has touched Jarvis for a while." After IDLE_MS with no mouse, keyboard, touch, scroll or wheel,
 * the moving look (haze, particles, scan lines, the core, the ticker tape) holds still, and it carries on from
 * where it was at the next movement. Anything moving makes the Mac redraw the whole frosted-glass window
 * (measured 18 Dec 2026: about 37 on Activity Monitor's energy scale moving, about 3 still), so this is most of
 * the app's energy while it sits open untouched (Sahaj chose this, 18 Dec 2026). Data keeps updating.
 */
export const IDLE_MS = 2 * 60_000

const EVENTS = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll', 'focus'] as const

export interface IdleWatch {
  idle: () => boolean
  subscribe: (l: () => void) => () => void
}

/** Watches `target` for activity. `now` and the timers are injectable so tests can run the clock. */
export function createIdleWatch(
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  ms = IDLE_MS,
  now: () => number = Date.now,
): IdleWatch {
  const listeners = new Set<() => void>()
  let last = now()
  let idle = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const tell = () => listeners.forEach((l) => l())
  const check = () => {
    const left = last + ms - now()
    if (left > 0) timer = setTimeout(check, left) // moved since this was set: look again when the rest is up
    else {
      timer = undefined
      idle = true
      tell()
    }
  }
  // cheap on every mouse move: note the time; only the first move after a still spell wakes anything
  const poke = () => {
    last = now()
    if (idle) {
      idle = false
      tell()
    }
    if (timer === undefined) timer = setTimeout(check, ms)
  }
  return {
    idle: () => idle,
    subscribe(l) {
      if (!listeners.size) {
        for (const e of EVENTS) target.addEventListener(e, poke, { capture: true, passive: true })
        last = now()
        idle = false
        timer = setTimeout(check, ms)
      }
      listeners.add(l)
      return () => {
        listeners.delete(l)
        if (listeners.size) return
        for (const e of EVENTS) target.removeEventListener(e, poke, { capture: true })
        clearTimeout(timer)
        timer = undefined
      }
    },
  }
}

const watch = typeof window !== 'undefined' ? createIdleWatch(window) : null

/** True after two minutes with nobody touching Jarvis. */
export function useIdle(): boolean {
  return useSyncExternalStore(watch?.subscribe ?? (() => () => {}), () => !!watch?.idle(), () => false)
}
