// Current wars for the conflict layer (Part 4a, rule agreed with Sahaj 29 Nov 2026). Plain code.
// 1. Named wars: Wikipedia's "Major wars" list (10,000+ combat deaths a year), kept in jobs/wars.json.
//    One shows while GDELT still has fighting in its theatre in the last 14 days.
// 2. Auto-detected: a war between two countries that no named war covers, once it has fighting
//    on 10+ of the last 14 days, in 30+ outlets, with 50+ combat events (cut-offs set from
//    15–29 Nov 2026 real data). Both kinds drop off after 14 quiet days.
// GDELT is machine-coded news: counts are media reports, not verified events or casualties.
import { bucketOf, type GdeltEvent } from './core'

export interface NamedWar {
  id: string
  name: string
  wiki: string
  start: string
  deaths: string
  /** GDELT FIPS country codes where the fighting is */
  theatre: string[]
  /** CAMEO country codes that may be fighting there */
  parties: string[]
}
export interface WarList {
  source: string
  url: string
  revised: string
  wars: NamedWar[]
}

export const WAR_RULE = {
  windowDays: 14,
  /** a day with fewer combat events than this is quiet */
  quietBelow: 2,
  autoDays: 10,
  autoOutlets: 30,
  autoEvents: 50,
  /** outlets kept per 6-hour bucket (enough to count 30 distinct) */
  outletsPerBucket: 40,
} as const

const STATE = new Set(['', 'MIL', 'GOV'])
const GROUP = new Set(['REB', 'INS', 'SEP'])
const ARMED = new Set(['MIL', 'REB', 'INS', 'SEP', 'UAF'])

/**
 * Combat, not any violence: bombings (183), artillery and tanks (194), air strikes (195), ceasefire
 * violations (196), mass violence (20), or fighting (19) where an armed force is one of the actors.
 * Leaves out police, crime and "fight" used loosely (trade fights, election fights).
 */
export function isCombat(e: GdeltEvent): boolean {
  if (/^(183|194|195|196|20)/.test(e.code)) return true
  return e.root === '19' && (ARMED.has(e.a1.t) || ARMED.has(e.a2.t))
}

/**
 * Which war an event belongs to: `w:<id>` for a named war, `d:<AAA>-<BBB>` for a pair of
 * countries no named war covers, null for neither.
 * `fipsOf` maps a CAMEO country code to the FIPS codes of its land.
 */
export function warKey(e: GdeltEvent, wars: NamedWar[], fipsOf: (iso3: string) => string[]): string | null {
  if (!isCombat(e)) return null
  const { a1, a2 } = e
  for (const w of wars) {
    if (!w.theatre.includes(e.fips)) continue
    const ok = (c: string) => c === '' || w.parties.includes(c)
    if ((a1.c || a2.c) && ok(a1.c) && ok(a2.c)) return `w:${w.id}`
  }
  // a pair of countries' forces (or a state and an armed group of another country), fighting on one side's land
  if (!a1.c || !a2.c || a1.c === a2.c) return null
  if (!fipsOf(a1.c).length || !fipsOf(a2.c).length) return null // both must be countries (not EUR, AFR, MEA… regions)
  if (!(STATE.has(a1.t) || GROUP.has(a1.t)) || !(STATE.has(a2.t) || GROUP.has(a2.t))) return null
  if (GROUP.has(a1.t) && GROUP.has(a2.t)) return null
  if (!fipsOf(a1.c).includes(e.fips) && !fipsOf(a2.c).includes(e.fips)) return null
  if (wars.some((w) => w.parties.includes(a1.c) && w.parties.includes(a2.c))) return null // already a named war
  return `d:${[a1.c, a2.c].sort().join('-')}`
}

/** Outlet = the link's host without www. */
export function outletOf(url: string | null): string | null {
  if (!url) return null
  try {
    return new URL(url).hostname.replace(/^www\./, '') || null
  } catch {
    return null
  }
}

/** Rolling 14-day counts per war in 6-hour buckets, kept in jarvis-data map/wars-state.json. */
export interface WarState {
  v: 1
  /** war key → bucket (YYYY-MM-DDTHH) → combat events and outlets */
  b: Record<string, Record<string, { n: number; o: string[] }>>
  /** war key → latest event time (ISO) */
  last: Record<string, string>
  /** war key → when it was first listed as current (ISO); removed when it drops off */
  first: Record<string, string>
  /** last GDELT file counted into this state (saved with it, so a crash later in the job can't count files twice) */
  cursor?: string | null
}
export const emptyWarState = (): WarState => ({ v: 1, b: {}, last: {}, first: {} })

export function addToWarState(state: WarState, events: (GdeltEvent & { war: string })[]): WarState {
  for (const e of events) {
    const k = bucketOf(e.added)
    const slot = ((state.b[e.war] ??= {})[k] ??= { n: 0, o: [] })
    slot.n++
    const o = outletOf(e.url)
    if (o && !slot.o.includes(o) && slot.o.length < WAR_RULE.outletsPerBucket) slot.o.push(o)
    if (!state.last[e.war] || e.added > state.last[e.war]) state.last[e.war] = e.added
  }
  return state
}

export function pruneWarState(state: WarState, now: Date): WarState {
  const keep = bucketOf(new Date(now.getTime() - WAR_RULE.windowDays * 86400_000).toISOString())
  const b: WarState['b'] = {}
  for (const [war, buckets] of Object.entries(state.b)) {
    const kept = Object.fromEntries(Object.entries(buckets).filter(([t]) => t >= keep))
    if (Object.keys(kept).length) b[war] = kept
  }
  const last = Object.fromEntries(Object.entries(state.last).filter(([war]) => b[war]))
  return { v: 1, b, last, first: { ...state.first } }
}

export interface WarSummary {
  key: string
  name: string
  /** CAMEO codes (auto) or the named war's parties */
  parties: string[]
  auto: boolean
  start: string | null
  deaths: string | null
  firstSeen: string
  lastEvent: string
  events24: number
  events14: number
  outlets14: number
  activeDays: number
}

/** Counts of one war over the window: events, distinct outlets, days with fighting, events in the last 24 h. */
export function warStats(buckets: Record<string, { n: number; o: string[] }>, now: Date) {
  const from = bucketOf(new Date(now.getTime() - WAR_RULE.windowDays * 86400_000).toISOString())
  const from24 = bucketOf(new Date(now.getTime() - 24 * 3600_000).toISOString())
  const perDay = new Map<string, number>()
  const outlets = new Set<string>()
  let events14 = 0
  let events24 = 0
  for (const [t, { n, o }] of Object.entries(buckets)) {
    if (t < from) continue
    events14 += n
    if (t >= from24) events24 += n
    perDay.set(t.slice(0, 10), (perDay.get(t.slice(0, 10)) ?? 0) + n)
    for (const x of o) outlets.add(x)
  }
  const activeDays = [...perDay.values()].filter((n) => n >= WAR_RULE.quietBelow).length
  return { events14, events24, outlets14: outlets.size, activeDays }
}

/**
 * Current wars, most reported first. Updates `state.first` (first listed / dropped).
 * Named: any non-quiet day in the window. Auto: once listed it stays while any day is non-quiet;
 * to be listed it needs autoDays, autoOutlets and autoEvents.
 */
export function currentWars(state: WarState, list: NamedWar[], now: Date, nameOf: (iso3: string) => string): WarSummary[] {
  const out: WarSummary[] = []
  for (const [key, buckets] of Object.entries(state.b)) {
    const s = warStats(buckets, now)
    const named = key.startsWith('w:') ? list.find((w) => `w:${w.id}` === key) : undefined
    if (key.startsWith('w:') && !named) continue // removed from the list
    const listed = Boolean(state.first[key])
    const current = s.activeDays >= 1 && (named || listed || (s.activeDays >= WAR_RULE.autoDays && s.outlets14 >= WAR_RULE.autoOutlets && s.events14 >= WAR_RULE.autoEvents))
    if (!current) continue
    state.first[key] ??= now.toISOString()
    const parties = named ? named.parties : key.slice(2).split('-')
    out.push({
      key, name: named ? named.name : parties.map(nameOf).join(' – '), parties, auto: !named,
      start: named?.start ?? null, deaths: named?.deaths ?? null,
      firstSeen: state.first[key], lastEvent: state.last[key] ?? '', ...s,
    })
  }
  for (const key of Object.keys(state.first)) if (!out.some((w) => w.key === key)) delete state.first[key]
  return out.sort((a, b) => b.events14 - a.events14)
}

/** Popup text for a war's dots (plain text). */
export function warDetail(w: WarSummary, list: Pick<WarList, 'revised'>): string {
  const day = (iso: string) => iso.slice(0, 10)
  const why = w.auto
    ? 'Auto-detected: two countries fighting, not on Wikipedia\'s major-wars list.'
    : `Wikipedia major war (10,000+ combat deaths a year; ${w.deaths}; list of ${day(list.revised)}), since ${w.start}.`
  return `${why} Last 14 days: ${w.events14} media-reported combat events in ${w.outlets14} outlets, ${w.activeDays} days with fighting; ${w.events24} in the last 24 h; last ${w.lastEvent.slice(0, 16).replace('T', ' ')} UTC. Listed since ${day(w.firstSeen)}.`
}
