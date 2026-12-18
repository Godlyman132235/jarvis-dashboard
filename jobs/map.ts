// Map job (every 3 h, Phase 6). Plain code: fetch free sources → pins → map/layers/*.geojson.
// A failed source keeps its last good file and is marked stale in map/meta.json (never emptied).
// Static layers (bases, nuclear, sanctions) rebuild weekly; chokepoints daily; GDELT incrementally.
import { inflateRawSync } from 'node:zlib'
import {
  addToCells, cap, cellPins, centroid, clean, dedupeQuakes, fromAdsb, fromEonet, fromGdacs, fromIoda, fromNws, fromUsgs,
  baselineDays, hotspotScore, layerJson, parseGdelt, pruneCells, webUrl, type Cells, type LayerId, type Pin, type Place,
} from '../app/src/map/core'
import type { Story } from '../app/src/news/core'
import { economicWhy } from '../app/src/news/economic'
import { placeLabel } from '../app/src/news/where'
import { DataClient, noTokenHelp, readToken } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'
import { addToWarState, currentWars, emptyWarState, pruneWarState, warDetail, warKey, type WarList, type WarState, type WarSummary } from '../app/src/map/wars'
import { rateAll, rateCtx } from '../app/src/map/importance'
import gazetteer from './gazetteer.json'
import warList from './wars.json'
import { writeWidget } from './widget-write'

const UA = { 'User-Agent': 'jarvis-dashboard personal-research-tool (map job)', Accept: 'application/json, application/geo+json, */*' }
const places = gazetteer.places as Place[]
const countries = places.filter((p) => p.t === 'country')
const byIso = new Map(countries.map((c) => [c.iso2!, c]))
const byFips = new Map(countries.filter((c) => c.fips).map((c) => [c.fips!, c]))
if (byFips.has('GZ')) byFips.set('WE', byFips.get('GZ')!) // GDELT: Gaza GZ, West Bank WE → Palestine
const WARS = warList as WarList
// CAMEO country code → FIPS land codes and a name (Natural Earth 1:110m, plus small states it leaves out)
const EXTRA_ISO3: Record<string, { fips: string[]; n: string }> = {
  PSE: { fips: ['GZ', 'WE'], n: 'Palestine' }, BHR: { fips: ['BA'], n: 'Bahrain' }, SGP: { fips: ['SN'], n: 'Singapore' },
  MLT: { fips: ['MT'], n: 'Malta' }, MDV: { fips: ['MV'], n: 'Maldives' }, HKG: { fips: ['HK'], n: 'Hong Kong' },
}
const byIso3 = new Map(countries.filter((c) => c.iso3).map((c) => [c.iso3!, c]))
const fipsOf = (iso3: string) => EXTRA_ISO3[iso3]?.fips ?? (byIso3.get(iso3)?.fips ? [byIso3.get(iso3)!.fips!] : [])
const nameOf = (iso3: string) => EXTRA_ISO3[iso3]?.n ?? byIso3.get(iso3)?.n ?? iso3

interface LayerMeta {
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
interface MapMeta {
  gdeltCursor?: string | null
  layers: Record<string, LayerMeta>
}

const INFO: Record<LayerId, { source: string; licence: string; limits: string }> = {
  natural: { source: 'USGS, GDACS, NASA EONET', licence: 'public domain (USGS, NASA); GDACS: cite', limits: 'Quakes M4.5+; GDACS Orange/Red only; same quake shown once (USGS wins)' },
  weather: { source: 'NWS (US), GDACS + EONET storms', licence: 'public domain (NWS, NASA); GDACS: cite', limits: 'US Severe/Extreme alerts only, plus cyclones and storms worldwide' },
  outages: { source: 'IODA (Georgia Tech)', licence: 'cite IODA', limits: 'Country-level signals; a score is a signal size, not people affected' },
  conflicts: { source: 'GDELT 2.0 + Wikipedia major wars list', licence: 'cite GDELT; Wikipedia CC BY-SA', limits: 'Current wars only: Wikipedia major wars with fighting in the last 14 days, plus auto-detected wars between countries; media-reported combat events in 0.5° cells, not verified casualties; geocoding can be wrong' },
  hotspots: { source: 'Jarvis activity score from GDELT (current wars), GDACS, IODA, news', licence: 'derived', limits: 'Activity score, not a forecast; parts shown on each' },
  military: { source: 'adsb.lol', licence: 'ODbL', limits: 'Only aircraft broadcasting ADS-B; most military aircraft do not' },
  bases: { source: 'Wikidata', licence: 'CC0', limits: 'Not complete or official; built weekly; closed bases left out where Wikidata says so' },
  nuclear: { source: 'Wikidata', licence: 'CC0', limits: 'Power plants listed on Wikidata; built weekly' },
  sanctions: { source: 'US Treasury OFAC SDN list', licence: 'public (US government)', limits: 'US sanctions only; country fill from a programme table (see source link)' },
  waterways: { source: 'IMF PortWatch', licence: 'IMF PortWatch (licence not stated by the service)', limits: 'Daily transits ~4 days behind; last 7 days vs previous 30' },
  economic: { source: 'Jarvis news (Phase 5)', licence: 'headlines link to outlets', limits: 'Only stories about the economy, trade, markets or company business (word check on the headlines), placed confidently on one place' },
}

const get = async (url: string, ms = 40_000) => {
  const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(ms), redirect: 'follow' })
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`)
  return r
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const getJson = async (url: string): Promise<any> => (await get(url)).json()

/** First file inside a ZIP (GDELT export files). */
function unzipFirst(buf: Buffer): string {
  if (buf.readUInt32LE(0) !== 0x04034b50) throw new Error('not a zip')
  const method = buf.readUInt16LE(8)
  const size = buf.readUInt32LE(18)
  const start = 30 + buf.readUInt16LE(26) + buf.readUInt16LE(28)
  const data = buf.subarray(start, start + size)
  return (method === 8 ? inflateRawSync(data) : data).toString('utf8')
}

const gdeltStamp = (d: Date) => d.toISOString().replace(/[-:T]/g, '').slice(0, 12) + '00'
const fromStamp = (s: string) => new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:00Z`)

/** Hand table: OFAC programme → countries it targets (source: ofac.treasury.gov sanctions programs list). */
const PROGRAMMES: [RegExp, string[]][] = [
  [/^RUSSIA|^CAATSA - RUSSIA|^UKRAINE-EO1366[0-2]|^UKRAINE-EO13685/, ['RU']], [/^IRAN|^IRGC|^IFSR|^HRIT-IR|^CAATSA - IRAN/, ['IR']],
  [/^DPRK/, ['KP']], [/^VENEZUELA/, ['VE']], [/^CUBA/, ['CU']], [/^BELARUS/, ['BY']], [/^BURMA/, ['MM']], [/^SYRIA/, ['SY']],
  [/^IRAQ/, ['IQ']], [/^LIBYA/, ['LY']], [/^SOMALIA/, ['SO']], [/^SUDAN/, ['SD']], [/^SOUTH SUDAN/, ['SS']], [/^CAR$/, ['CF']],
  [/^DRCONGO/, ['CD']], [/^NICARAGUA/, ['NI']], [/^LEBANON/, ['LB']], [/^YEMEN/, ['YE']], [/^MALI/, ['ML']], [/^ETHIOPIA/, ['ET']],
  [/^BALKANS/, ['RS', 'BA', 'ME', 'MK', 'XK']], [/^ZIMBABWE/, ['ZW']], [/^HK-EO13936/, ['CN']],
]

async function wikidata(sparql: string) {
  const r = await get(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`, 90_000)
  return ((await r.json()) as { results: { bindings: Record<string, { value: string }>[] } }).results.bindings
}
const wkt = (s: string): [number, number] | null => {
  const m = /^Point\(([-\d.]+) ([-\d.]+)\)$/.exec(s)
  return m ? [Number(m[1]), Number(m[2])] : null
}

export async function runMap(data: DataClient, o: { now?: Date; log?: (s: string) => void; only?: LayerId[]; backfillDays?: number } = {}) {
  const log = o.log ?? ((s: string) => console.error(s))
  const now = o.now ?? new Date()
  const asOf = now.toISOString()
  const today = asOf.slice(0, 10)
  const meta: MapMeta = (await data.readJson<MapMeta>('map/meta.json')).data ?? { layers: {} }
  const want = (l: LayerId) => !o.only || o.only.includes(l)
  const built: Partial<Record<LayerId, Pin[]>> = {}

  /** Build one layer; on failure keep the last good file and mark it stale. */
  const LIMIT: Partial<Record<LayerId, number>> = { bases: 2000, conflicts: 1500, nuclear: 800 } // bases: 2,000 most important (900 KB file limit with importance + why)
  const layer = async (id: LayerId, fn: () => Promise<Pin[]>, every?: { days: number }) => {
    if (!want(id)) return
    const prev = meta.layers[id]
    // importance needs the current-war dots, so conflicts are built before it is used (see order below)
    const rated = async (pins: Pin[]) => {
      if (id !== 'conflicts' && !built.conflicts) built.conflicts = (await data.readJson<{ features: Pin[] }>('map/layers/conflicts.geojson').catch(() => ({ data: null }))).data?.features ?? [] // last good war dots
      return rateAll(pins, rateCtx(places, now, id === 'conflicts' ? [] : built.conflicts ?? []))
    }
    if (every && prev?.ok && prev.built && (Date.parse(today) - Date.parse(prev.built)) / 86400_000 < every.days) {
      // kept, but importance is re-rated (wars move); written only when it changed
      try {
        const old = (await data.readJson<{ features: Pin[] }>(`map/layers/${id}.geojson`)).data
        if (old?.features) {
          const pins = cap(await rated(old.features), LIMIT[id])
          const text = layerJson(pins)
          if (text !== layerJson(old.features) && !validate(`map/layers/${id}.geojson`, JSON.parse(text))) {
            await data.writeText(`map/layers/${id}.geojson`, text + '\n', `map: ${id} importance`)
            prev.count = pins.length
          }
        }
      } catch (e) {
        log(`${id}: importance not refreshed (${(e as Error).message.slice(0, 120)})`)
      }
      log(`${id}: kept (built ${prev.built})`)
      return
    }
    try {
      const pins = cap(await rated(await fn()), LIMIT[id])
      const text = layerJson(pins)
      const problem = validate(`map/layers/${id}.geojson`, JSON.parse(text))
      if (problem) throw new Error(problem)
      await data.writeText(`map/layers/${id}.geojson`, text + '\n', `map: ${id}`)
      built[id] = pins
      meta.layers[id] = { asOf, ok: true, count: pins.length, ...INFO[id], ...(every ? { built: today } : {}) }
      log(`${id}: ${pins.length}`)
    } catch (e) {
      const msg = (e as Error).message.slice(0, 200)
      meta.layers[id] = prev ? { ...prev, stale: true, error: msg } : { asOf, ok: false, count: 0, ...INFO[id], error: msg }
      log(`${id}: FAILED (${msg}) — kept last good`)
    }
  }

  const within7 = (p: Pin) => now.getTime() - Date.parse(p.properties.time) <= 7 * 86400_000
  let gdacsPins: Pin[] = []
  let eonetPins: Pin[] = []
  const loadGdacs = async () => (gdacsPins = fromGdacs(await getJson('https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=EQ,TC,FL,VO,WF,DR&alertlevel=Orange;Red'), asOf).filter(within7))
  const loadEonet = async () => (eonetPins = fromEonet(await getJson('https://eonet.gsfc.nasa.gov/api/v3/events/geojson?status=open&days=7'), asOf))

  // 1. natural (USGS week + GDACS + EONET, quakes once)
  await layer('natural', async () => {
    const usgs = fromUsgs(await getJson('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson'), asOf)
    await Promise.allSettled([loadGdacs(), loadEonet()])
    return dedupeQuakes([...usgs, ...gdacsPins, ...eonetPins].filter((p) => p.properties.layer === 'natural'))
  })

  // 2. weather: NWS (zone centres cached in map/nws-zones.json) + cyclones/storms
  await layer('weather', async () => {
    const zones = (await data.readJson<Record<string, [number, number]>>('map/nws-zones.json')).data ?? {}
    const nws = await getJson('https://api.weather.gov/alerts/active?status=actual&severity=Severe,Extreme')
    const need = [...new Set(((nws.features ?? []) as { geometry: unknown; properties: { affectedZones?: string[] } }[]).filter((f) => !f.geometry).map((f) => f.properties.affectedZones?.[0]).filter((z): z is string => !!z && !zones[z] && /^https:\/\/api\.weather\.gov\/zones\//.test(z)))].slice(0, 40)
    for (const z of need) {
      try {
        const c = centroid((await getJson(z)).geometry)
        if (c) zones[z] = [Math.round(c[0] * 1e3) / 1e3, Math.round(c[1] * 1e3) / 1e3]
      } catch {
        /* unknown zone: that alert waits for the next run */
      }
    }
    if (need.length) await data.writeText('map/nws-zones.json', JSON.stringify(zones) + '\n', 'map: nws zone centres')
    if (!gdacsPins.length) await loadGdacs().catch(() => [])
    if (!eonetPins.length) await loadEonet().catch(() => [])
    return [...fromNws(nws, asOf, (z) => zones[z] ?? null), ...gdacsPins, ...eonetPins].filter((p) => p.properties.layer === 'weather')
  })

  // 3. outages (IODA, last 7 days)
  await layer('outages', async () => {
    const t = Math.floor(now.getTime() / 1000)
    const j = await getJson(`https://api.ioda.inetintel.cc.gatech.edu/v2/outages/events?entityType=country&from=${t - 7 * 86400}&until=${t}`)
    return fromIoda(j, asOf, (iso2) => (byIso.get(iso2) ? [byIso.get(iso2)!.lon, byIso.get(iso2)!.lat] : null))
  })

  // 4. conflicts: current wars only (app/src/map/wars.ts). GDELT 15-minute files newer than the cursor; with no
  // map/wars-state.json yet (first run after the war rule) it reads the last 14 days so the rule has its window.
  let cells: Cells = {}
  let wars: WarSummary[] = []
  await layer('conflicts', async () => {
    const saved = (await data.readJson<WarState>('map/wars-state.json')).data
    let state = saved?.v === 1 ? saved : emptyWarState()
    cells = saved ? pruneCells((await data.readJson<Cells>('map/gdelt-cells.json')).data ?? {}, now) : {}
    const last = /(\d{14})\.export\.CSV\.zip/.exec(await (await get('http://data.gdeltproject.org/gdeltv2/lastupdate.txt')).text())?.[1]
    if (!last) throw new Error('GDELT lastupdate.txt unreadable')
    const end = fromStamp(last)
    const savedCursor = saved ? (saved.cursor ?? meta.gdeltCursor ?? null) : null // the state's own cursor wins (meta.json is written last)
    const backfill = !savedCursor
    let t = backfill ? new Date(end.getTime() - (o.backfillDays ?? 14) * 86400_000) : new Date(fromStamp(savedCursor!).getTime() + 15 * 60_000)
    const stamps: string[] = []
    for (; t <= end && stamps.length < (backfill ? 1400 : 120); t = new Date(t.getTime() + 15 * 60_000)) stamps.push(gdeltStamp(t))
    let cursor = savedCursor
    let n = 0
    batches: for (let i = 0; i < stamps.length; i += 8) {
      const batch = stamps.slice(i, i + 8)
      const got = await Promise.allSettled(batch.map(async (st) => Buffer.from(await (await get(`http://data.gdeltproject.org/gdeltv2/${st}.export.CSV.zip`, 30_000)).arrayBuffer())))
      for (const [j, r] of got.entries()) {
        // only a missing file (404) is skipped; anything else (429, 5xx, timeout) stops here and the rest waits for the next run
        if (r.status === 'rejected' && !/ 404$/.test((r.reason as Error).message)) break batches
        if (r.status === 'fulfilled') {
          const ev = parseGdelt(unzipFirst(r.value)).flatMap((e) => {
            const war = warKey(e, WARS.wars, fipsOf)
            return war ? [{ ...e, war }] : []
          })
          addToCells(cells, ev)
          addToWarState(state, ev)
        }
        cursor = batch[j]
        n++
      }
    }
    meta.gdeltCursor = cursor
    state = { ...pruneWarState(state, now), cursor }
    cells = pruneCells(cells, now)
    wars = currentWars(state, WARS.wars, now, nameOf)
    // state (with the cursor) first: a crash between the two writes then loses some cells, never counts them twice
    await data.writeText('map/wars-state.json', JSON.stringify(state) + '\n', `map: wars (${wars.length} current)`)
    await data.writeText('map/gdelt-cells.json', JSON.stringify(cells) + '\n', `map: gdelt cells (${n} new files)`)
    log(`conflicts: ${n} GDELT files; current wars: ${wars.map((w) => `${w.name}${w.auto ? ' (auto)' : ''} ${w.events14}`).join(', ')}`)
    return cellPins(cells, now, asOf, new Map(wars.map((w) => [w.key, { name: w.auto ? `${w.name} (auto-detected)` : w.name, detail: warDetail(w, WARS) }])))
  })

  // 6. military aircraft (snapshot for Jarvis and offline; the app shows it live via /api/map/live)
  await layer('military', async () => fromAdsb(await getJson('https://api.adsb.lol/v2/mil'), asOf))

  // 7–8. bases and nuclear plants (Wikidata, weekly)
  await layer('bases', async () => {
    const rows = await wikidata(`SELECT ?i ?iLabel ?coord ?cLabel ?typeLabel WHERE { VALUES ?type { wd:Q695850 wd:Q1324633 wd:Q245016 wd:Q18691599 } ?i wdt:P31 ?type; wdt:P625 ?coord. FILTER NOT EXISTS { ?i wdt:P576 [] } FILTER NOT EXISTS { ?i wdt:P582 [] } OPTIONAL { ?i wdt:P17 ?c } SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT 6000`)
    const seen = new Set<string>()
    const out: Pin[] = []
    for (const r of rows) {
      const c = wkt(r.coord?.value ?? '')
      const id = r.i?.value?.split('/').pop() ?? ''
      if (!c || !id || seen.has(id) || /^Q\d+$/.test(r.iLabel?.value ?? '')) continue
      seen.add(id)
      out.push({ type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: { layer: 'bases', kind: clean(r.typeLabel?.value, 30), id: `wd:${id}`, title: clean(r.iLabel?.value, 120), place: clean(r.cLabel?.value, 80), time: asOf, severity: r.typeLabel?.value === 'airbase' || r.typeLabel?.value === 'naval base' ? 1 : 0, source: 'Wikidata (CC0)', sourceUrl: webUrl(r.i?.value), asOf } })
    }
    return out
  }, { days: 7 })
  await layer('nuclear', async () => {
    const rows = await wikidata(`SELECT ?i ?iLabel ?coord ?cLabel ?end WHERE { ?i wdt:P31 wd:Q134447; wdt:P625 ?coord. OPTIONAL { ?i wdt:P576 ?end } OPTIONAL { ?i wdt:P17 ?c } SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT 1500`)
    const seen = new Set<string>()
    const out: Pin[] = []
    for (const r of rows) {
      const c = wkt(r.coord?.value ?? '')
      const id = r.i?.value?.split('/').pop() ?? ''
      if (!c || !id || seen.has(id)) continue
      seen.add(id)
      const closed = !!r.end?.value
      out.push({ type: 'Feature', geometry: { type: 'Point', coordinates: c }, properties: { layer: 'nuclear', kind: closed ? 'closed plant' : 'power plant', id: `wd:${id}`, title: /^Q\d+$/.test(r.iLabel?.value ?? '') ? 'Nuclear power plant' : clean(r.iLabel?.value, 120), place: clean(r.cLabel?.value, 80), time: asOf, severity: closed ? 0 : 1, detail: closed ? `closed ${r.end.value.slice(0, 4)}` : null, source: 'Wikidata (CC0)', sourceUrl: webUrl(r.i?.value), asOf } })
    }
    return out
  }, { days: 7 })

  // 9. sanctions (OFAC SDN programmes → countries, weekly)
  await layer('sanctions', async () => {
    const csv = await (await get('https://www.treasury.gov/ofac/downloads/sdn.csv', 90_000)).text()
    const perCountry = new Map<string, { n: number; programmes: Set<string> }>()
    for (const line of csv.split('\n')) {
      const m = /^[^,]*,"[^"]*","[^"]*","([^"]*)"/.exec(line)
      if (!m) continue
      for (const prog of m[1].split(/\]\s*\[/).map((x) => x.replace(/[[\]]/g, '').trim()).filter(Boolean)) {
        for (const [re, isos] of PROGRAMMES) if (re.test(prog)) for (const iso2 of isos) {
          const c = perCountry.get(iso2) ?? { n: 0, programmes: new Set<string>() }
          c.n++
          c.programmes.add(prog)
          perCountry.set(iso2, c)
        }
      }
    }
    const shapes = (await getJson('https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson')) as { features: { properties: Record<string, string>; geometry: { type: string; coordinates: unknown } }[] }
    const round = (x: unknown): unknown => (Array.isArray(x) ? x.map(round) : typeof x === 'number' ? Math.round(x * 100) / 100 : x)
    const out: Pin[] = []
    for (const f of shapes.features) {
      const iso2 = f.properties.ISO_A2_EH !== '-99' ? f.properties.ISO_A2_EH : f.properties.ISO_A2
      const s = perCountry.get(iso2)
      if (!s) continue
      out.push({ type: 'Feature', geometry: { type: f.geometry.type as 'Polygon', coordinates: round(f.geometry.coordinates) }, properties: { layer: 'sanctions', kind: 'country', id: `ofac:${iso2}`, title: `US sanctions: ${s.n.toLocaleString('en-US')} SDN entries`, place: clean(f.properties.NAME, 80), time: asOf, severity: s.n >= 1000 ? 3 : s.n >= 200 ? 2 : s.n >= 30 ? 1 : 0, value: s.n, unit: 'SDN entries', iso2, detail: `US sanctions only. Programmes: ${[...s.programmes].slice(0, 8).join(', ')}${s.programmes.size > 8 ? '…' : ''}`, source: 'US Treasury OFAC', sourceUrl: 'https://ofac.treasury.gov/sanctions-programs-and-country-information', asOf } })
    }
    return out
  }, { days: 7 })

  // 10. waterways (IMF PortWatch daily transits, daily)
  await layer('waterways', async () => {
    const chokes = places.filter((p) => p.t === 'chokepoint' && p.portid)
    const since = new Date(now.getTime() - 50 * 86400_000).toISOString().slice(0, 10)
    const where = encodeURIComponent(`portid IN (${chokes.map((c) => `'${c.portid}'`).join(',')}) AND date >= DATE '${since}'`)
    const j = await getJson(`https://services9.arcgis.com/weJ1QsnbMYJlCHdG/ArcGIS/rest/services/Daily_Chokepoints_Data/FeatureServer/0/query?where=${where}&outFields=date,portid,n_total,n_tanker,n_container&orderByFields=date%20DESC&resultRecordCount=2000&f=json`)
    if (j.error) throw new Error(`PortWatch: ${clean(j.error.message, 80)}`)
    const rows = (j.features ?? []).map((f: { attributes: Record<string, unknown> }) => f.attributes) as { date: string; portid: string; n_total: number; n_tanker: number }[]
    return chokes.map((c): Pin => {
      const r = rows.filter((x) => x.portid === c.portid).sort((a, b) => (a.date < b.date ? 1 : -1))
      const last7 = r.slice(0, 7)
      const prev30 = r.slice(7, 37)
      const avg = (xs: typeof r) => (xs.length ? xs.reduce((s, x) => s + x.n_total, 0) / xs.length : null)
      const a7 = avg(last7)
      const a30 = avg(prev30)
      const change = a7 !== null && a30 ? ((a7 - a30) / a30) * 100 : null
      const latest = last7[0]?.date ?? null
      return {
        type: 'Feature', geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
        properties: {
          layer: 'waterways', kind: 'chokepoint', id: `pw:${c.portid}`, title: c.n, place: c.n, time: latest ? `${latest}T00:00:00.000Z` : asOf,
          severity: change === null ? 0 : change <= -50 ? 3 : change <= -30 ? 2 : change <= -15 ? 1 : 0,
          value: a7 === null ? null : Math.round(a7 * 10) / 10, unit: 'ships a day (7-day average)',
          detail: a7 === null ? '[NO DATA: no PortWatch transits for this chokepoint]' : `${change === null ? 'no 30-day baseline' : `${change >= 0 ? '+' : '−'}${Math.abs(change).toFixed(0)}% vs previous 30 days`} · latest day ${latest} · tankers ${last7[0]?.n_tanker ?? '—'}`,
          source: 'IMF PortWatch', sourceUrl: 'https://portwatch.imf.org/pages/chokepoints', asOf,
        },
      }
    })
  }, { days: 1 })

  // 11. economic: stories whose own headlines are about the economy (news/economic.ts) and that sit on one place.
  // Not the finance column: that also takes any story naming a watched stock and a business outlet's leftovers.
  let stories: Story[] = []
  await layer('economic', async () => {
    stories = (await data.readJson<Story[]>('news/stories.json')).data ?? []
    return stories.flatMap((s): Pin[] => {
      const about = s.geo ? economicWhy(s) : null
      if (!about) return []
      return [{
        type: 'Feature', geometry: { type: 'Point', coordinates: [s.geo!.lon, s.geo!.lat] },
        properties: { layer: 'economic', kind: 'story', id: `story:${s.id}`, title: clean(s.title, 180), place: placeLabel(s.geo!), time: s.last, severity: s.badges.includes('Confirmed') ? 1 : 0, value: new Set(s.articles.map((a) => a.outlet)).size, unit: 'outlets', iso2: s.geo!.iso2 ?? null, detail: [`about ${about}`, s.geo!.why ? `placed by: ${s.geo!.why}` : '', s.tickers.length ? `tickers ${s.tickers.join(' ')}` : ''].filter(Boolean).join(' · '), source: 'Jarvis news', sourceUrl: webUrl(s.articles[0]?.url), asOf },
      }]
    }).slice(0, 300)
  })

  // 5. hotspots: top 10 countries by activity score, parts shown (after the layers it is built from)
  await layer('hotspots', async () => {
    if (!stories.length) stories = (await data.readJson<Story[]>('news/stories.json')).data ?? []
    if (!Object.keys(cells).length) cells = pruneCells((await data.readJson<Cells>('map/gdelt-cells.json')).data ?? {}, now)
    if (!wars.length) {
      const st = (await data.readJson<WarState>('map/wars-state.json')).data
      if (st?.v === 1) wars = currentWars(pruneWarState(st, now), WARS.wars, now, nameOf)
    }
    const natural = built.natural ?? []
    const outages = built.outages ?? []
    // baseline: the days collected before the last 24 h (none until 2 days exist)
    const days = baselineDays(cells, now)
    const before = days >= 2 ? days - 1 : 0
    const rows = new Map<string, { conflict24: number; conflictDailyAvg7: number | null; disastersRed: number; disastersOrange: number; outages: number; stories: number }>()
    const row = (iso2: string) => rows.get(iso2) ?? (rows.set(iso2, { conflict24: 0, conflictDailyAvg7: before ? 0 : null, disastersRed: 0, disastersOrange: 0, outages: 0, stories: 0 }), rows.get(iso2)!)
    // conflict part = combat events of current wars only (not all media-reported violence)
    for (const p of cellPins(cells, now, asOf, new Map(wars.map((w) => [w.key, { name: w.name, detail: '' }])))) {
      const iso2 = byFips.get(cells[p.properties.id.slice(6)]?.fips ?? '')?.iso2
      if (!iso2) continue
      const r = row(iso2)
      r.conflict24 += p.properties.w!.d1
      if (before) r.conflictDailyAvg7! += (p.properties.w!.d7 - p.properties.w!.d1) / before
    }
    for (const p of natural) {
      if (p.properties.source !== 'GDACS' && !(p.properties.kind === 'quake' && p.properties.severity >= 2)) continue
      const c = countries.find((x) => p.properties.place.includes(x.n))
      if (!c) continue
      if (p.properties.severity >= 3) row(c.iso2!).disastersRed++
      else row(c.iso2!).disastersOrange++
    }
    for (const p of outages) if (p.properties.iso2 && p.properties.severity >= 2) row(p.properties.iso2).outages++
    for (const s of stories) {
      if (!s.geo) continue
      if (s.geo.iso2) row(s.geo.iso2).stories++
    }
    return [...rows.entries()]
      .map(([iso2, parts]) => ({ iso2, parts, score: hotspotScore(parts) }))
      .filter((x) => x.score > 0 && byIso.has(x.iso2))
      .sort((a, b) => b.score - a.score)
      .slice(0, 10)
      .map(({ iso2, parts, score }, i): Pin => {
        const c = byIso.get(iso2)!
        return {
          type: 'Feature', geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
          properties: {
            layer: 'hotspots', kind: 'country', id: `hot:${iso2}`, title: `#${i + 1} ${c.n}: activity score ${score}`, place: c.n, time: asOf, severity: i < 3 ? 3 : i < 6 ? 2 : 1, value: score, unit: 'activity score',
            iso2, parts: { ...parts, conflictDailyAvg7: parts.conflictDailyAvg7 === null ? -1 : Math.round(parts.conflictDailyAvg7 * 10) / 10 },
            detail: `War combat events 24 h: ${parts.conflict24} (${parts.conflictDailyAvg7 === null ? 'baseline building: under 2 days collected' : `daily baseline ${parts.conflictDailyAvg7.toFixed(1)}`}) · disasters red ${parts.disastersRed}, orange ${parts.disastersOrange} · outages ${parts.outages} · news stories ${parts.stories}. Activity score, not a forecast.`,
            source: 'Jarvis (GDELT, GDACS, USGS, IODA, news)', sourceUrl: null, asOf,
          },
        }
      })
  })

  const problem = validate('map/meta.json', meta)
  if (problem) throw new Error(problem)
  // the news job refreshes the economic layer between map runs: write only what this run built, over the newest file
  const mine = meta.layers
  await data.rewrite('map/meta.json', (cur) => {
    const now0 = cur ? (JSON.parse(cur) as MapMeta) : { layers: {} }
    const layers = { ...now0.layers }
    for (const id of Object.keys(mine)) if (want(id as LayerId) || !layers[id]) layers[id] = mine[id]
    return JSON.stringify({ ...now0, ...(want('conflicts') ? { gdeltCursor: meta.gdeltCursor } : {}), layers }, null, 1) + '\n'
  }, 'map: meta')
  // widget.json carries the map's health too (best effort)
  if (!o.only) await writeWidget(data, { now }).then((r) => log(`widget: ${r}`)).catch((e) => log(`widget: not written (${(e as Error).message})`))
  return meta
}

// CLI
if (process.argv[1] && /map\.(m?js|ts)$/.test(process.argv[1])) {
  const token = readToken()
  if (!token) {
    console.error(noTokenHelp())
    process.exit(1)
  }
  runMap(new DataClient({ token, repo: process.env.JARVIS_DATA_REPO }))
    .then(() => process.exit(0))
    .catch((e) => {
      console.error(`map job failed: ${(e as Error).message}`)
      process.exit(1)
    })
}
