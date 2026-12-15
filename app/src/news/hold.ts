// Fresh news must not move the headline someone is reading. Safari (iPhone and the Mac app) does not
// keep your place when something is added above it, so while a page is scrolled down a refresh waits
// here: the news page offers it as "N new stories", and it goes in by itself back at the top.
import { useEffect, useSyncExternalStore } from 'react'

type Pending = { apply: () => void; fresh: number }
let reading = false
let pending: Pending | null = null
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

/** A refresh has landed: show it now, or keep it until the reader is back at the top. */
export function offerNews(apply: () => void, fresh: number) {
  if (!reading) {
    pending = null
    apply()
  } else pending = { apply, fresh }
  emit()
}

export function showPending() {
  const p = pending
  pending = null
  p?.apply()
  emit()
}

export function setReading(on: boolean) {
  reading = on
  if (!on && pending) showPending()
}

/** How many stories are waiting (0 = none). */
export const freshWaiting = (): number => pending?.fresh ?? 0
export function useFreshWaiting(): number {
  return useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), freshWaiting, () => 0)
}

/** Stories sharing no article with the list on screen (ids change when the news job regroups, links do not). */
export function countFresh(shown: { articles: { url: string }[] }[], next: { articles: { url: string }[] }[]): number {
  const have = new Set(shown.flatMap((s) => s.articles.map((a) => a.url)))
  return next.filter((s) => !s.articles.some((a) => have.has(a.url))).length
}

/** App.tsx: watch the scroller in use (the open page, else home and its news lists). */
export function useHoldNews(page: string | null) {
  useEffect(() => {
    const check = () => {
      const top = page
        ? document.querySelector('[data-page-scroll]')?.scrollTop ?? 0
        : Math.max(0, ...[...document.querySelectorAll('[data-home-scroll], [data-news-list]')].map((e) => e.scrollTop))
      setReading(top > 120)
    }
    check()
    document.addEventListener('scroll', check, { capture: true, passive: true })
    return () => document.removeEventListener('scroll', check, { capture: true })
  }, [page])
}
