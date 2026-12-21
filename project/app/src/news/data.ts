// News in the app: read-only from jarvis-data (written hourly by jobs/news.ts and daily by the
// summary task). On the Mac before the first job run, `npm run dev` builds the same stories live
// at /api/news. Last good copy is kept in this browser; a failed refresh marks it stale.
import { useEffect, useSyncExternalStore } from 'react'
import { readFile } from '../lib/sync'
import { addDays, todayPerth } from '../lib/dates'
import { tickersIn, unratedOutlet, type Outlet, type Read, type Story, type WatchName } from './core'
import { freeStories } from './paywall'
import { IS_JARVIS } from '../edition'
import { feedMissing, feedsReady, readFeed } from '../lib/feeds'
import { getState } from '../lib/store'
import { countFresh, offerNews } from './hold'

export interface Summary {
  short: string
  long?: string | null
  framing?: { left?: string | null; right?: string | null } | null
  sentiment?: number | null
  sentimentReason?: string | null
  /** Claude's read of each article (finance stories with no Alpha Vantage score): one dot per source */
  perSource?: { url: string; outlet: string; sentiment: number }[] | null
  sources: { outlet: string; url: string }[]
  written: string
}

/**
 * Dashboard: the shared stories arrive with no ticker tags (those came from Sahaj's holdings and
 * watchlist, api/_lib/feeds.js), so tag them again from this person's own holdings and watchlist.
 */
export function ownTickers(stories: Story[], st = getState()): Story[] {
  const names = new Map<string, WatchName>()
  for (const w of st.watch) if (w.ticker) names.set(w.ticker.toUpperCase(), { ticker: w.ticker, name: w.name })
  for (const l of st.lots) if (!names.has(l.ticker.toUpperCase())) names.set(l.ticker.toUpperCase(), { ticker: l.ticker, name: l.ticker })
  const watch = [...names.values()]
  return stories.map((s) => ({ ...s, tickers: watch.length ? tickersIn(s.articles.map((a) => a.headline).join(' · '), watch) : [] }))
}

export interface Meta {
  built: string
  stale?: boolean
  avAt?: string | null
  avNote?: string | null
  avScored?: number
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
const RKEY = 'jarvis.scores.v1'
const listeners = new Set<() => void>()
let state: NewsState = fromCache()
let summaries: Record<string, Summary> = loadSaved(SKEY)
let reads: ReadonlyMap<string, Read> = new Map(Object.entries(loadSaved<Read>(RKEY)))

function fromCache(): NewsState {
  const empty: NewsState = { stories: [], outlets: new Map(), meta: null, source: null, error: null, stale: false, loading: false, summarised: new Set() }
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null
    if (!raw) return empty
    const c = JSON.parse(raw)
    const outlets = withExtras(c.outlets, c.meta)
    return { ...empty, stories: freeStories(c.stories as Story[], outlets), outlets, meta: c.meta, source: c.source, summarised: new Set(c.summarised ?? []), stale: true }
  } catch {
    return empty
  }
}
function loadSaved<T>(key: string): Record<string, T> {
  try {
    return JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(key)) || '{}')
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

/** News is stale when the job has not finished a run for 3 hours (a dead job, not just a failed fetch). */
/**
 * Story ids change when the news job regroups (or when the summary task read an older stories
 * file), which used to orphan Claude's summaries and scores. A story with no summary of its own
 * takes the summary that shares the most source links with its articles (at least one).
 */
export function attachByUrl(sums: Record<string, Summary>, stories: Pick<Story, 'id' | 'articles'>[]): Record<string, Summary> {
  const byUrl = new Map<string, string[]>()
  for (const [id, v] of Object.entries(sums)) for (const src of v.sources ?? []) byUrl.set(src.url, [...(byUrl.get(src.url) ?? []), id])
  const out = { ...sums }
  for (const st of stories) {
    if (out[st.id]) continue
    const votes = new Map<string, number>()
    for (const a of st.articles) for (const id of byUrl.get(a.url) ?? []) votes.set(id, (votes.get(id) ?? 0) + 1)
    const best = [...votes.entries()].sort((a, b) => b[1] - a[1] || (sums[b[0]].written ?? '').localeCompare(sums[a[0]].written ?? ''))[0]
    if (best) out[st.id] = sums[best[0]]
  }
  return out
}

/** Why a finance card has no dots, in plain words (shown on hover/tap of "No score yet"). */
export function noScoreWhy(meta: Pick<Meta, 'sentiment' | 'avNote' | 'avAt' | 'avScored'> | null, at: (iso: string) => string): string {
  if (!meta) return 'No score yet: the news job has not reported in.'
  if (meta.sentiment === 'none') return 'No score yet: the Alpha Vantage key is not set on GitHub, and Claude’s daily read has not scored this story.'
  if (meta.avNote && /premium/i.test(meta.avNote)) return 'No score yet: Alpha Vantage’s news scores now need a paid plan (it said so when asked), and Claude’s daily read has not scored this story yet.'
  if (meta.avNote) return `No score yet. Alpha Vantage${meta.avAt ? ` (${at(meta.avAt)})` : ''} said: ${meta.avNote.replace(/[.\s]+$/, '')}. Claude’s daily read has not scored this story either.`
  return 'No score yet: this story is not in Alpha Vantage’s feed, and Claude’s daily read has not scored it.'
}

/** news/meta.json without the refresh side effects of useNews (for every card's bar). */
export function useNewsMeta(): Meta | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state.meta,
  )
}

/** Claude's per-source scores by article URL, so they follow an article into whichever story it is now in. */
export function claudeByUrl(sums: Record<string, Summary>): Map<string, { score: number; outlet: string; written: string }> {
  const out = new Map<string, { score: number; outlet: string; written: string }>()
  for (const v of Object.values(sums)) {
    for (const p of v.perSource ?? []) {
      if (typeof p?.sentiment !== 'number' || !Number.isFinite(p.sentiment) || typeof p.url !== 'string') continue
      const prev = out.get(p.url)
      if (!prev || (v.written ?? '') > prev.written) out.set(p.url, { score: Math.max(-1, Math.min(1, p.sentiment)), outlet: p.outlet, written: v.written ?? '' })
    }
  }
  return out
}
let byUrlCache: { v: number; map: ReturnType<typeof claudeByUrl> } | null = null

/** All of Claude's per-source scores (re-built when summaries change). */
export function useClaudeByUrl(): ReturnType<typeof claudeByUrl> {
  const v = useSyncExternalStore(
    (l) => {
      sListeners.add(l)
      return () => sListeners.delete(l)
    },
    () => sVersion,
  )
  if (!byUrlCache || byUrlCache.v !== v) byUrlCache = { v, map: claudeByUrl(summaries) }
  return byUrlCache.map
}

/** Claude's read of each article, by address, from the last days' files (newest wins); only articles still in the news. */
export function readsFor(files: (Record<string, Read> | null | undefined)[], stories: Pick<Story, 'articles'>[]): Map<string, Read> {
  const live = new Set(stories.flatMap((s) => s.articles.map((a) => a.url)))
  const out = new Map<string, Read>()
  for (const f of files)
    for (const [url, r] of Object.entries(f ?? {})) {
      if (!live.has(url) || typeof r?.lean !== 'number' || !Number.isFinite(r.lean)) continue
      const prev = out.get(url)
      if (!prev || (r.scored ?? '') > (prev.scored ?? '')) out.set(url, r)
    }
  return out
}

export function useReads(): ReadonlyMap<string, Read> {
  const get = () => reads
  return useSyncExternalStore(
    (l) => {
      sListeners.add(l)
      return () => sListeners.delete(l)
    },
    get,
    get,
  )
}

export function isOld(meta: { built: string } | null, now = Date.now()): boolean {
  return !!meta && now - Date.parse(meta.built) > 3 * 3600_000
}

let running: Promise<void> | null = null
let lastRun = 0

/** Put a refresh on screen and save it: now, or when the reader is back at the top (news/hold.ts). */
function show(stories: Story[], apply: () => void) {
  const go = () => {
    apply()
    persist()
    try {
      localStorage.setItem(SKEY, JSON.stringify(summaries))
      localStorage.setItem(RKEY, JSON.stringify(Object.fromEntries(reads)))
    } catch {
      /* full */
    }
  }
  if (state.stories.length) offerNews(go, countFresh(state.stories, stories))
  else go()
}

export function refreshNews(): Promise<void> {
  if (running) return running
  lastRun = Date.now()
  set({ loading: true })
  running = (async () => {
    try {
      let got = false
      if (feedsReady()) {
        const today = todayPerth()
        const days = [today, addDays(today, -1), addDays(today, -2)]
        // Claude's read of each article: one file per Perth day, same days as the summaries
        const scoreFiles = Promise.all((IS_JARVIS ? days : []).map((d) => readFile<{ items: Record<string, Read> }>(`news/scores/${d}.json`).catch(() => ({ data: null }))))
        const [s, o, m, ...sums] = await Promise.all([
          readFeed<Story[]>('news/stories.json'),
          readFeed<Outlet[]>('news/outlets.json'),
          readFeed<Meta>('news/meta.json'),
          // summaries: one file per Perth day (last 3 days cover the 48 h of stories)
          // (Jarvis only: the friend's Dashboard has nothing Claude writes)
          ...(IS_JARVIS ? days : []).map((d) => readFile<{ items: Record<string, Summary> }>(`news/summaries/${d}.json`).catch(() => ({ data: null }))),
        ])
        // fresh files win over the saved copy (a re-written summary updates); today's file wins over older days
        let fresh: Record<string, Summary> = {}
        for (const f of sums) if (f.data?.items) fresh = { ...f.data.items, ...fresh }
        if (s.data?.length && o.data?.length) {
          // keep only summaries of stories still listed, so the saved copy doesn't grow forever
          const ids = new Set(s.data.map((x) => x.id))
          const nextSums = Object.fromEntries(Object.entries(attachByUrl({ ...summaries, ...fresh }, s.data)).filter(([k]) => ids.has(k)))
          const outlets = withExtras(o.data, m.data)
          const stories = freeStories(IS_JARVIS ? s.data : ownTickers(s.data), outlets)
          // a failed read keeps what this device already has
          const nextReads = readsFor([Object.fromEntries(reads), ...(await scoreFiles).map((f) => f.data?.items)], s.data)
          show(stories, () => {
            summaries = nextSums
            reads = nextReads
            set({ stories, outlets, meta: m.data, source: 'jarvis-data', summarised: new Set(Object.keys(summaries)), error: null, stale: !!m.data?.stale || isOld(m.data) })
            sVersion++
            sListeners.forEach((l) => l())
          })
          got = true
        }
      }
      if (!got) {
        // before the first job run: the Mac dev server builds stories live (not on the live site)
        const r = await fetch('/api/news', { cache: 'no-store' }).catch(() => null)
        const body = r?.ok ? await r.json().catch(() => null) : null
        if (body?.stories) {
          const outlets = withExtras(body.outlets, body.meta)
          const stories = freeStories(body.stories as Story[], outlets)
          show(stories, () => set({ stories, outlets, meta: body.meta, source: 'live (Mac dev server)', error: null, stale: false }))
          got = true
        }
      }
      if (!got) set({ error: feedMissing('news'), stale: state.stories.length > 0 })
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

// ---------- summaries and scores (written by the news routine, 7:00am and 1:30pm Perth) ----------
const sListeners = new Set<() => void>()
let sVersion = 0

export function useSummary(id: string): Summary | null {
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
