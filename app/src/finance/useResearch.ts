// The app's copy of research/stocks.json (written daily by jobs/research.ts). Read-only from
// jarvis-data, at most every 30 minutes; the last good copy is kept in this browser so the page
// still shows numbers offline (with their own fetched dates).
import { useEffect, useSyncExternalStore } from 'react'
import { getToken, readFile } from '../lib/sync'
import type { ResearchFile } from './stockResearch'
import { DATA_REPO_WORD } from '../edition'

interface State {
  file: ResearchFile | null
  error: string | null
  loading: boolean
}
const KEY = 'jarvis.research.v1'
const listeners = new Set<() => void>()
let state: State = { file: cached(), error: null, loading: false }
let last = 0
let pending: Promise<void> | null = null

function cached(): ResearchFile | null {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null
    return raw ? (JSON.parse(raw) as ResearchFile) : null
  } catch {
    return null
  }
}
const set = (p: Partial<State>) => {
  state = { ...state, ...p }
  listeners.forEach((l) => l())
}

export function loadResearch(force = false): Promise<void> {
  if (pending) return pending
  if (!force && Date.now() - last < 30 * 60_000 && state.file) return Promise.resolve()
  if (!getToken()) {
    set({ error: `connect ${DATA_REPO_WORD} in Settings → Sync` })
    return Promise.resolve()
  }
  last = Date.now()
  set({ loading: true })
  pending = readFile<ResearchFile>('research/stocks.json')
    .then(({ data }) => {
      if (data) {
        set({ file: data, error: null })
        try {
          localStorage.setItem(KEY, JSON.stringify(data))
        } catch {
          /* full: keep the in-memory copy */
        }
      } else set({ error: 'the research job has not run yet' })
    })
    .catch((e: Error) => set({ error: e.message }))
    .finally(() => {
      set({ loading: false })
      pending = null
    })
  return pending
}

export function useResearch(): State {
  useEffect(() => {
    void loadResearch()
  }, [])
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}
