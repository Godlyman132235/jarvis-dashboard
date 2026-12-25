// Importance 1–5 for every map dot (Part 4b). Our own rule, not a fact, and the popup says so.
// `why` holds only the reasons (the popup adds "N/5, our rule, not a fact") to keep layer files small.
// importance = 1 + people + economy + other (each part 0–2, in halves), rounded, kept to 1–5.
//  people:  who is exposed: USGS PAGER alert, big cities nearby (Natural Earth city list),
//           country population (outages), combat reports (wars)
//  economy: big economy (country GDP rank, Natural Earth 2019), world trade chokepoint nearby,
//           a ticker from Sahaj's holdings/watchlist (news)
//  other:   the source's own severity, recency (24 h), a current war nearby (aircraft, bases, plants)
// Never guesses: a part with no data scores 0 and its reason says [NO DATA: ...].
import { distanceKm, type Pin, type Place } from './core'

export interface RateCtx {
  now: Date
  cities: { n: string; iso2: string | null; lon: number; lat: number; pop: number }[]
  /** iso2 → country facts */
  countries: Map<string, { n: string; pop: number | null; gdpRank: number | null }>
  /** points of current-war dots (conflicts layer) */
  wars: [number, number][]
  chokepoints: { n: string; lon: number; lat: number }[]
}
export interface Rating {
  importance: 1 | 2 | 3 | 4 | 5
  why: string
}

/** Context from the gazetteer (countries carry pop + gdp from Natural Earth) and the current-war dots. */
export function rateCtx(places: (Place & { pop?: number | null; gdp?: number | null })[], now: Date, conflicts: Pin[] = []): RateCtx {
  const cs = places.filter((p) => p.t === 'country' && p.iso2)
  const ranked = cs.filter((c) => typeof c.gdp === 'number' && c.gdp > 0).sort((a, b) => b.gdp! - a.gdp!)
  return {
    now,
    cities: places.filter((p) => p.t === 'city' && typeof p.pop === 'number').map((p) => ({ n: p.n, iso2: p.iso2, lon: p.lon, lat: p.lat, pop: p.pop! })),
    countries: new Map(cs.map((c) => [c.iso2!, { n: c.n, pop: typeof c.pop === 'number' ? c.pop : null, gdpRank: ranked.indexOf(c) >= 0 ? ranked.indexOf(c) + 1 : null }])),
    wars: conflicts.filter((p) => p.geometry.type === 'Point').map((p) => p.geometry.coordinates as [number, number]),
    chokepoints: places.filter((p) => p.t === 'chokepoint').map((p) => ({ n: p.n, lon: p.lon, lat: p.lat })),
  }
}

const half = (x: number) => Math.min(2, Math.max(0, Math.round(x * 2) / 2))
const millions = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : `${Math.round(n / 1e3)}k`)
const km = (x: number) => `${Math.round(x)} km`

function biggestCityNear(ctx: RateCtx, at: [number, number], r: number) {
  let best: { c: RateCtx['cities'][number]; d: number } | null = null
  for (const c of ctx.cities) {
    const d = distanceKm(at, [c.lon, c.lat])
    if (d <= r && (!best || c.pop > best.c.pop)) best = { c, d }
  }
  return best
}
function nearest(points: [number, number][], at: [number, number], r: number): number | null {
  let best: number | null = null
  for (const p of points) {
    const d = distanceKm(at, p)
    if (d <= r && (best === null || d < best)) best = d
  }
  return best
}
const cityPoints = (pop: number) => (pop >= 1e7 ? 1.5 : pop >= 3e6 ? 1 : pop >= 1e6 ? 0.5 : 0)

/** Economy part from a country: top-10 economy 1, top-30 0.5. */
function economyOf(ctx: RateCtx, iso2: string | null | undefined): [number, string] {
  const c = iso2 ? ctx.countries.get(iso2) : undefined
  if (!c) return [0, '[NO DATA: country not known]']
  if (c.gdpRank === null) return [0, `[NO DATA: no GDP for ${c.n}]`]
  return [c.gdpRank <= 10 ? 1 : c.gdpRank <= 30 ? 0.5 : 0, `${c.n} is economy #${c.gdpRank}`]
}
function chokepointNear(ctx: RateCtx, at: [number, number], r = 300): [number, string] | null {
  for (const c of ctx.chokepoints) {
    const d = distanceKm(at, [c.lon, c.lat])
    if (d <= r) return [1, `${c.n} ${km(d)} away`]
  }
  return null
}
function warNear(ctx: RateCtx, at: [number, number], r = 300): [number, string] | null {
  const d = nearest(ctx.wars, at, r)
  return d === null ? null : [1.5, `current war combat reports within ${r} km`] // no exact km: wars move each run and kept layers would be rewritten every time
}
const SEV_POINTS = [0, 0.5, 1, 1.5]

export function rate(pin: Pin, ctx: RateCtx): Rating {
  const p = pin.properties
  const at: [number, number] | null = pin.geometry.type === 'Point' ? (pin.geometry.coordinates as [number, number]) : null
  const recent = ctx.now.getTime() - Date.parse(p.time) <= 24 * 3600_000
  let people: [number, string] = [0, '']
  let economy: [number, string] = [0, '']
  let other: [number, string] = [SEV_POINTS[p.severity] + (recent ? 0.5 : 0), `source level ${p.severity}/3${recent ? ', last 24 h' : ''}`]

  switch (p.layer) {
    case 'natural':
    case 'weather': {
      const r = p.kind === 'cyclone' || p.kind === 'storm' ? 300 : p.kind === 'quake' ? 150 : 100
      const city = at ? biggestCityNear(ctx, at, r) : null
      const pager = /PAGER alert (green|yellow|orange|red)/.exec(p.detail ?? '')?.[1]
      // USGS PAGER (expected impact on people) wins when a quake has it; otherwise a big city nearby,
      // counted no higher than the event's own level allows (a small quake near a big city is still small)
      const pagerPts = pager === 'red' ? 2 : pager === 'orange' ? 1.5 : pager === 'yellow' ? 1 : 0
      const cityPts = city ? Math.min(cityPoints(city.c.pop), [0.5, 1, 1.5, 1.5][p.severity]) : 0
      const tsunami = /tsunami flag set/.test(p.detail ?? '') ? 0.5 : 0
      const parts = [pager ? `USGS PAGER ${pager}` : '', city ? `${city.c.n} (${millions(city.c.pop)}) ${km(city.d)} away` : `no big city within ${r} km`, tsunami ? 'tsunami flag' : '']
      people = [(pager ? pagerPts : cityPts) + tsunami, parts.filter(Boolean).join(', ')]
      // a big economy counts only when one of its big cities (1M+) is in reach
      const iso = p.iso2 ?? city?.c.iso2 ?? null
      economy = !iso ? [0, '[NO DATA: country not known]'] : city && city.c.pop >= 1e6 ? economyOf(ctx, iso) : [0, `no city of 1M+ within ${r} km`]
      const choke = at ? chokepointNear(ctx, at) : null
      if (choke) economy = [economy[0] + choke[0], `${economy[1].startsWith('[') ? '' : `${economy[1]}, `}${choke[1]}`]
      break
    }
    case 'outages': {
      const c = p.iso2 ? ctx.countries.get(p.iso2) : undefined
      people = c?.pop ? [c.pop >= 1e8 ? 1.5 : c.pop >= 3e7 ? 1 : c.pop >= 5e6 ? 0.5 : 0, `${c.n} has ${millions(c.pop)} people`] : [0, '[NO DATA: country population not known]']
      economy = economyOf(ctx, p.iso2)
      break
    }
    case 'conflicts': {
      const d1 = p.w?.d1 ?? 0
      const city = at ? biggestCityNear(ctx, at, 50) : null
      people = [Math.max(d1 >= 50 ? 2 : d1 >= 15 ? 1.5 : d1 >= 5 ? 1 : d1 >= 1 ? 0.5 : 0, city ? cityPoints(city.c.pop) : 0), `${d1} combat reports in 24 h${city ? `, ${city.c.n} (${millions(city.c.pop)}) ${km(city.d)} away` : ''}`]
      const choke = at ? chokepointNear(ctx, at) : null
      economy = choke ?? [0, 'no trade chokepoint within 300 km']
      break
    }
    case 'hotspots': {
      const rank = Number(/^#(\d+)/.exec(p.title)?.[1] ?? 10)
      const imp = (rank <= 2 ? 5 : rank <= 4 ? 4 : rank <= 7 ? 3 : 2) as Rating['importance']
      return { importance: imp, why: `ranked #${rank} of 10 by activity score.` }
    }
    case 'military':
    case 'bases':
    case 'nuclear': {
      const war = at ? warNear(ctx, at) : null
      const base = p.layer === 'military' ? (/on ground/.test(p.detail ?? '') ? 0 : 0.5) : p.layer === 'bases' ? (p.severity >= 1 ? 0.5 : 0) : p.kind === 'power plant' ? 0.5 : 0
      const what = p.layer === 'military' ? (base ? 'flying' : 'on the ground') : p.layer === 'bases' ? (base ? 'air/naval base' : 'other base') : base ? 'operating plant' : 'closed plant'
      other = [base + (war?.[0] ?? 0), [what, war?.[1] ?? 'no war within 300 km'].join(', ')]
      if (p.layer === 'nuclear' && at) {
        const city = biggestCityNear(ctx, at, 100)
        people = city ? [cityPoints(city.c.pop), `${city.c.n} (${millions(city.c.pop)}) ${km(city.d)} away`] : [0, 'no big city within 100 km']
      }
      break
    }
    case 'sanctions':
      economy = economyOf(ctx, p.iso2)
      other = [SEV_POINTS[p.severity], `${p.value ?? '?'} US sanctions entries`]
      break
    case 'waterways': {
      economy = [1.5, `world trade chokepoint${p.value !== null && p.value !== undefined ? `, ${p.value} ships a day` : ''}`]
      const war = at ? warNear(ctx, at) : null
      other = [SEV_POINTS[p.severity] + (war ? 1 : 0), [p.severity ? `traffic down (level ${p.severity}/3)` : 'traffic normal', war?.[1] ?? ''].filter(Boolean).join(', ')]
      break
    }
    case 'economic': {
      const tickers = /(?:^|· )tickers (.+)$/.exec(p.detail ?? '')?.[1]
      const c = p.iso2 ? ctx.countries.get(p.iso2) : [...ctx.countries.values()].find((x) => x.n === p.place)
      economy = tickers ? [1.5, `about ${tickers.split(' ').slice(0, 3).join(', ')} (your list)`] : c?.gdpRank ? [c.gdpRank <= 10 ? 1 : c.gdpRank <= 30 ? 0.5 : 0, `${c.n} is economy #${c.gdpRank}`] : [0, 'no ticker from your list']
      const outlets = p.value ?? 0
      other = [(outlets >= 10 ? 1.5 : outlets >= 5 ? 1 : outlets >= 2 ? 0.5 : 0) + (recent ? 0.5 : 0), `${outlets} outlets${recent ? ', last 24 h' : ''}`]
      break
    }
  }
  const [pp, ep, op] = [half(people[0]), half(economy[0]), half(other[0])]
  const imp = Math.min(5, Math.max(1, Math.round(1 + pp + ep + op))) as Rating['importance']
  const why = [people[1] && `people: ${people[1]}`, economy[1] && `economy: ${economy[1]}`, other[1] && `other: ${other[1]}`].filter(Boolean).join('; ')
  return { importance: imp, why: clip(`${why}.`) }
}

const clip = (s: string) => (s.length > 300 ? `${s.slice(0, 299)}…` : s)

/** Adds importance + why to every pin (returns new pins). */
export function rateAll(pins: Pin[], ctx: RateCtx): Pin[] {
  return pins.map((x) => ({ ...x, properties: { ...x.properties, ...rate(x, ctx) } }))
}
