// Map data in the app: layer files from jarvis-data (written by jobs/map.ts every 3 h), live
// quakes and military aircraft from /api/map/live while the map is open, device-only choices
// (layers, time range), and the pin ↔ story link.
import { useEffect, useSyncExternalStore } from 'react'
import { apiUrl } from '../lib/api'
import { getToken, readFile } from '../lib/sync'
import { dedupeQuakes, fromAdsb, fromUsgs, LAYERS, type Layer, type LayerId, type Pin, type Place, type Window } from './core'
import { DATA_REPO_WORD } from '../edition'

export interface LayerMeta {
  asOf: string
  ok: boolean
  count: number
  source: string
  licence: string
  stale?: boolean
  error?: string
  built?: string
  limits?: string
}

// ---------- device-only choices (never synced, like the glow setting) ----------
const PKEY = 'jarvis.map.prefs.v1'
export interface Prefs {
  on: LayerId[]
  window: Window
  globe: boolean
}
const DEFAULT: Prefs = { on: ['hotspots', 'natural', 'conflicts', 'weather', 'waterways', 'military'], window: '48h', globe: false }
let prefs: Prefs = (() => {
  try {
    // drop the old saved view (the map now always opens on the whole world)
    const { view: _old, ...saved } = JSON.parse(localStorage.getItem(PKEY) ?? '{}') as Partial<Prefs> & { view?: unknown }
    return { ...DEFAULT, ...saved }
  } catch {
    return DEFAULT
  }
})()
const pl = new Set<() => void>()
export function setPrefs(patch: Partial<Prefs>) {
  prefs = { ...prefs, ...patch }
  try {
    localStorage.setItem(PKEY, JSON.stringify(prefs))
  } catch {
    /* full */
  }
  pl.forEach((l) => l())
}
export function toggleLayer(id: LayerId) {
  setPrefs({ on: prefs.on.includes(id) ? prefs.on.filter((x) => x !== id) : [...prefs.on, id] })
}
export const usePrefs = () => useSyncExternalStore((l) => (pl.add(l), () => pl.delete(l)), () => prefs)

// ---------- layer files ----------
interface MapState {
  layers: Partial<Record<LayerId, Pin[]>>
  meta: Record<string, LayerMeta>
  source: 'jarvis-data' | 'live (Mac dev server)' | null
  error: string | null
  loading: boolean
  live: { quakes?: string; mil?: string; error?: string }
}
let state: MapState = { layers: {}, meta: {}, source: null, error: null, loading: false, live: {} }
const sl = new Set<() => void>()
const set = (p: Partial<MapState>) => {
  state = { ...state, ...p }
  sl.forEach((l) => l())
}
let lastLoad = 0
let loading: Promise<void> | null = null

export function loadMap(): Promise<void> {
  if (loading) return loading
  lastLoad = Date.now()
  set({ loading: true })
  loading = (async () => {
    try {
      let got = false
      if (getToken()) {
        const meta = await readFile<{ layers: Record<string, LayerMeta> }>('map/meta.json')
        if (meta.data) {
          const ids = LAYERS.map((l) => l.id).filter((id) => meta.data!.layers[id])
          const files = await Promise.all(ids.map((id) => readFile<Layer>(`map/layers/${id}.geojson`).catch(() => ({ data: null }))))
          const layers: MapState['layers'] = {}
          ids.forEach((id, i) => (layers[id] = files[i].data?.features ?? []))
          set({ layers: mergeLive(layers), meta: meta.data.layers, source: 'jarvis-data', error: null })
          got = true
        }
      }
      if (!got) {
        // before the first map job run: the Mac dev server builds the layers live (not on the live site)
        const r = await fetch('/api/map/dev', { cache: 'no-store' }).catch(() => null)
        const body = r?.ok ? await r.json().catch(() => null) : null
        if (body?.layers) {
          set({ layers: mergeLive(body.layers), meta: body.meta.layers, source: 'live (Mac dev server)', error: null })
          got = true
        }
      }
      if (!got) set({ error: getToken() ? 'the map job has not run yet' : `connect ${DATA_REPO_WORD} in Settings → Sync` })
    } catch (e) {
      set({ error: (e as Error).message })
    } finally {
      set({ loading: false })
      loading = null
    }
  })()
  return loading
}

// ---------- live while open: quakes and military aircraft every 60 s ----------
let liveQuakes: Pin[] | null = null
let liveMil: Pin[] | null = null
function mergeLive(layers: MapState['layers']): MapState['layers'] {
  const out = { ...layers }
  if (liveQuakes) out.natural = dedupeQuakes([...liveQuakes, ...(layers.natural ?? []).filter((p) => !(p.properties.kind === 'quake' && p.properties.source === 'USGS'))])
  if (liveMil) out.military = liveMil
  return out
}
async function pollLive() {
  const live: MapState['live'] = { ...state.live }
  try {
    const [q, m] = await Promise.all(['quakes', 'mil'].map((l) => fetch(apiUrl(`/api/map/live?layer=${l}`), { cache: 'no-store' }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`live ${l} ${r.status}`))))))
    // importance for live dots, same rule as the map job (gazetteer loads as its own chunk)
    const [qs, ms] = [fromUsgs(q, q.asOf), fromAdsb(m, m.asOf)]
    try {
      const [{ rateAll, rateCtx }, gaz] = await Promise.all([import('./importance'), import('../../../jobs/gazetteer.json')])
      const ctx = rateCtx(gaz.default.places as Place[], new Date(), state.layers.conflicts ?? [])
      liveQuakes = rateAll(qs, ctx)
      liveMil = rateAll(ms, ctx)
    } catch {
      // rating code didn't load (e.g. an old tab after a new deploy): show the live dots unrated
      liveQuakes = qs
      liveMil = ms
    }
    live.quakes = q.asOf
    live.mil = m.asOf
    live.error = undefined
  } catch (e) {
    live.error = (e as Error).message // the 3-hourly files stay on screen, marked by their own time
  }
  set({ layers: mergeLive(state.layers), live })
}

export function useMapData(opts: { live?: boolean } = {}): MapState {
  useEffect(() => {
    if (Date.now() - lastLoad > 10 * 60_000) void loadMap()
    if (!opts.live) return
    void pollLive()
    const t = window.setInterval(() => document.visibilityState === 'visible' && void pollLive(), 60_000)
    return () => window.clearInterval(t)
  }, [opts.live])
  return useSyncExternalStore((l) => (sl.add(l), () => sl.delete(l)), () => state)
}

// ---------- pin ↔ story ----------
export interface Picked {
  id: string
  title: string
  lon: number
  lat: number
  place: string
  iso2: string | null
}
let picked: Picked | null = null
let focus: { lon: number; lat: number; zoom: number; at: number; bbox?: [number, number, number, number] } | null = null
const kl = new Set<() => void>()
const emit = () => kl.forEach((l) => l())
/** Pick a pin: the World news panel filters to stories near it. Same pattern as pickTicker. */
export function pickPin(p: Picked | null) {
  picked = picked?.id === p?.id ? null : p
  emit()
}
export const usePickedPin = () => useSyncExternalStore((l) => (kl.add(l), () => kl.delete(l)), () => picked)
/** A story asks the map to fly to its place. */
export function flyTo(lon: number, lat: number, zoom = 4, bbox?: [number, number, number, number]) {
  focus = { lon, lat, zoom, at: Date.now(), ...(bbox ? { bbox } : {}) }
  emit()
}
export const useFocus = () => useSyncExternalStore((l) => (kl.add(l), () => kl.delete(l)), () => focus)
