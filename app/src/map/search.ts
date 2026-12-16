// Map place search: built-in gazetteer first, then Photon (photon.komoot.io, free, no key) when
// nothing matches. Pure logic only (no React, no MapLibre) so it can be tested. Photon's answer is
// untrusted: numbers are range-checked, text is stripped of markup and capped, and the UI shows
// it as plain text.
import type { Place } from './core'

export const PHOTON_URL = 'https://photon.komoot.io/api/'
export const MAX_RESULTS = 6
export const DEBOUNCE_MS = 300
const MIN_LOCAL = 2 // letters before the built-in list is searched
const MIN_REMOTE = 3 // letters before the network is asked
const CACHE_MAX = 60
const TIMEOUT_MS = 6000

export type Bbox = [west: number, south: number, east: number, north: number]
export interface SearchHit {
  /** stable key for lists */
  id: string
  name: string
  /** state / country line, plain text ('' when unknown) */
  detail: string
  /** what it is: country, state, city, town, strait, ... */
  kind: string
  lat: number
  lon: number
  bbox?: Bbox
  source: 'built-in' | 'photon'
}
export interface SearchResult {
  hits: SearchHit[]
  source: 'built-in' | 'photon' | 'none'
  /** Photon was needed but could not be reached: show "Search offline" */
  offline: boolean
}

// ---------- helpers ----------
/** strip tags / control characters, collapse spaces, cap length (the UI renders it as text anyway) */
export function cleanText(v: unknown, max = 80): string {
  if (typeof v !== 'string') return ''
  return v
    .replace(/<[^>]*>?/g, '')
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const validLat = (n: number | null): n is number => n !== null && n >= -90 && n <= 90
const validLon = (n: number | null): n is number => n !== null && n >= -180 && n <= 180

/** Lowercase, trimmed, single-spaced: the cache key and the matching text */
export const queryKey = (q: string) => q.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

const ZOOM: Record<string, number> = {
  country: 3.5, state: 5, region: 5, province: 5, county: 6, district: 7, city: 8, town: 8.5, municipality: 8.5, strait: 5.5, chokepoint: 5.5,
}
/** How far to zoom when there is no bounding box (the map itself stops at 9) */
export const zoomFor = (kind: string) => ZOOM[kind.toLowerCase()] ?? 8.5

const countryName = (() => {
  let dn: Intl.DisplayNames | null | undefined
  return (iso2: string | null | undefined) => {
    if (!iso2 || !/^[A-Za-z]{2}$/.test(iso2)) return ''
    if (dn === undefined) {
      try { dn = new Intl.DisplayNames(['en'], { type: 'region' }) } catch { dn = null }
    }
    try { return dn?.of(iso2.toUpperCase()) ?? '' } catch { return '' }
  }
})()

// ---------- built-in gazetteer ----------
export interface SearchPlace extends Place {
  /** first-level region (state / province), when the build script knows it */
  adm1?: string
}

/** Prefix match on name or alias; exact names first, then countries, then bigger cities. */
export function searchLocal(q: string, places: SearchPlace[], limit = MAX_RESULTS): SearchHit[] {
  const k = queryKey(q)
  if (k.length < MIN_LOCAL) return []
  const scored: { p: SearchPlace; score: number }[] = []
  for (const p of places) {
    let best = -1
    // own name beats an alias (the alias "Tokyo" on Japan must not outrank the city Tokyo)
    ;[p.n, ...p.a].forEach((name, i) => {
      const n = queryKey(name)
      if (n === k) best = Math.max(best, i === 0 ? 4 : 2)
      else if (n.startsWith(k)) best = Math.max(best, i === 0 ? 3 : 1)
    })
    if (best < 0) continue
    scored.push({ p, score: best * 10 + (p.t === 'country' ? 5 : p.t === 'chokepoint' ? 3 : 0) + Math.min(4, Math.log10((p.pop ?? 0) + 1) / 2) })
  }
  scored.sort((a, b) => b.score - a.score || a.p.n.localeCompare(b.p.n))
  const seen = new Set<string>()
  const out: SearchHit[] = []
  for (const { p } of scored) {
    const key = `${p.t}|${p.n}|${p.iso2}|${p.adm1 ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push({
      id: `g:${key}`,
      name: p.n,
      detail: p.t === 'country' ? '' : [p.adm1, countryName(p.iso2)].filter(Boolean).join(', '),
      kind: p.t === 'chokepoint' ? 'strait' : p.t,
      lat: p.lat,
      lon: p.lon,
      source: 'built-in',
    })
    if (out.length >= limit) break
  }
  return out
}

// ---------- Photon ----------
export function photonUrl(q: string): string {
  const u = new URL(PHOTON_URL)
  u.searchParams.set('q', q.trim().slice(0, 100))
  u.searchParams.set('limit', String(MAX_RESULTS))
  u.searchParams.set('lang', 'en')
  return u.toString()
}

/** Photon `extent` is [minLon, maxLat, maxLon, minLat] */
function parseExtent(v: unknown): Bbox | undefined {
  if (!Array.isArray(v) || v.length !== 4) return undefined
  const [w, n, e, s] = v.map(num)
  if (!validLon(w) || !validLon(e) || !validLat(s) || !validLat(n) || w >= e || s >= n) return undefined
  return [w, s, e, n]
}

/** Turn a Photon GeoJSON answer into hits. Anything malformed is skipped, never thrown. */
export function parsePhoton(json: unknown): SearchHit[] {
  const features = (json as { features?: unknown } | null)?.features
  if (!Array.isArray(features)) return []
  const out: SearchHit[] = []
  const seen = new Set<string>()
  for (const f of features) {
    const props = (f as { properties?: Record<string, unknown> } | null)?.properties
    const coords = (f as { geometry?: { coordinates?: unknown } } | null)?.geometry?.coordinates
    if (!props || typeof props !== 'object' || !Array.isArray(coords)) continue
    const lon = num(coords[0])
    const lat = num(coords[1])
    const name = cleanText(props.name)
    if (!name || !validLat(lat) || !validLon(lon)) continue
    const kind = cleanText(props.osm_key === 'place' || props.osm_key === 'boundary' ? props.osm_value ?? props.type : props.type ?? props.osm_value, 24).toLowerCase() || 'place'
    const detail = [...new Set([cleanText(props.state), cleanText(props.country)].filter((x) => x && x !== name))].join(', ')
    const id = `p:${cleanText(props.osm_type, 2)}${num(props.osm_id) ?? `${lat},${lon}`}`
    if (seen.has(id)) continue
    seen.add(id)
    const bbox = parseExtent(props.extent)
    out.push({ id, name, detail, kind, lat, lon, ...(bbox ? { bbox } : {}), source: 'photon' })
    if (out.length >= MAX_RESULTS) break
  }
  return out
}

// ---------- the searcher: gazetteer first, Photon on a miss ----------
export type Fetcher = (url: string, init: { signal: AbortSignal }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>

export interface PlaceSearch {
  /** Resolves null when a newer search replaced this one (ignore it). */
  search(q: string): Promise<SearchResult | null>
  cancel(): void
}

export function createPlaceSearch(opts: {
  local: (q: string) => SearchHit[]
  fetcher?: Fetcher
  debounceMs?: number
  timeoutMs?: number
}): PlaceSearch {
  const fetcher: Fetcher = opts.fetcher ?? ((url, init) => fetch(url, { ...init, headers: { Accept: 'application/json' }, credentials: 'omit', referrerPolicy: 'no-referrer' }))
  const debounceMs = opts.debounceMs ?? DEBOUNCE_MS
  const cache = new Map<string, SearchHit[]>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let release: (() => void) | undefined
  let ctrl: AbortController | undefined
  let ticket = 0

  const cancel = () => {
    ticket++
    clearTimeout(timer)
    ctrl?.abort()
    release?.()
    release = undefined
  }

  async function run(q: string, mine: number): Promise<SearchResult | null> {
    const local = opts.local(q)
    if (local.length) return { hits: local, source: 'built-in', offline: false }
    const key = queryKey(q)
    if (key.length < MIN_REMOTE) return { hits: [], source: 'none', offline: false }
    const cached = cache.get(key)
    if (cached) return { hits: cached, source: 'photon', offline: false }
    ctrl = new AbortController()
    const c = ctrl
    const t = setTimeout(() => c.abort(), opts.timeoutMs ?? TIMEOUT_MS)
    try {
      const res = await fetcher(photonUrl(q), { signal: c.signal })
      if (!res.ok) throw new Error('photon http')
      const hits = parsePhoton(await res.json())
      if (mine !== ticket) return null
      cache.set(key, hits)
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string)
      return { hits, source: 'photon', offline: false }
    } catch {
      if (mine !== ticket) return null // replaced by a newer search: not an error
      return { hits: [], source: 'none', offline: true }
    } finally {
      clearTimeout(t)
    }
  }

  return {
    cancel,
    search(q) {
      cancel()
      const mine = ticket
      // built-in matches are instant; only the network path waits for the pause in typing
      if (opts.local(q).length || debounceMs <= 0) return run(q, mine)
      return new Promise<SearchResult | null>((resolve) => {
        release = () => resolve(null)
        timer = setTimeout(() => {
          release = undefined
          run(q, mine).then(resolve, () => resolve({ hits: [], source: 'none', offline: true }))
        }, debounceMs)
      })
    },
  }
}
