// News in the app: read-only from jarvis-data (written hourly by jobs/news.ts and daily by the
// summary task). On the Mac before the first job run, `npm run dev` builds the same stories live
// at /api/news. Last good copy is kept in this browser; a failed refresh marks it stale.
import { useEffect, useSyncExternalStore } from 'react'
import { getToken, listDir, readFile } from '../lib/sync'
import type { Outlet, Story } from './core'
import { unratedOutlet } from './collect'

export interface Summary {
  short: string
  long?: string | null
  framing?: { left?: string | null; right?: string | null } | null
  sentiment?: number | null
  sentimentReason?: string | null
  sources: { outlet: string; url: string }[]
  written: string
}

interface Meta {
  built: string
  feeds: { outlet: string; ok: boolean; count: number; error?: string }[]
  extraOutlets?: Record<string, string>
  sentiment?: string
}

interface NewsState {
  stories: Story[]
  outlets: Map<string, Outlet>
  meta: Meta | null
  source: 'jarvis-data' | 'live (Mac dev server)' | null
  error: string | null
  stale: boolean
  loading: boolean
  /** story ids that have a summary file */
  summarised: Set<string>
}

const KEY = 'jarvis.news.v1'
const SKEY = 'jarvis.summaries.v1'
const listeners = new Set<() => void>()
let state: NewsState = fromCache()
let summaries: Record<string, Summary> = loadSummaries()

function fromCache(): NewsState {
  const empty: NewsState = { stories: [], outlets: new Map(), meta: null, source: null, error: null, stale: false, loading: false, summarised: new Set() }
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null
    if (!raw) return empty
    const c = JSON.parse(raw)
    return { ...empty, stories: c.stories, outlets: withExtras(c.outlets, c.meta), meta: c.meta, source: c.source, summarised: new Set(c.summarised ?? []), stale: true }
  } catch {
    return empty
  }
}
function loadSummaries(): Record<string, Summary> {
  try {
    return JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(SKEY)) || '{}')
  } catch {
    return {}
  }
}
function withExtras(list: Outlet[], meta: Meta | null): Map<string, Outlet> {
  const m = new Map(list.map((o) => [o.id, o]))
  for (const [id, name] of Object.entries(meta?.extraOutlets ?? {})) if (!m.has(id)) m.set(id, unratedOutlet(id, name))
  return m
}
function set(patch: Partial<NewsState>) {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}
function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ stories: state.stories, outlets: [...state.outlets.values()].filter((o) => !o.id.startsWith('av:')), meta: state.meta, source: state.source, summarised: [...state.summarised] }))
  } catch {
    /* storage full: keep in memory */
  }
}

let running: Promise<void> | null = null
let lastRun = 0

export function refreshNews(): Promise<void> {
  if (running) return running
  lastRun = Date.now()
  set({ loading: true })
  running = (async () => {
    try {
      let got = false
      if (getToken()) {
        const [s, o, m, names] = await Promise.all([
          readFile<Story[]>('news/stories.json'),
          readFile<Outlet[]>('news/outlets.json'),
          readFile<Meta>('news/meta.json'),
          listDir('news/summaries').catch(() => [] as string[]),
        ])
        if (s.data?.length && o.data?.length) {
          set({ stories: s.data, outlets: withExtras(o.data, m.data), meta: m.data, source: 'jarvis-data', summarised: new Set(names.map((n) => n.replace(/\.json$/, ''))), error: null, stale: false })
          got = true
        }
      }
      if (!got) {
        // before the first job run: the Mac dev server builds stories live (not on the live site)
        const r = await fetch('/api/news', { cache: 'no-store' }).catch(() => null)
        const body = r?.ok ? await r.json().catch(() => null) : null
        if (body?.stories) {
          set({ stories: body.stories, outlets: withExtras(body.outlets, body.meta), meta: body.meta, source: 'live (Mac dev server)', error: null, stale: false })
          got = true
        }
      }
      if (!got) set({ error: getToken() ? 'the news job has not run yet' : 'connect jarvis-data in Settings → Sync', stale: state.stories.length > 0 })
      else persist()
    } catch (e) {
      set({ error: (e as Error).message, stale: state.stories.length > 0 })
    } finally {
      set({ loading: false })
      running = null
    }
  })()
  return running
}

export function useNews(): NewsState {
  useEffect(() => {
    if (Date.now() - lastRun > 10 * 60_000) void refreshNews()
    const t = window.setInterval(() => document.visibilityState === 'visible' && void refreshNews(), 15 * 60_000)
    return () => window.clearInterval(t)
  }, [])
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

// ---------- summaries (written once a day by the summary task; fetched only when shown) ----------
const sListeners = new Set<() => void>()
const inflight = new Set<string>()
let sVersion = 0

async function fetchSummary(id: string) {
  if (inflight.has(id) || summaries[id] || !state.summarised.has(id) || !getToken()) return
  inflight.add(id)
  try {
    const { data } = await readFile<Summary>(`news/summaries/${id}.json`)
    if (data?.short) {
      summaries = { ...summaries, [id]: data }
      const keys = Object.keys(summaries)
      if (keys.length > 400) for (const k of keys.slice(0, keys.length - 400)) delete summaries[k]
      try {
        localStorage.setItem(SKEY, JSON.stringify(summaries))
      } catch {
        /* full */
      }
      sVersion++
      sListeners.forEach((l) => l())
    }
  } catch {
    /* shown without a summary: the feed's own description is used */
  } finally {
    inflight.delete(id)
  }
}

export function useSummary(id: string): Summary | null {
  useEffect(() => void fetchSummary(id), [id])
  useSyncExternalStore(
    (l) => {
      sListeners.add(l)
      return () => sListeners.delete(l)
    },
    () => sVersion,
  )
  return summaries[id] ?? null
}

// ---------- the ticker picked on the portfolio chart (filters finance news) ----------
let picked: string | null = null
const pListeners = new Set<() => void>()
export function pickTicker(t: string | null) {
  picked = picked === t ? null : t
  pListeners.forEach((l) => l())
}
export function usePickedTicker(): string | null {
  return useSyncExternalStore(
    (l) => {
      pListeners.add(l)
      return () => pListeners.delete(l)
    },
    () => picked,
  )
}
