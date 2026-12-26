// Live market data in the app: one small store, per-symbol subscriptions (a price tick
// re-renders only the rows showing that symbol). Last good values are kept in this browser
// and shown with a "stale" pill when a fetch fails (B1.2). Nothing here invents a number.
import { useEffect, useSyncExternalStore } from 'react'
import { apiUrl } from './api'
import type { Quote } from './market'

const QKEY = 'jarvis.quotes.v1'
const AKEY = 'jarvis.api.v1'

// ---------- quotes ----------
type QState = { quote: Quote | null; error: string | null }
let quotes: Record<string, QState> = load(QKEY, {})
const qListeners = new Set<() => void>()
const wanted = new Map<string, number>() // symbol -> subscriber count
let timer: number | undefined
let lastRun = 0

function load<T>(key: string, fallback: T): T {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
function save(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v))
  } catch {
    /* storage full: keep in memory */
  }
}

/**
 * Save, dropping the oldest entries until it fits. An iPhone allows about 5 MB per site and one
 * company's filings are about 0.5 MB: saving everything at once failed silently, so nothing was kept.
 */
export function saveFitting(key: string, v: Record<string, unknown>, store: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): number {
  if (!store) return 0
  for (;;) {
    try {
      store.setItem(key, JSON.stringify(v))
      return Object.keys(v).length
    } catch {
      const oldest = Object.keys(v)[0]
      if (oldest === undefined) return 0
      delete v[oldest]
    }
  }
}

// on load every saved quote is old until refreshed
for (const s of Object.keys(quotes)) if (quotes[s].quote) quotes[s] = { ...quotes[s], quote: { ...quotes[s].quote!, stale: true } }

function emit() {
  qListeners.forEach((l) => l())
}

let callSeq = 0
const wroteBy: Record<string, number> = {} // which call last wrote each symbol

export async function refreshQuotes(symbols = [...wanted.keys()]): Promise<void> {
  if (!symbols.length) return
  lastRun = Date.now()
  const me = ++callSeq
  const got: typeof quotes = {}
  try {
    // the price service answers 40 symbols at a time (api/_lib/proxy.js); pinned widgets can take a page past that
    const parts = Array.from({ length: Math.ceil(symbols.length / 40) }, (_, i) => symbols.slice(i * 40, i * 40 + 40))
    const bodies = await Promise.all(parts.map(async (part) => {
      const res = await fetch(apiUrl(`/api/quotes?s=${part.map(encodeURIComponent).join(',')}`), { cache: 'no-store' })
      if (!res.ok) throw new Error(`price service ${res.status}`)
      return (await res.json()) as Record<string, Quote & { error?: string }>
    }))
    const body: Record<string, Quote & { error?: string }> = Object.assign({}, ...bodies)
    for (const s of symbols) {
      const r = body[s]
      if (r && !r.error && !r.suspect) got[s] = { quote: { ...r, stale: false }, error: null }
      else {
        const why = r?.suspect ? 'price looked wrong (moved over 60% in a day), held back' : r?.error ?? 'no answer'
        const old = quotes[s]?.quote
        got[s] = { quote: old ? { ...old, stale: true } : null, error: why }
      }
    }
  } catch (e) {
    for (const s of symbols) {
      const old = quotes[s]?.quote
      got[s] = { quote: old ? { ...old, stale: true } : null, error: (e as Error).message || 'price service unreachable' }
    }
  }
  // merge into the quotes as they are now; a symbol a newer call already wrote is left alone
  const mine = Object.fromEntries(Object.entries(got).filter(([s]) => (wroteBy[s] ?? 0) < me))
  for (const s of Object.keys(mine)) wroteBy[s] = me
  quotes = { ...quotes, ...mine }
  // keep the spark lines out of storage (they are re-fetched)
  save(QKEY, Object.fromEntries(Object.entries(quotes).map(([k, v]) => [k, { ...v, quote: v.quote ? { ...v.quote, spark: undefined } : null }])))
  emit()
}

function schedule() {
  window.clearInterval(timer)
  if (!wanted.size) return
  timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') void refreshQuotes()
  }, 60_000)
}

let pending: number | undefined
function want(symbols: string[]): () => void {
  const fresh = symbols.filter((s) => !wanted.has(s))
  for (const s of symbols) wanted.set(s, (wanted.get(s) ?? 0) + 1)
  if (fresh.length || Date.now() - lastRun > 60_000) {
    // batch the symbols asked for in the same render into one request
    window.clearTimeout(pending)
    pending = window.setTimeout(() => void refreshQuotes(), 30)
  }
  schedule()
  return () => {
    for (const s of symbols) {
      const n = (wanted.get(s) ?? 1) - 1
      if (n <= 0) wanted.delete(s)
      else wanted.set(s, n)
    }
    schedule()
  }
}

if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastRun > 55_000) void refreshQuotes()
  })

/** Subscribe to some symbols' quotes. Re-renders only when one of them changes. */
export function useQuotes(symbols: string[]): Record<string, QState> {
  const key = symbols.join(',')
  useEffect(() => want(key ? key.split(',') : []), [key])
  const snap = useSyncExternalStore(
    (l) => {
      qListeners.add(l)
      return () => qListeners.delete(l)
    },
    () => pick(key),
  )
  return snap
}
export function useQuote(symbol: string): QState {
  return useQuotes([symbol])[symbol] ?? { quote: null, error: null }
}

// stable snapshot per key (useSyncExternalStore needs referential stability)
const picks = new Map<string, { src: typeof quotes; out: Record<string, QState> }>()
function pick(key: string): Record<string, QState> {
  const hit = picks.get(key)
  if (hit && hit.src === quotes) return hit.out
  const out: Record<string, QState> = {}
  for (const s of key ? key.split(',') : []) out[s] = quotes[s] ?? { quote: null, error: null }
  if (hit && Object.keys(out).every((s) => out[s] === hit.out[s])) {
    picks.set(key, { src: quotes, out: hit.out })
    return hit.out
  }
  picks.set(key, { src: quotes, out })
  return out
}

// ---------- other API calls (charts, fx, SEC) ----------
export interface ApiState<T> {
  data: T | null
  error: string | null
  loading: boolean
  /** when the data was fetched (ISO) */
  at: string | null
  stale: boolean
}

const api = new Map<string, ApiState<unknown>>()
const persisted: Record<string, { data: unknown; at: string }> = load(AKEY, {})
const inflight = new Map<string, Promise<void>>()
const apiListeners = new Set<() => void>()
const EMPTY: ApiState<never> = { data: null, error: null, loading: false, at: null, stale: false }

/** Which answers survive a reload: rates for past dates, company filings, yearly accounts and a fund's countries (they change slowly). */
const keep = (url: string) => /^\/api\/(fx\?.*date=\d|sec\/|accounts\?|fund\/)/.test(url)

let apiVersion = 0
function setApi(url: string, s: ApiState<unknown>) {
  api.set(url, s)
  apiVersion++
  apiListeners.forEach((l) => l())
}

export function fetchApi(url: string, maxAgeMs: number): Promise<void> {
  const cur = api.get(url) ?? (persisted[url] ? { data: persisted[url].data, error: null, loading: false, at: persisted[url].at, stale: false } : undefined)
  if (cur && cur.at && Date.now() - Date.parse(cur.at) < maxAgeMs && !cur.error) {
    if (!api.has(url)) setApi(url, cur)
    return Promise.resolve()
  }
  if (inflight.has(url)) return inflight.get(url)!
  setApi(url, { ...(cur ?? EMPTY), loading: true })
  const p = (async () => {
    try {
      const res = await fetch(apiUrl(url), { cache: 'no-store' })
      const body = await res.json().catch(() => ({ error: `service ${res.status}` }))
      if (!res.ok || body?.error) throw new Error(body?.error ?? `service ${res.status}`)
      const at = new Date().toISOString()
      setApi(url, { data: body, error: null, loading: false, at, stale: false })
      if (keep(url)) {
        persisted[url] = { data: body, at }
        const keys = Object.keys(persisted)
        if (keys.length > 60) delete persisted[keys[0]]
        saveFitting(AKEY, persisted)
      }
    } catch (e) {
      const old = api.get(url)
      setApi(url, { data: old?.data ?? null, error: (e as Error).message, loading: false, at: old?.at ?? null, stale: !!old?.data })
    } finally {
      inflight.delete(url)
    }
  })()
  inflight.set(url, p)
  return p
}

/** GET one /api URL; refetch when older than maxAgeMs; optional polling while visible. */
export function useApi<T>(url: string | null, maxAgeMs = 60_000, pollMs = 0): ApiState<T> {
  useEffect(() => {
    if (!url) return
    void fetchApi(url, maxAgeMs)
    if (!pollMs) return
    const t = window.setInterval(() => document.visibilityState === 'visible' && void fetchApi(url, maxAgeMs), pollMs)
    return () => window.clearInterval(t)
  }, [url, maxAgeMs, pollMs])
  return useSyncExternalStore(
    (l) => {
      apiListeners.add(l)
      return () => apiListeners.delete(l)
    },
    () => ((url && api.get(url)) as ApiState<T>) || (EMPTY as ApiState<T>),
  )
}

/** Read a cached /api answer without subscribing (for maths that combines many). */
export function apiData<T>(url: string): T | null {
  return (api.get(url)?.data as T) ?? (persisted[url]?.data as T) ?? null
}
/** Re-render when any /api answer changes (for views that combine many answers). */
export function useApiTick(): number {
  return useSyncExternalStore(
    (l) => {
      apiListeners.add(l)
      return () => apiListeners.delete(l)
    },
    () => apiVersion,
  )
}

/** Current state of one /api URL without subscribing. */
export function peekApi(url: string): ApiState<unknown> | undefined {
  return api.get(url)
}

/** Current quote state for one symbol without subscribing (tests, maths). */
export function peekQuote(symbol: string): QState | undefined {
  return quotes[symbol]
}
