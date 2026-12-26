// One file the research jobs write to jarvis-data, read-only in the app: at most every 30 minutes, with the last good
// copy kept in this browser so the page still shows it offline (every figure carries its own date). These files are
// built from Sahaj's holdings and watchlist, so the friend's copy never asks for them (api/_lib/feeds.js).
import { useEffect, useSyncExternalStore } from 'react'
import { feedMissing, feedsReady, readFeed } from '../lib/feeds'
import { IS_JARVIS } from '../edition'

export interface FeedState<T> {
  file: T | null
  error: string | null
  loading: boolean
}

export function feedFile<T>(path: string, key: string, job: string) {
  const cached = (): T | null => {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
      return raw ? (JSON.parse(raw) as T) : null
    } catch {
      return null
    }
  }
  const listeners = new Set<() => void>()
  let state: FeedState<T> = { file: cached(), error: null, loading: false }
  let last = 0
  let pending: Promise<void> | null = null
  const set = (p: Partial<FeedState<T>>) => {
    state = { ...state, ...p }
    listeners.forEach((l) => l())
  }
  const load = (force = false): Promise<void> => {
    if (pending) return pending
    if (!force && Date.now() - last < 30 * 60_000 && state.file) return Promise.resolve()
    if (!IS_JARVIS) {
      set({ error: 'company research is not part of this app' })
      return Promise.resolve()
    }
    if (!feedsReady()) {
      set({ error: feedMissing(job) })
      return Promise.resolve()
    }
    last = Date.now()
    set({ loading: true })
    pending = readFeed<T>(path)
      .then(({ data }) => {
        if (data) {
          set({ file: data, error: null })
          try {
            localStorage.setItem(key, JSON.stringify(data))
          } catch {
            /* full: keep the in-memory copy */
          }
        } else set({ error: feedMissing(job) })
      })
      .catch((e: Error) => set({ error: e.message }))
      .finally(() => {
        set({ loading: false })
        pending = null
      })
    return pending
  }
  const subscribe = (l: () => void) => {
    listeners.add(l)
    return () => void listeners.delete(l)
  }
  const use = (): FeedState<T> => {
    useEffect(() => {
      void load()
    }, [])
    return useSyncExternalStore(subscribe, () => state, () => state)
  }
  return { load, use }
}
