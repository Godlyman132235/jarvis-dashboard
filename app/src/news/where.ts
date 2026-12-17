// Where did a story happen? (Sahaj, 17 Dec 2026: "Sydney Sweeney's $13.5M house" stood in Sydney; the house is in
// Florida, and the article's own address said so.) One place or none; a wrong dot is worse than no dot.
//
// 1. Claude's read of the articles decides when there is one (news/scores, "where"): it understands the story.
// 2. Until then the words decide, from every clue the feed gives: headline, description, web address and the paper's
//    own place tags. Each clue is weighed, each place counts for its state and country too, and a place wins only
//    when it is clearly ahead.
// Coordinates always come from jobs/where-places.json (Natural Earth), never from a model.
import { maskNames } from '../map/placeNames'
import type { Article, Geo, Read } from './core'

export interface WherePlace {
  t: 'country' | 'state' | 'city' | 'chokepoint'
  n: string
  /** ISO2 country; null for a chokepoint */
  c: string | null
  /** city: its state or province */
  s?: string
  lat: number
  lon: number
  pop?: number
  a: string[]
  /** words for its people and things ("Belgian") */
  d?: string[]
  /** also an everyday word or a person's name */
  u?: 1
  /** only its longer names count ("Washington state") */
  only?: 1
}

type Clue = 'headline' | 'description' | 'web address' | 'tags'
interface Hit {
  p: WherePlace
  pts: number
  clue: Clue
}

interface Index {
  byName: Map<string, { p: WherePlace; people: boolean }[]>
  bySlug: Map<string, WherePlace[]>
  country: Map<string, WherePlace>
  state: Map<string, WherePlace>
  cities: Set<string>
}
const cache = new WeakMap<WherePlace[], Index>()
const slugify = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const key = (s: string) => s.replace(/[’]/g, "'").replace(/\.$/, '')

function index(places: WherePlace[]): Index {
  const had = cache.get(places)
  if (had) return had
  const ix: Index = { byName: new Map(), bySlug: new Map(), country: new Map(), state: new Map(), cities: new Set() }
  const add = (name: string, p: WherePlace, people: boolean) => {
    const k = key(name)
    ix.byName.set(k, [...(ix.byName.get(k) ?? []), { p, people }])
    // in an address everything is lower case: short names ("us") and everyday words say nothing there
    const s = slugify(name)
    if (s.length > 3 && !p.u) ix.bySlug.set(s, [...(ix.bySlug.get(s) ?? []), p])
  }
  for (const p of places) {
    if (p.t === 'country') ix.country.set(p.c!, p)
    if (p.t === 'state') ix.state.set(`${p.c}|${p.n}`, p)
    if (p.t === 'city') for (const n of [p.n, ...p.a]) ix.cities.add(n)
    for (const n of p.only ? p.a : [p.n, ...p.a]) add(n, p, false)
    for (const n of p.d ?? []) add(n, p, true)
  }
  cache.set(places, ix)
  return ix
}

/** Right before a place: the thing happened there. ("from" and "to" are not here: a team from Australia is elsewhere.) */
const THERE = /(?:^|[\s(“"'‘])(?:in|near|across|outside|off|at|inside|around|throughout|within)\s+(?:the\s+)?(?:(?:north|south|east|west|central|northern|southern|eastern|western|downtown|rural|upstate|regional|inner|outer|greater|suburban|north-east|south-east|north-west|south-west)(?:ern)?\s+)?$/i
const ELSEWHERE = /(?:^|\s)(?:from|to|with|against|via)\s+(?:the\s+)?$/i

/** Places named in normal text. `full` = points for a plain mention; "in X" earns one more, "from X" and "Belgian" less. */
function inText(raw: string, ix: Index, full: number, clue: Clue): Hit[] {
  const shout = raw.length > 12 && raw === raw.toUpperCase() // ALL CAPS: "US" may be the word "us"
  const text = maskNames(raw, ix.cities)
  const words = [...text.matchAll(/(?:[A-Z]\.){2,}[A-Z]?|\p{L}[\p{L}\p{M}'’]*(?:-\p{Lu}\p{L}+)*/gu)].map((m) => ({ w: m[0], at: m.index!, end: m.index! + m[0].length }))
  const hits: Hit[] = []
  for (let i = 0; i < words.length; i++) {
    if (!/^\p{Lu}/u.test(words[i].w)) continue
    for (let size = Math.min(5, words.length - i); size >= 1; size--) {
      const end = words[i + size - 1].end
      const span = text.slice(words[i].at, end)
      if (/[:;!?§\n]|\.\s/.test(span) && !/^(?:[A-Z]\.)+$/.test(span)) continue
      const found = ix.byName.get(key(span)) ?? ix.byName.get(key(span.replace(/['’]s?$/, '')))
      if (!found) continue
      const before = text.slice(Math.max(0, words[i].at - 40), words[i].at)
      const there = THERE.test(before)
      // "Houston, Texas": the state right after settles which one, and that it is a place
      const next = /^,\s+((?:\p{Lu}[\p{L}.]*\s?){1,3})/u.exec(text.slice(end))?.[1]?.trim()
      const sure = there || (!!next && (ix.byName.get(key(next)) ?? []).some((x) => found.some((f) => x.p.c === f.p.c)))
      for (const f of found) {
        if (shout && f.p.n === 'United States' && size === 1) continue
        if (f.p.u && !sure) continue
        hits.push({ p: f.p, clue, pts: f.people ? full / 2 : there ? full + 1 : ELSEWHERE.test(before) ? full / 2 : full })
      }
      i += size - 1
      break
    }
  }
  return hits
}

/** Places in the article's address: "…/sydney-sweeneys-13-5-million-florida-mansion-gets-…" → Florida. */
function inAddress(url: string, headline: string, ix: Index): Hit[] {
  let path: string
  try {
    const u = new URL(url)
    if (u.hostname === 'news.google.com') return []
    path = decodeURIComponent(u.pathname).toLowerCase()
  } catch {
    return []
  }
  const hits: Hit[] = []
  const parts = path.split('/').filter(Boolean)
  // the headline without its people: a name blanked there ("Sydney Sweeney") is blanked here too
  const people = new Set<string>()
  const open = slugify(maskNames(headline, ix.cities))
  for (const n of ix.byName.keys()) if (headline.includes(n) && !open.includes(slugify(n))) people.add(slugify(n))
  parts.forEach((part, i) => {
    const w = slugify(part.replace(/\.\w+$/, '')).split('-')
    for (let j = 0; j < w.length; j++) {
      for (let size = Math.min(4, w.length - j); size >= 1; size--) {
        const s = w.slice(j, j + size).join('-')
        const found = ix.bySlug.get(s)
        if (!found) continue
        if (!people.has(s) && !(w[j - 1] === 'of' && w[j - 2] === 'bank')) {
          // a short section name is where the paper files it ("/national/nsw/"): India's papers file world news under /india/ too, so weak
          const section = i < parts.length - 1 && w.length <= 3
          const there = ['in', 'near', 'across', 'outside', 'off'].includes(w[j - 1])
          // a bare country name in an address is often the paper's own label ("…-times-of-india"): not enough alone
          for (const p of found) hits.push({ p, clue: 'web address', pts: section ? 0.75 : there ? 2.5 : p.t === 'country' ? 1 : 1.5 })
        }
        j += size - 1
        break
      }
    }
  })
  return hits
}

function hitsOf(a: Article, ix: Index): Hit[] {
  const tag = (a.tags ?? []).flatMap((t) => {
    const name = t.replace(/\s*\(.*\)$/, '').trim() // NYT: "Jerusalem (Israel)"
    return (ix.byName.get(name) ?? []).filter((x) => !x.people && (!x.p.u || t !== name)).map((x): Hit => ({ p: x.p, clue: 'tags', pts: 2 }))
  })
  return [...inText(a.headline, ix, 2, 'headline'), ...(a.description ? inText(a.description, ix, 1, 'description') : []), ...inAddress(a.url, a.headline, ix), ...tag]
}

/** Enough for one dot: about one clear mention an article, and most of everything that was mentioned. */
const ENOUGH = 1.5
const CLEAR = 0.6

const geoOf = (p: WherePlace, by: Geo['by'], why: string): Geo => ({ lat: p.lat, lon: p.lon, name: p.n, precision: p.t, iso2: p.c, by, why })
const list = (x: string[]) => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} and ${x.at(-1)}`)

function byWords(articles: Article[], ix: Index): Geo | null {
  const all = articles.map((a) => hitsOf(a, ix)).filter((h) => h.length)
  if (!all.length) return null
  // a name shared by several places ("Birmingham", "Georgia"): the one whose state or country is also named, else the far bigger city, else none
  const named = new Set(all.flat().map((h) => h.p))
  const keep = (h: Hit, twins: Hit[]): boolean => {
    if (twins.length < 2) return true
    const backed = (x: Hit) => [...named].some((p) => !twins.some((t) => t.p === p) && ((p.c === x.p.c && p.t !== 'chokepoint') || (x.p.s && p.n === x.p.s)))
    const b = twins.filter(backed)
    if (b.length) return b.length === 1 && b[0].p === h.p
    if (twins.some((t) => t.p.t === 'country' || t.p.t === 'state')) return twins.filter((t) => t.p.c === twins[0].p.c).length === twins.length // Singapore the city and the country: both
    const size = [...twins].sort((x, y) => (y.p.pop ?? 0) - (x.p.pop ?? 0))
    return size[0].p === h.p && (size[0].p.pop ?? 0) >= 4 * (size[1].p.pop ?? 1)
  }
  const country = new Map<string, number>()
  const local = new Map<WherePlace, number>()
  const clues = new Map<WherePlace, Set<Clue>>()
  const naming = new Map<WherePlace, number>() // how many articles point at it
  for (const hits of all) {
    const c1 = new Map<string, number>() // per clue and country: the best mention counts once
    const l1 = new Map<WherePlace, Map<Clue, number>>()
    for (const h of hits) {
      const twins = [...new Map(hits.filter((x) => x.clue === h.clue && x.pts === h.pts && x.p !== h.p && [x.p.n, ...x.p.a].some((n) => [h.p.n, ...h.p.a].includes(n))).map((x) => [x.p, x])).values(), h]
      if (!keep(h, twins)) continue
      const id = h.p.c ?? `~${h.p.n}`
      c1.set(`${h.clue}|${id}`, Math.max(c1.get(`${h.clue}|${id}`) ?? 0, h.pts))
      clues.set(h.p, (clues.get(h.p) ?? new Set()).add(h.clue))
      const up = h.p.t === 'city' && h.p.s ? ix.state.get(`${h.p.c}|${h.p.s}`) : undefined
      for (const p of up ? [h.p, up] : [h.p]) {
        const m = l1.get(p) ?? new Map<Clue, number>()
        m.set(h.clue, Math.max(m.get(h.clue) ?? 0, h.pts))
        l1.set(p, m)
      }
    }
    for (const [k, v] of c1) {
      const id = k.slice(k.indexOf('|') + 1)
      country.set(id, (country.get(id) ?? 0) + v)
    }
    for (const [p, m] of l1) {
      local.set(p, (local.get(p) ?? 0) + [...m.values()].reduce((x, y) => x + y, 0))
      naming.set(p, (naming.get(p) ?? 0) + 1)
    }
  }
  const ranked = [...country].sort((x, y) => y[1] - x[1])
  const total = ranked.reduce((n, [, v]) => n + v, 0)
  if (!ranked.length || ranked[0][1] / all.length < ENOUGH || ranked[0][1] / total < CLEAR) return null
  const [id, pts] = ranked[0]
  const why = (p: WherePlace) => `named in the ${list([...(clues.get(p) ?? new Set<Clue>(['headline']))])}`
  // the most exact place inside that country that most of the evidence agrees on: the state first, then a city in it
  const here = [...local].filter(([p]) => (p.c ?? `~${p.n}`) === id)
  const pick = (from: [WherePlace, number][], floor: number): [WherePlace, number] | null => {
    const top = [...from].sort((x, y) => y[1] - x[1])[0]
    const sum = from.reduce((n, [, v]) => n + v, 0)
    return top && top[1] / sum >= CLEAR && top[1] >= floor && naming.get(top[0])! * 2 > all.length ? top : null
  }
  const of = (t: WherePlace['t']) => here.filter(([p]) => p.t === t)
  const state = pick(of('state'), pts * 0.5)
  const towns = of('state').length ? (state ? of('city').filter(([p]) => p.s === state[0].n) : []) : of('city')
  const exact = pick(of('chokepoint'), pts * 0.5) ?? pick(towns, pts * 0.5) ?? state
  if (exact) return geoOf(exact[0], 'words', why(exact[0]))
  const c = ix.country.get(id)
  const words = [...clues].filter(([p]) => p.c === id).flatMap(([, s]) => [...s])
  return c ? geoOf(c, 'words', `named in the ${list([...new Set(words)])}`) : null
}

/** "Miami, Florida, US", "Florida, US" or "US" → the place on our list; a town we do not have → its state, else its country. */
export function findPlace(where: string, places: WherePlace[]): WherePlace | null {
  const ix = index(places)
  const bits = where.split(',').map((x) => x.trim()).filter(Boolean)
  const c = bits.pop()
  if (!c || !ix.country.has(c)) return null
  const names = (p: WherePlace) => [p.n, ...p.a].map(slugify)
  const state = bits.length ? places.find((p) => p.t === 'state' && p.c === c && names(p).includes(slugify(bits.at(-1)!))) : undefined
  if (bits.length) {
    const cities = places.filter((p) => p.t === 'city' && p.c === c && names(p).includes(slugify(bits[0])) && (bits.length < 2 || !state || slugify(p.s ?? '') === slugify(state.n)))
    if (cities.length && !(state && bits.length === 1)) return cities.sort((x, y) => (y.pop ?? 0) - (x.pop ?? 0))[0]
  }
  return state ?? ix.country.get(c)!
}

/** Claude's answer for the story: the place most of the articles it read agree on. undefined = it has not been asked yet. */
function byClaude(articles: Article[], reads: ReadonlyMap<string, Pick<Read, 'where'>>, places: WherePlace[]): Geo | null | undefined {
  const said = articles.map((a) => reads.get(a.url)?.where).filter((w): w is string | null => w !== undefined)
  if (!said.length) return undefined
  const found = said.map((w) => (w ? findPlace(w, places) : null))
  const n = new Map<string, number>()
  for (const p of found) if (p) n.set(p.c!, (n.get(p.c!) ?? 0) + 1)
  const top = [...n].sort((x, y) => y[1] - x[1])[0]
  if (!top || top[1] * 2 <= said.length) return null
  const inside = new Map<WherePlace, number>()
  for (const p of found) if (p?.c === top[0]) inside.set(p, (inside.get(p) ?? 0) + 1)
  const [p, votes] = [...inside].sort((x, y) => y[1] - x[1] || (y[0].t === 'city' ? 1 : 0) - (x[0].t === 'city' ? 1 : 0))[0]
  const best = votes * 2 >= top[1] ? p : places.find((x) => x.t === 'country' && x.c === top[0])!
  return geoOf(best, 'claude', `Claude’s read of ${said.length === 1 ? 'the article' : `${said.length} articles`}`)
}

export function placeStory(articles: Article[], places: WherePlace[], reads: ReadonlyMap<string, Pick<Read, 'where'>> = new Map()): Geo | null {
  const c = byClaude(articles, reads, places)
  return c !== undefined ? c : byWords(articles, index(places))
}

const country = new Intl.DisplayNames(['en'], { type: 'region' })
/** "Florida, United States": a state or city with its country, so nobody has to guess which one. */
export function placeLabel(g: Pick<Geo, 'name' | 'precision' | 'iso2'>): string {
  if (g.precision === 'country' || !g.iso2) return g.name
  const c = country.of(g.iso2)
  return c && c !== g.name ? `${g.name}, ${c}` : g.name
}
