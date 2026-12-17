// World map, plain code (skill world-map). Every pin: what, where, when, source. Outside data
// is untrusted: text is cleaned and clipped, links must be http(s), unknown fields dropped.
// Never invent a number: missing → no feature / [NO DATA], not a guess.
import { maskNames } from './placeNames'

export const LAYERS = [
  { id: 'natural', label: 'Natural disasters', color: '#e5484d', live: true },
  { id: 'weather', label: 'Severe weather', color: '#ff8a3d' },
  { id: 'outages', label: 'Internet outages', color: '#b38cff' },
  { id: 'conflicts', label: 'Conflict activity', color: '#f26b2b' },
  { id: 'hotspots', label: 'Hotspots', color: '#f2c14e' },
  { id: 'military', label: 'Military aircraft', color: '#4fd1c5', live: true },
  { id: 'bases', label: 'Military bases', color: '#9a9aa8' },
  { id: 'nuclear', label: 'Nuclear plants', color: '#9ae66e' },
  { id: 'sanctions', label: 'US sanctions', color: '#e5484d' },
  { id: 'waterways', label: 'Chokepoints', color: '#5b8cff' },
  { id: 'economic', label: 'Economic news', color: '#2bb673' },
] as const
export type LayerId = (typeof LAYERS)[number]['id']

export interface PinProps {
  layer: LayerId
  id: string
  title: string
  place: string
  time: string // UTC ISO: when it happened (not when we fetched)
  severity: 0 | 1 | 2 | 3
  value?: number | null
  unit?: string | null
  source: string
  sourceUrl: string | null
  asOf: string // when the source data was fetched
  kind?: string
  detail?: string | null
  iso2?: string | null
  /** conflicts: event counts per window */
  w?: { d1: number; d2: number; d7: number }
  /** hotspots: the inputs of the score */
  parts?: Record<string, number>
  /** news story ids at this place */
  stories?: string[]
  /** 1–5 from importance.ts (our rule, not a fact) and its reason */
  importance?: 1 | 2 | 3 | 4 | 5
  why?: string
}
export interface Pin {
  type: 'Feature'
  geometry: { type: 'Point'; coordinates: [number, number] } | { type: 'Polygon' | 'MultiPolygon'; coordinates: unknown }
  properties: PinProps
}
export interface Layer {
  type: 'FeatureCollection'
  features: Pin[]
}

export const MAX_FEATURES = 3000
export const MAX_BYTES = 900 * 1024

// ---------- untrusted text ----------
/** Plain text only: no tags, no control characters, clipped. */
export function clean(s: unknown, max = 160): string {
  if (typeof s !== 'string') return ''
  const t = s.replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}
export const webUrl = (u: unknown): string | null => (typeof u === 'string' && /^https?:\/\/[^\s"'<>]+$/i.test(u) ? u : null)
const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : typeof x === 'string' && x.trim() && Number.isFinite(Number(x)) ? Number(x) : null)
const okLonLat = (lon: number | null, lat: number | null): lon is number => lon !== null && lat !== null && lon >= -180 && lon <= 180 && lat >= -90 && lat <= 90
const pt = (lon: number, lat: number): Pin['geometry'] => ({ type: 'Point', coordinates: [Math.round(lon * 1e4) / 1e4, Math.round(lat * 1e4) / 1e4] })
const iso = (t: number | string | null | undefined): string | null => {
  if (t === null || t === undefined || t === '') return null
  const d = typeof t === 'number' ? new Date(t) : new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(t) ? t : `${t}Z`)
  return Number.isFinite(d.getTime()) ? d.toISOString() : null
}

// ---------- natural ----------
export function fromUsgs(json: unknown, asOf: string): Pin[] {
  const out: Pin[] = []
  for (const f of (json as { features?: { id?: string; properties?: Record<string, unknown>; geometry?: { coordinates?: number[] } }[] })?.features ?? []) {
    const p = f.properties ?? {}
    const [lon, lat, depth] = f.geometry?.coordinates ?? []
    const mag = num(p.mag)
    const time = iso(num(p.time))
    if (!okLonLat(num(lon), num(lat)) || mag === null || !time || !f.id) continue
    out.push({
      type: 'Feature',
      geometry: pt(lon, lat),
      properties: {
        layer: 'natural', kind: 'quake', id: `usgs:${clean(f.id, 40)}`, title: `M${mag.toFixed(1)} earthquake`, place: clean(p.place),
        time, severity: mag >= 7 ? 3 : mag >= 6 ? 2 : mag >= 5 ? 1 : 0, value: mag, unit: 'magnitude',
        detail: [num(depth) !== null ? `depth ${Math.round(num(depth)!)} km` : '', p.tsunami === 1 ? 'tsunami flag set' : '', p.alert ? `PAGER alert ${clean(p.alert, 10)}` : ''].filter(Boolean).join(' · ') || null,
        source: 'USGS', sourceUrl: webUrl(p.url), asOf,
      },
    })
  }
  return out
}

const GDACS_TYPE: Record<string, [string, string]> = { EQ: ['quake', 'Earthquake'], TC: ['cyclone', 'Tropical cyclone'], FL: ['flood', 'Flood'], VO: ['volcano', 'Volcano'], WF: ['fire', 'Wildfire'], DR: ['drought', 'Drought'] }

export function fromGdacs(json: unknown, asOf: string): Pin[] {
  const out: Pin[] = []
  for (const f of (json as { features?: { properties?: Record<string, unknown>; geometry?: { coordinates?: number[] } }[] })?.features ?? []) {
    const p = f.properties ?? {}
    const [lon, lat] = f.geometry?.coordinates ?? []
    const type = GDACS_TYPE[String(p.eventtype)]
    const level = String(p.alertlevel)
    const time = iso(String(p.todate ?? p.fromdate ?? ''))
    if (!type || !okLonLat(num(lon), num(lat)) || !time || (level !== 'Red' && level !== 'Orange')) continue
    const sev = (p.severitydata ?? {}) as Record<string, unknown>
    const url = (p.url ?? {}) as Record<string, unknown>
    out.push({
      type: 'Feature',
      geometry: pt(lon, lat),
      properties: {
        layer: type[0] === 'cyclone' ? 'weather' : 'natural', kind: type[0], id: `gdacs:${clean(p.eventtype, 3)}${num(p.eventid)}`,
        title: `${type[1]}: GDACS ${level} alert`, place: clean(p.name ?? p.country), time, severity: level === 'Red' ? 3 : 2,
        value: num(sev.severity), unit: clean(sev.severityunit, 20) || null, detail: clean(sev.severitytext, 200) || null,
        iso2: null, source: 'GDACS', sourceUrl: webUrl(url.report), asOf,
      },
    })
  }
  return out
}

const EONET: Record<string, string> = { wildfires: 'fire', severeStorms: 'storm', volcanoes: 'volcano', floods: 'flood', landslides: 'landslide', drought: 'drought' }
export function fromEonet(json: unknown, asOf: string): Pin[] {
  const out: Pin[] = []
  for (const f of (json as { features?: { properties?: Record<string, unknown>; geometry?: { type?: string; coordinates?: unknown } }[] })?.features ?? []) {
    const p = f.properties ?? {}
    const cat = ((p.categories as { id?: string }[]) ?? [])[0]?.id ?? ''
    const kind = EONET[cat]
    if (!kind) continue // sea and lake ice etc. are left out
    let c = f.geometry?.coordinates as number[] | number[][] | undefined
    if (f.geometry?.type === 'LineString' && Array.isArray(c)) c = (c as number[][])[(c as number[][]).length - 1] // a storm track: its latest point
    const [lon, lat] = (c as number[]) ?? []
    const time = iso(String(p.date ?? ''))
    if (!okLonLat(num(lon), num(lat)) || !time) continue
    out.push({
      type: 'Feature',
      geometry: pt(lon, lat),
      properties: {
        layer: kind === 'storm' ? 'weather' : 'natural', kind, id: `eonet:${clean(p.id, 30)}`, title: clean(p.title, 120), place: clean(p.description, 120),
        time, severity: 1, value: num(p.magnitudeValue), unit: clean(p.magnitudeUnit, 20) || null,
        source: 'NASA EONET', sourceUrl: webUrl(((p.sources as { url?: string }[]) ?? [])[0]?.url) ?? webUrl(p.link), asOf,
      },
    })
  }
  return out
}

export function distanceKm(a: [number, number], b: [number, number]): number {
  const toR = Math.PI / 180
  const dLat = (b[1] - a[1]) * toR
  const dLon = (b[0] - a[0]) * toR
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toR) * Math.cos(b[1] * toR) * Math.sin(dLon / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}

/** One pin per quake: a GDACS quake within 0.5° and 10 minutes of a USGS one is the same quake (USGS wins, keeps GDACS's alert level). */
export function dedupeQuakes(pins: Pin[]): Pin[] {
  const usgs = pins.filter((p) => p.properties.kind === 'quake' && p.properties.source === 'USGS')
  return pins.filter((p) => {
    if (p.properties.kind !== 'quake' || p.properties.source !== 'GDACS') return true
    const [lon, lat] = (p.geometry as { coordinates: [number, number] }).coordinates
    const twin = usgs.find((u) => {
      const [ulon, ulat] = (u.geometry as { coordinates: [number, number] }).coordinates
      return Math.abs(ulon - lon) <= 0.5 && Math.abs(ulat - lat) <= 0.5 && Math.abs(Date.parse(u.properties.time) - Date.parse(p.properties.time)) <= 10 * 60_000
    })
    if (!twin) return true
    twin.properties.severity = Math.max(twin.properties.severity, p.properties.severity) as PinProps['severity']
    twin.properties.detail = [twin.properties.detail, p.properties.title.replace('Earthquake: ', '')].filter(Boolean).join(' · ')
    return false
  })
}

// ---------- weather (US only) ----------
function centroid(geom: { type?: string; coordinates?: unknown } | null | undefined): [number, number] | null {
  if (!geom?.coordinates) return null
  const rings: number[][][] = geom.type === 'Polygon' ? [(geom.coordinates as number[][][])[0]] : geom.type === 'MultiPolygon' ? (geom.coordinates as number[][][][]).map((p) => p[0]) : []
  const ptsAll = rings.flat().filter((x) => okLonLat(num(x[0]), num(x[1])))
  if (!ptsAll.length) return null
  return [ptsAll.reduce((s, x) => s + x[0], 0) / ptsAll.length, ptsAll.reduce((s, x) => s + x[1], 0) / ptsAll.length]
}
export { centroid }

/** NWS Severe/Extreme alerts. Alerts without a shape use the centre of their first forecast zone (zoneCentre). */
export function fromNws(json: unknown, asOf: string, zoneCentre: (zoneUrl: string) => [number, number] | null): Pin[] {
  const out: Pin[] = []
  for (const f of (json as { features?: { properties?: Record<string, unknown>; geometry?: { type?: string; coordinates?: unknown } | null }[] })?.features ?? []) {
    const p = f.properties ?? {}
    const sev = String(p.severity)
    if (sev !== 'Severe' && sev !== 'Extreme') continue
    const zone = ((p.affectedZones as string[]) ?? [])[0]
    const c = centroid(f.geometry) ?? (zone ? zoneCentre(zone) : null)
    const time = iso(String(p.onset ?? p.sent ?? ''))
    if (!c || !time) continue
    out.push({
      type: 'Feature',
      geometry: pt(c[0], c[1]),
      properties: {
        layer: 'weather', kind: 'alert', id: `nws:${clean(p.id, 120)}`, title: clean(p.event, 80), place: clean(p.areaDesc, 160), time,
        severity: sev === 'Extreme' ? 3 : 2, detail: [clean(p.headline, 200), p.expires ? `until ${iso(String(p.expires))}` : ''].filter(Boolean).join(' · ') || null,
        iso2: 'US', source: 'NWS', sourceUrl: webUrl(p['@id']), asOf,
      },
    })
  }
  return out
}

// ---------- outages ----------
export function fromIoda(json: unknown, asOf: string, countryCentre: (iso2: string) => [number, number] | null): Pin[] {
  const best = new Map<string, Pin>()
  for (const e of (json as { data?: Record<string, unknown>[] })?.data ?? []) {
    const loc = String(e.location ?? '')
    const m = /^country\/([A-Z]{2})$/.exec(loc)
    const start = num(e.start)
    const score = num(e.score)
    if (!m || start === null || score === null) continue
    const c = countryCentre(m[1])
    if (!c) continue
    const dur = num(e.duration)
    const sev = (score >= 100_000 ? 3 : score >= 10_000 ? 2 : score >= 1_000 ? 1 : 0) as PinProps['severity']
    const pin: Pin = {
      type: 'Feature',
      geometry: pt(c[0], c[1]),
      properties: {
        layer: 'outages', kind: 'outage', id: `ioda:${m[1]}`, title: `Internet outage signal`, place: clean(e.location_name, 80), time: new Date(start * 1000).toISOString(),
        severity: sev, value: Math.round(score), unit: 'IODA score', iso2: m[1],
        detail: [`signal: ${clean(e.datasource, 20)}`, dur ? `lasting ${Math.round(dur / 3600)} h` : ''].filter(Boolean).join(' · '),
        source: 'IODA (Georgia Tech)', sourceUrl: `https://ioda.inetintel.cc.gatech.edu/country/${m[1]}`, asOf,
      },
    }
    const cur = best.get(m[1])
    if (!cur || pin.properties.time > cur.properties.time || (pin.properties.time === cur.properties.time && sev > cur.properties.severity)) best.set(m[1], pin)
  }
  return [...best.values()]
}

// ---------- military aircraft (live) ----------
export function fromAdsb(json: unknown, asOf: string): Pin[] {
  const j = json as { ac?: Record<string, unknown>[]; now?: number }
  const now = num(j?.now) ?? Date.parse(asOf)
  const out: Pin[] = []
  for (const a of j?.ac ?? []) {
    const lon = num(a.lon)
    const lat = num(a.lat)
    if (!okLonLat(lon, lat)) continue
    const hex = clean(a.hex, 8)
    const call = clean(a.flight, 10)
    const seen = num(a.seen_pos) ?? num(a.seen) ?? 0
    const alt = a.alt_baro === 'ground' ? 'on ground' : num(a.alt_baro) !== null ? `${Math.round(num(a.alt_baro)!).toLocaleString('en-AU')} ft` : ''
    out.push({
      type: 'Feature',
      geometry: pt(lon, lat!),
      properties: {
        layer: 'military', kind: 'aircraft', id: `adsb:${hex}`, title: call || clean(a.r, 12) || hex, place: [clean(a.t, 10), clean(a.r, 12)].filter(Boolean).join(' · '),
        time: new Date(now - seen * 1000).toISOString(), severity: 0, value: num(a.track), unit: 'track °',
        detail: [alt, num(a.gs) !== null ? `${Math.round(num(a.gs)!)} kt` : ''].filter(Boolean).join(' · ') || null,
        source: 'adsb.lol (ODbL)', sourceUrl: `https://globe.adsb.lol/?icao=${hex}`, asOf,
      },
    })
  }
  return out
}

// ---------- conflicts (GDELT 2.0 event files) ----------
export interface GdeltEvent {
  id: string
  added: string // ISO
  root: string
  /** full CAMEO event code, e.g. 195 (aerial weapons) */
  code: string
  /** actor 1 and 2: CAMEO country code (ISO3-like, '' unknown) and type 1 (MIL, GOV, REB, INS, SEP, UAF, CVL...) */
  a1: { c: string; t: string }
  a2: { c: string; t: string }
  lat: number
  lon: number
  place: string
  fips: string
  url: string | null
}
/** GDELT export rows → violent events (CAMEO roots 18 assault, 19 fight, 20 mass violence) that have a place, with both actors. Which ones count as war is decided in wars.ts. */
export function parseGdelt(tsv: string): GdeltEvent[] {
  const out: GdeltEvent[] = []
  for (const line of tsv.split('\n')) {
    const c = line.split('\t')
    if (c.length < 61) continue
    const root = c[28]
    if (root !== '18' && root !== '19' && root !== '20') continue
    const lat = num(c[56])
    const lon = num(c[57])
    if (!okLonLat(lon, lat) || (lat === 0 && lon === 0)) continue
    const a = c[59]
    if (!/^\d{14}$/.test(a)) continue
    const code = (s: string) => (/^[A-Z]{0,3}$/.test(s) ? s : '')
    out.push({
      id: c[0], added: `${a.slice(0, 4)}-${a.slice(4, 6)}-${a.slice(6, 8)}T${a.slice(8, 10)}:${a.slice(10, 12)}:${a.slice(12, 14)}Z`, root,
      code: /^\d{2,4}$/.test(c[26]) ? c[26] : root, a1: { c: code(c[7]), t: code(c[12]) }, a2: { c: code(c[17]), t: code(c[22]) },
      lat: lat!, lon: lon!, place: clean(c[52], 80), fips: clean(c[53], 3), url: webUrl(c[60]),
    })
  }
  return out
}

/** 0.5° cells per war (key `war|lat,lon`) with counts in 6-hour buckets (keeps 7 days small). */
export interface Cells {
  [key: string]: { war: string; place: string; fips: string; b: Record<string, number>; urls: string[] }
}
export const bucketOf = (isoTime: string) => `${isoTime.slice(0, 10)}T${String(Math.floor(Number(isoTime.slice(11, 13)) / 6) * 6).padStart(2, '0')}`
/** Adds events that belong to a war (`war` = key from wars.ts warKey); others are not stored. */
export function addToCells(cells: Cells, events: (GdeltEvent & { war: string })[]): Cells {
  for (const e of events) {
    const k = `${e.war}|${Math.floor(e.lat * 2) / 2},${Math.floor(e.lon * 2) / 2}`
    const c = (cells[k] ??= { war: e.war, place: e.place, fips: e.fips, b: {}, urls: [] })
    const b = bucketOf(e.added)
    c.b[b] = (c.b[b] ?? 0) + 1
    if (e.url && !c.urls.includes(e.url)) c.urls = [e.url, ...c.urls].slice(0, 3)
  }
  return cells
}
export function pruneCells(cells: Cells, now: Date): Cells {
  const keep = bucketOf(new Date(now.getTime() - 7 * 86400_000).toISOString())
  const out: Cells = {}
  for (const [k, c] of Object.entries(cells)) {
    if (!c.war || !k.includes('|')) continue // cells from before the war rule (29 Nov 2026) are dropped
    const b = Object.fromEntries(Object.entries(c.b).filter(([t]) => t >= keep))
    if (Object.keys(b).length) out[k] = { ...c, b }
  }
  return out
}
/** Pins for the cells of current wars only (`wars`: war key → name and popup text); every other cell is left out. */
export function cellPins(cells: Cells, now: Date, asOf: string, wars: Map<string, { name: string; detail: string }>): Pin[] {
  const since = (h: number) => bucketOf(new Date(now.getTime() - h * 3600_000).toISOString())
  const [s1, s2, s7] = [since(24), since(48), since(168)]
  const out: Pin[] = []
  for (const [k, c] of Object.entries(cells)) {
    const war = wars.get(c.war)
    if (!war) continue
    const sum = (from: string) => Object.entries(c.b).filter(([t]) => t >= from).reduce((s, [, n]) => s + n, 0)
    const w = { d1: sum(s1), d2: sum(s2), d7: sum(s7) }
    if (!w.d7) continue
    const [lat, lon] = k.slice(k.indexOf('|') + 1).split(',').map(Number)
    const last = Object.keys(c.b).sort().at(-1)!
    out.push({
      type: 'Feature',
      geometry: pt(lon + 0.25, lat + 0.25),
      properties: {
        layer: 'conflicts', kind: 'cell', id: `gdelt:${k}`, title: clean(`${war.name}: ${w.d7} media-reported combat events here (7 days)`, 200), place: c.place,
        time: `${last}:00:00.000Z`, severity: (w.d1 >= 50 ? 3 : w.d1 >= 15 ? 2 : w.d1 >= 5 ? 1 : 0) as PinProps['severity'], value: w.d1, unit: 'events in 24 h', w,
        detail: clean(war.detail, 400), iso2: null,
        source: 'GDELT 2.0', sourceUrl: c.urls[0] ?? 'https://www.gdeltproject.org/', asOf,
      },
    })
  }
  return out.sort((a, b) => (b.properties.w!.d7 - a.properties.w!.d7)).slice(0, 1500)
}

// ---------- hotspots ----------
export interface HotspotParts {
  conflict24: number
  /** conflict events a day before the last 24 h (null while fewer than 2 days are collected) */
  conflictDailyAvg7: number | null
  disastersRed: number
  disastersOrange: number
  outages: number
  stories: number
}
/**
 * Deterministic activity score with its parts. Not a forecast. Change counts more than volume
 * (otherwise countries with the most media always top the list): log of today's conflict events,
 * plus 6 × the rise over the country's own daily baseline (capped at 5×), plus disasters,
 * outages and news stories. No baseline yet → no rise term.
 */
export function hotspotScore(p: HotspotParts): number {
  const rise = p.conflictDailyAvg7 && p.conflictDailyAvg7 > 0 ? Math.max(0, p.conflict24 / p.conflictDailyAvg7 - 1) : 0
  const s = Math.log2(1 + p.conflict24) + 6 * Math.min(rise, 5) + 4 * p.disastersRed + 2 * p.disastersOrange + 2 * p.outages + Math.min(p.stories, 10)
  return Math.round(s * 10) / 10
}

/** Daily baseline of a cell set before the last 24 h, from the days actually collected (null under 2 days). */
export function baselineDays(cells: Cells, now: Date): number {
  const first = Object.values(cells).flatMap((c) => Object.keys(c.b)).sort()[0]
  if (!first) return 0
  return Math.min(7, (now.getTime() - Date.parse(`${first}:00:00Z`)) / 86400_000)
}

// ---------- windows, caps ----------
export type Window = '24h' | '48h' | '7d'
export const WINDOW_H: Record<Window, number> = { '24h': 24, '48h': 48, '7d': 168 }
/** Is the pin inside the time window? Uses when it happened, never when it was fetched. Static layers are always in. */
export function inWindow(p: PinProps, w: Window, now: Date = new Date()): boolean {
  if (p.layer === 'bases' || p.layer === 'nuclear' || p.layer === 'sanctions' || p.layer === 'waterways' || p.layer === 'hotspots') return true
  if (p.layer === 'conflicts' && p.w) return (w === '24h' ? p.w.d1 : w === '48h' ? p.w.d2 : p.w.d7) > 0
  return now.getTime() - Date.parse(p.time) <= WINDOW_H[w] * 3600_000
}

/** Most important (when rated), then most severe and most recent first, capped. */
export function cap(pins: Pin[], n = MAX_FEATURES): Pin[] {
  // stable: equal severity and time keep their order (hotspots arrive already ranked by score)
  return [...pins].sort((a, b) => (b.properties.importance ?? 0) - (a.properties.importance ?? 0) || b.properties.severity - a.properties.severity || (a.properties.time < b.properties.time ? 1 : a.properties.time > b.properties.time ? -1 : 0)).slice(0, n)
}

/** A layer file must stay under 900 KB (GitHub reads, app memory). */
export function layerJson(features: Pin[]): string {
  const text = JSON.stringify({ type: 'FeatureCollection', features } satisfies Layer)
  if (new TextEncoder().encode(text).length > MAX_BYTES) throw new Error(`layer too big: ${Math.round(text.length / 1024)} KB (limit 900 KB)`)
  return text
}

// ---------- gazetteer: story → place ----------
export interface Place {
  n: string
  a: string[]
  t: 'country' | 'city' | 'chokepoint'
  iso2: string | null
  fips?: string | null
  iso3?: string | null
  lat: number
  lon: number
  /** cities: biggest population; countries: population estimate (Natural Earth, 2019) */
  pop?: number
  /** countries: GDP in million US$ (Natural Earth, 2019) */
  gdp?: number
  portid?: string
}
export interface Geo {
  lat: number
  lon: number
  name: string
  precision: 'city' | 'country' | 'chokepoint'
}
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const reCache = new Map<string, RegExp>()
function mentions(text: string, p: Place): number {
  let n = 0
  for (const name of [p.n, ...p.a]) {
    if (name.length < 3 && !/^[A-Z.]{2,4}$/.test(name)) continue
    let re = reCache.get(name)
    if (!re) reCache.set(name, (re = new RegExp(`(^|[^\\p{L}])${esc(name)}(?![\\p{L}])`, 'gu')))
    n += (text.match(re) ?? []).length
  }
  return n
}

const cityNames = new WeakMap<Place[], Set<string>>()

/** One place clearly dominates the text → its point; a tie or nothing → null (never a guess). Names of people and organisations do not count (placeNames.ts). */
export function geocode(raw: string, places: Place[]): Geo | null {
  let names = cityNames.get(places)
  if (!names) cityNames.set(places, (names = new Set(places.filter((p) => p.t === 'city').flatMap((p) => [p.n, ...p.a]))))
  const text = maskNames(raw, names)
  const byCountry = new Map<string, number>()
  const cities: { p: Place; n: number }[] = []
  const chokes: { p: Place; n: number }[] = []
  for (const p of places) {
    const n = mentions(text, p)
    if (!n) continue
    if (p.t === 'chokepoint') chokes.push({ p, n })
    else {
      if (p.t === 'city') cities.push({ p, n })
      if (p.iso2) byCountry.set(p.iso2, (byCountry.get(p.iso2) ?? 0) + n)
    }
  }
  chokes.sort((a, b) => b.n - a.n)
  if (chokes.length && (chokes.length === 1 || chokes[0].n > chokes[1].n)) return { lat: chokes[0].p.lat, lon: chokes[0].p.lon, name: chokes[0].p.n, precision: 'chokepoint' }
  const ranked = [...byCountry.entries()].sort((a, b) => b[1] - a[1])
  if (!ranked.length || (ranked[1] && ranked[1][1] === ranked[0][1])) return null
  const iso2 = ranked[0][0]
  const city = cities.filter((c) => c.p.iso2 === iso2).sort((a, b) => b.n - a.n || (b.p.pop ?? 0) - (a.p.pop ?? 0))[0]
  if (city) return { lat: city.p.lat, lon: city.p.lon, name: city.p.n, precision: 'city' }
  const c = places.find((p) => p.t === 'country' && p.iso2 === iso2)
  return c ? { lat: c.lat, lon: c.lon, name: c.n, precision: 'country' } : null
}
