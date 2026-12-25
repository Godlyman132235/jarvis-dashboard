// News pipeline, plain code (skill unbiased-news): read feeds, group articles about the same
// event, tag region/topic/tickers, add badges, rank. Shared by the hourly job and the app.
// Headlines, outlet, time and link only: no full-text copying.

export interface Outlet {
  id: string
  name: string
  url: string
  feed: string
  /** more feeds from the same outlet, e.g. its China page (each article still counts as this one outlet) */
  extraFeeds?: string[]
  via: 'rss' | 'google-news'
  country: string
  region: 'AU' | 'US' | 'IN' | 'CN' | 'INTL'
  desk: 'general' | 'finance'
  /** −1 far left … +1 far right; null = not rated (never on the bar) */
  lean: number | null
  rater: string
  raterLabel: string
  raterUrl: string | null
  raterUpdated: string | null
  factual: string | null
  /** the rater lists it as a questionable source: shown, never counted toward Confirmed */
  questionable: boolean
  /** run by a government (Global Times, Xinhua…): shown with that label, never counted toward Confirmed, never the headline */
  stateMedia?: string
  checked: string
}

export interface Article {
  outlet: string // outlet id
  url: string
  time: string // ISO
  headline: string
  description?: string | null
  opinion?: boolean
  sentiment?: number | null
  sentimentLabel?: string | null
  sentimentBy?: 'alphavantage' | 'claude' | null
  /** the feed's own labels, used to put the story on the map and dropped before saving (where.ts) */
  tags?: string[]
}

/** Where a story happened. `by`: Claude's read of it, or the words in it; `why` says which clues. */
export interface Geo {
  lat: number
  lon: number
  name: string
  precision: 'city' | 'state' | 'country' | 'chokepoint'
  iso2?: string | null
  by?: 'claude' | 'words'
  why?: string
}

export type Region = 'IN' | 'AU' | 'US' | 'CN' | 'WORLD'
export type Topic = 'politics' | 'elections' | 'conflict' | 'disaster' | 'economy' | 'health' | 'courts' | 'other'
export type Badge = 'Confirmed' | 'Single-source' | 'Blind-spot' | 'Opinion'

export interface Story {
  id: string
  title: string
  section: 'world' | 'finance'
  regions: Region[]
  topic: Topic
  articles: Article[]
  badges: Badge[]
  blindSide?: 'left' | 'right' | null
  tickers: string[]
  first: string
  last: string
  score: number
  /** where it happened, or null when that is not clear (where.ts, set by the news job) */
  geo?: Geo | null
}

// ---------- feeds ----------
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' }
export function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        return Number.isFinite(n) ? String.fromCodePoint(n) : m
      }
      return ENT[e.toLowerCase()] ?? m
    })
}
const strip = (s: string) => decode(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()

function field(block: string, names: string[]): string | null {
  for (const n of names) {
    const m = new RegExp(`<${n}(?:\\s[^>]*)?>([\\s\\S]*?)</${n}>`, 'i').exec(block)
    if (m) return m[1]
  }
  return null
}

/** Cut at a word boundary with an ellipsis. */
export function clip(s: string, n: number): string {
  if (s.length <= n) return s
  const cut = s.slice(0, n - 1)
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), n * 0.6)).replace(/[\s,;:.–—-]+$/, '')}…`
}

const OPINION_URL = /\/(opinion|opinions|comment|commentisfree|editorial|editorials|op-ed|oped|columnists?|blogs?\/opinion)\//i
const OPINION_HEAD = /^(opinion|comment|editorial|op-ed|column)\s*[:|—-]|\|\s*opinion\b|\bopinion\s*\|/i

/** RSS 2.0 or Atom → articles (headline, link, time, short description). Google News titles end in " - Outlet". */
export function parseFeed(xml: string, outlet: Outlet): Article[] {
  const out: Article[] = []
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? []
  for (const b of blocks) {
    let headline = strip(field(b, ['title']) ?? '')
    let url = strip(field(b, ['link']) ?? '')
    if (!url) url = /<link[^>]*href="([^"]+)"/i.exec(b)?.[1] ?? ''
    if (!url) url = strip(field(b, ['guid']) ?? '')
    const when = strip(field(b, ['pubDate', 'published', 'updated', 'dc:date']) ?? '')
    const t = Date.parse(when)
    if (!headline || !/^https?:\/\//.test(url) || !Number.isFinite(t)) continue
    if (outlet.via === 'google-news') headline = headline.replace(/\s+[-–—]\s+[^-–—]{2,60}$/, '')
    const desc = outlet.via === 'google-news' ? null : clip(strip(field(b, ['description', 'summary', 'content']) ?? ''), 280) || null
    const category = strip(field(b, ['category']) ?? '')
    const tags = [...b.matchAll(/<category(?:\s[^>]*)?>([\s\S]*?)<\/category>/gi)].flatMap((m) => strip(m[1]).split(/\s*\/\s*/)).filter((t) => t && t.length < 60).slice(0, 25)
    out.push({
      outlet: outlet.id,
      url,
      time: new Date(t).toISOString(),
      headline,
      description: desc,
      opinion: OPINION_URL.test(url) || OPINION_HEAD.test(headline) || /^(opinion|comment|editorial)$/i.test(category),
      ...(tags.length ? { tags } : {}),
    })
  }
  return out
}

// ---------- grouping ----------
const STOP = new Set(
  ('a an the and or but of to in on at for from by with as is are was were be been has have had it its this that these those after before over under into about ' +
    'says say said will would could can may new news live update updates latest more than up down out off his her their they he she we you i not no what why how who when where ' +
    'amid against after year years day days week first two three one also just via report reports watch video photos').split(' '),
)

/** Significant words of a headline (lowercase, no punctuation, no filler, simple plural folding). */
export function tokens(headline: string): string[] {
  return [
    ...new Set(
      headline
        .toLowerCase()
        .replace(/['’]s\b/g, '')
        .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
        .split(/[\s-]+/)
        .filter((w) => w.length > 2 && !STOP.has(w))
        .map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w)),
    ),
  ]
}

/** Capitalised words: names, places, organisations (the first word counts too: "Fed", "RBA"). */
function names(headline: string): Set<string> {
  const words = headline.replace(/[^\p{L}\p{N}\s'’-]/gu, ' ').split(/\s+/).filter(Boolean)
  const out = new Set<string>()
  for (const w of words) {
    const k = w.toLowerCase().replace(/['’]s$/, '')
    if (/^\p{Lu}/u.test(w) && (w.length > 2 || /^\p{Lu}{2}$/u.test(w)) && !STOP.has(k)) out.add(k.length > 4 && k.endsWith('s') && !k.endsWith('ss') ? k.slice(0, -1) : k)
  }
  return out
}

/** Same event? Prefer under-grouping: needs real word overlap, helped by shared names. */
export function sameStory(a: string, b: string): boolean {
  const ta = tokens(a)
  const tb = new Set(tokens(b))
  const shared = ta.filter((w) => tb.has(w)).length
  const overlap = shared / Math.max(1, Math.min(ta.length, tb.size))
  const na = names(a)
  const nb = names(b)
  const sharedNames = [...nb].filter((n) => na.has(n)).length
  // both name someone or somewhere, and not the same one: different events ("Fed" vs "RBA")
  if (na.size && nb.size && !sharedNames && shared < 5) return false
  return (shared >= 3 && overlap >= 0.5) || (shared >= 2 && sharedNames >= 2 && overlap >= 0.4)
}

const WINDOW_MS = 36 * 3600_000

/** Sport and celebrity (skipped unless they turn into a markets or policy story). */
export const SPORT_CELEB = /\b(nfl|nba|mlb|nhl|afl|nrl|ipl|bbl|epl|premier league|champions league|cricket|test match|odi|t20|wickets?|innings|football|soccer|rugby|tennis|golf|f1|formula 1|grand prix|olympics?|world cup|quarterback|qb|cfp|ncaa|college football|coach|steelers|playoffs?|touchdown|super bowl|grammys?|oscars?|emmys?|celebrity|actor|actress|singer|rapper|guitarist|album|box office|red carpet|reality tv|royal baby|kardashian|taylor swift)\b/i

const ROUNDUP = /^(live( updates)?|live blog|as it happened|morning (briefing|report)|evening (briefing|report)|news (wrap|roundup)|the latest)\b/i

/**
 * Group articles into stories within 36 hours. An article joins a story only if it matches the
 * story's first headline or two of its headlines (stops one story drifting into the next).
 * Live blogs and roundups cover many events, so they stay on their own.
 */
export function group(articles: Article[]): Article[][] {
  const sorted = [...articles].sort((a, b) => (a.time < b.time ? -1 : 1))
  const groups: { arts: Article[]; heads: string[]; solo: boolean }[] = []
  for (const a of sorted) {
    const t = Date.parse(a.time)
    const solo = ROUNDUP.test(a.headline)
    const g = solo
      ? undefined
      : groups.find((x) => {
          if (x.solo || t - Date.parse(x.arts[0].time) > WINDOW_MS) return false
          if (sameStory(x.heads[0], a.headline)) return true
          let hits = 0
          for (const h of x.heads) if (sameStory(h, a.headline) && ++hits >= 2) return true
          return false
        })
    if (g) {
      if (!g.arts.some((x) => x.outlet === a.outlet && x.headline === a.headline)) g.arts.push(a)
      if (g.heads.length < 8) g.heads.push(a.headline)
    } else groups.push({ arts: [a], heads: [a.headline], solo })
  }
  return groups.map((g) => g.arts)
}

// ---------- tags ----------
const has = (text: string, re: RegExp) => re.test(text)

const R_IN = /\b(india|indian|indians|modi|delhi|mumbai|bengaluru|bangalore|kolkata|chennai|hyderabad|bjp|lok sabha|rajya sabha|rbi|rupee|kashmir|punjab|kerala|bihar|maharashtra|gujarat|tamil nadu|uttar pradesh|karnataka|sensex|nifty|adani|ambani|isro)\b/i
const R_AU = /\b(australia|australian|australians|albanese|canberra|sydney|melbourne|brisbane|perth|adelaide|hobart|darwin|queensland|nsw|new south wales|victoria'?s? (?:government|premier|police)|tasmania|wa government|rba|asx|aussie|dutton|ley|coalition government|anzac)\b/i
/** China, Hong Kong and Taiwan: one section, with Taiwan one topic among many (china.ts mixes them). */
const R_CN = /\b(china|chinese|beijing|shanghai|shenzhen|guangzhou|wuhan|chongqing|hong kong|macau|xi jinping|president xi|xi's|li qiang|wang yi|ccp|communist party of china|politburo|pla|people'?s liberation army|taiwan|taiwanese|taipei|lai ching-te|cross-strait|taiwan strait|south china sea|tibet|tibetan|xinjiang|uyghur|uyghurs|yuan|renminbi|pboc|huawei|alibaba|tencent|byd|baidu|xiaomi|deepseek|tiktok's chinese|jimmy lai)\b/i
const R_US = /\b(trump|biden|vance|white house|congress|senate|house republicans|house democrats|pentagon|u\.s\.|us president|united states|america|american|americans|washington dc|federal reserve|the fed|fed chair|wall street|supreme court justice|gop|democrats|republicans|california|texas|florida|new york|chicago)\b/i

const T: [Topic, RegExp][] = [
  ['elections', /\b(election|elections|poll|polls|vote|votes|voting|voter|voters|ballot|candidate|campaign|by-election|referendum|primary|primaries)\b/i],
  ['disaster', /\b(earthquake|quake|flood|floods|flooding|cyclone|bushfire|bushfires|wildfire|wildfires|hurricane|typhoon|storm|storms|tsunami|heatwave|landslide|drought|eruption|volcano|evacuat\w*|emergency warning)\b/i],
  ['conflict', /\b(war|wars|strike|strikes|missile|missiles|drone|drones|troops|ceasefire|attack|attacks|military|army|navy|airstrike|invasion|hostage|hostages|gaza|ukraine|russia|israel|hamas|hezbollah|iran|taiwan|nato|terror|terrorist|bomb|shelling|sanctions|border clash|insurgents)\b/i],
  ['economy', /\b(inflation|cpi|interest rate|interest rates|rate cut|rate hike|cash rate|rba|federal reserve|fed|rbi|jobs report|unemployment|jobless|gdp|recession|tariff|tariffs|stocks|shares|asx|s&p|nasdaq|dow|sensex|nifty|market|markets|rupee|dollar|currency|oil price|oil prices|gold|iron ore|bond|bonds|yield|yields|budget deficit|economy|economic|earnings|profit|revenue|ipo|bank|banks)\b/i],
  ['health', /\b(outbreak|virus|vaccine|vaccines|pandemic|epidemic|measles|covid|bird flu|h5n1|public health|hospital|hospitals|disease|who warns|health system)\b/i],
  ['courts', /\b(court|courts|judge|judges|ruling|rules|verdict|lawsuit|sued|sues|high court|supreme court|tribunal|indictment|indicted|charged|trial|appeal)\b/i],
  ['politics', /\b(government|minister|ministers|parliament|bill|law|laws|policy|policies|budget|prime minister|president|premier|senator|cabinet|legislation|opposition|mp|mps|party|white house|congress|lok sabha|reform|immigration|visa|visas)\b/i],
]

export function topicOf(text: string): Topic {
  for (const [t, re] of T) if (has(text, re)) return t
  return 'other'
}

/** The story's topic: the most common one across its headlines (needs a quarter of them). */
export function storyTopic(headlines: string[]): Topic {
  const n = new Map<Topic, number>()
  for (const h of headlines) {
    const t = topicOf(h)
    if (t !== 'other') n.set(t, (n.get(t) ?? 0) + 1)
  }
  const best = [...n.entries()].sort((a, b) => b[1] - a[1] || T.findIndex((x) => x[0] === a[0]) - T.findIndex((x) => x[0] === b[0]))[0]
  return best && best[1] >= Math.max(1, headlines.length / 4) ? best[0] : 'other'
}

/** Regions named in at least a quarter of the headlines (or the outlets' own country). */
export function storyRegions(headlines: string[], outletRegions: string[]): Region[] {
  const n = new Map<Region, number>()
  for (const h of headlines) for (const r of regionsOf(h, [])) if (r !== 'WORLD') n.set(r, (n.get(r) ?? 0) + 1)
  const out = [...n.entries()].filter(([, c]) => c >= Math.max(1, headlines.length / 4)).map(([r]) => r)
  return out.length ? out : regionsOf('', outletRegions)
}

export function regionsOf(text: string, outletRegions: string[]): Region[] {
  const r = new Set<Region>()
  if (has(text, R_IN)) r.add('IN')
  if (has(text, R_AU)) r.add('AU')
  if (has(text, R_US)) r.add('US')
  if (has(text, R_CN)) r.add('CN')
  // a domestic outlet's story with no other place named is about its own country
  if (!r.size) {
    // (not China: Chinese and Hong Kong outlets report the whole world, so a China story must name China)
    const local = outletRegions.filter((x) => x === 'IN' || x === 'AU' || x === 'US')
    if (local.length && local.length === outletRegions.length && new Set(local).size === 1) r.add(local[0] as Region)
  }
  if (!r.size) r.add('WORLD')
  return [...r]
}

export interface WatchName {
  ticker: string
  name: string
}

/** Tickers named in a headline: "Apple", "Nvidia", "(NVDA)", "$TSLA", "BHP". Word-boundary matches only. */
export function tickersIn(text: string, watch: WatchName[]): string[] {
  const out = new Set<string>()
  for (const w of watch) {
    const t = w.ticker.replace(/\.AX$/i, '').replace(/^\^/, '')
    const short = w.name.replace(/,?\s+(inc|corp|corporation|ltd|limited|group|holdings|plc|co|company|technologies|platforms|pbc)\.?$/i, '').trim()
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // company names match whatever their case ("NVIDIA" ~ "Nvidia") but only when capitalised in the
    // headline, so everyday words ("visa rules", "block", "target") don't
    if (short.length >= 3 && [...text.matchAll(new RegExp(`\\b${esc(short)}\\b`, 'gi'))].some((m) => /^\p{Lu}/u.test(m[0]))) out.add(w.ticker)
    // a bare symbol in capitals is too loose ("COP" the climate summit, "AI"): only $COP, (COP), NYSE: COP
    else if (t.length >= 1 && new RegExp(`(\\$${esc(t)}\\b|\\(${esc(t)}\\)|\\b(NYSE|NASDAQ|Nasdaq|ASX):\\s?${esc(t)}\\b)`).test(text)) out.add(w.ticker)
  }
  return [...out]
}

// ---------- badges ----------
/**
 * The centre is a zone, not a single point: within 0.15 of the middle is neither left nor right (leanLabel says "Centre").
 * Until 25 Dec 2026 anything over 0 counted as "the right", so BBC or The Hill alone could make a story "Confirmed by both sides".
 */
export const CENTRE = 0.15
export const isLeft = (l: number): boolean => l <= -CENTRE
export const isRight = (l: number): boolean => l >= CENTRE

/** Badges exactly as defined in skill unbiased-news. Questionable and opinion pieces never count toward Confirmed. */
export function badgesFor(articles: Article[], outlets: Map<string, Outlet>): { badges: Badge[]; blindSide: 'left' | 'right' | null } {
  const badges: Badge[] = []
  const ids = [...new Set(articles.map((a) => a.outlet))]
  const counted = ids.filter((id) => {
    const o = outlets.get(id)
    return o && !o.questionable && !o.stateMedia && articles.some((a) => a.outlet === id && !a.opinion)
  })
  const leans = counted.map((id) => outlets.get(id)!.lean).filter((l): l is number => l !== null)
  if (counted.length >= 3 && leans.some(isLeft) && leans.some(isRight)) badges.push('Confirmed')
  if (ids.length === 1) badges.push('Single-source')
  let blindSide: 'left' | 'right' | null = null
  const rated = ids.map((id) => outlets.get(id)?.lean).filter((l): l is number => l !== null && l !== undefined)
  if (rated.length >= 4) {
    const left = rated.filter(isLeft).length / rated.length
    const right = rated.filter(isRight).length / rated.length
    if (left >= 0.8) blindSide = 'left'
    else if (right >= 0.8) blindSide = 'right'
    if (blindSide) badges.push('Blind-spot')
  }
  if (articles.every((a) => a.opinion)) badges.push('Opinion')
  return { badges, blindSide }
}

// ---------- neutral pick ----------
/**
 * The article to show a story by (headline, description): from the most central rated outlet,
 * avoiding opinion pieces and questionable sources. Unrated outlets come after rated ones.
 */
export function neutralPick(arts: Article[], outlets: Map<string, Outlet>, need: (a: Article) => boolean = () => true): Article | null {
  let best: Article | null = null
  let bestScore = Infinity
  for (const a of arts) {
    if (!need(a)) continue
    const o = outlets.get(a.outlet)
    const score = (a.opinion ? 10 : 0) + (o?.stateMedia ? 20 : 0) + (o?.questionable ? 5 : 0) + (o?.lean === null || o?.lean === undefined ? 1.5 : Math.abs(o.lean))
    if (score < bestScore) {
      best = a
      bestScore = score
    }
  }
  return best
}

// ---------- building stories ----------
export function hashId(s: string): string {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return `s${(h >>> 0).toString(36)}`
}

const REGION_WEIGHT: Record<Region, number> = { IN: 3, AU: 3, US: 3, CN: 2, WORLD: 1 }

export interface BuildInput {
  articles: Article[]
  outlets: Outlet[]
  watch: WatchName[]
  /** holdings tickers rank above watchlist */
  held: string[]
  previous?: Story[]
  now: Date
}

/** Articles → ranked stories. Keeps an earlier story's id when most of its articles carry over. */
export function buildStories(i: BuildInput): Story[] {
  const outlets = new Map(i.outlets.map((o) => [o.id, o]))
  const cutoff = i.now.getTime() - 48 * 3600_000
  // newest copy of each URL; drop anything older than 48 h
  const byUrl = new Map<string, Article>()
  for (const a of i.articles) if (Date.parse(a.time) >= cutoff && Date.parse(a.time) <= i.now.getTime() + 3600_000) byUrl.set(a.url, a)
  const prevByUrl = new Map<string, string>()
  for (const s of i.previous ?? []) for (const a of s.articles) prevByUrl.set(a.url, s.id)
  const stories: Story[] = []
  const used = new Set<string>()
  for (const arts of group([...byUrl.values()])) {
    arts.sort((a, b) => (a.time < b.time ? -1 : 1))
    const heads = arts.map((a) => a.headline)
    const text = heads.join(' · ')
    const outletRegions = arts.map((a) => outlets.get(a.outlet)?.region ?? 'INTL')
    const topic = storyTopic(heads)
    const tickers = tickersIn(text, i.watch)
    const financeDesk = arts.filter((a) => outlets.get(a.outlet)?.desk === 'finance').length >= arts.length / 2
    const section: Story['section'] = tickers.length || topic === 'economy' || (financeDesk && topic === 'other') ? 'finance' : 'world'
    const nOutlets = new Set(arts.map((a) => a.outlet)).size
    const regions = storyRegions(heads, outletRegions)
    // skip celebrity and sport (unless it is a markets or policy story), and small unclassified items,
    // except small China stories: the China tab is built from them (one outlet's China page often has it alone)
    if (topic === 'other' && section === 'world' && ((nOutlets < 3 && !regions.includes('CN')) || heads.filter((h) => SPORT_CELEB.test(h)).length * 2 >= heads.length)) continue
    const { badges, blindSide } = badgesFor(arts, outlets)
    // keep an id: the earlier story most of these articles belonged to
    const votes = new Map<string, number>()
    for (const a of arts) {
      const p = prevByUrl.get(a.url)
      if (p) votes.set(p, (votes.get(p) ?? 0) + 1)
    }
    const best = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]
    let id = best && best[1] * 2 >= arts.length && !used.has(best[0]) ? best[0] : hashId(arts[0].url)
    if (used.has(id)) id = hashId(arts[0].url + arts.length)
    used.add(id)
    const last = arts[arts.length - 1].time
    const ageH = (i.now.getTime() - Date.parse(last)) / 3600_000
    const tickerBoost = tickers.some((t) => i.held.includes(t)) ? 4 : tickers.length ? 2 : 0
    // stored score has no age in it (so an unchanged story keeps the same file); rank() adds recency
    const score = nOutlets * 3 + Math.max(...regions.map((r) => REGION_WEIGHT[r])) + tickerBoost - (badges.includes('Opinion') ? 3 : 0)
    void ageH
    // headline from the most central, non-opinion, non-questionable outlet
    const lead = neutralPick(arts, outlets) ?? arts[0]
    stories.push({ id, title: lead.headline, section, regions, topic, articles: arts.slice(-30), badges, blindSide, tickers, first: arts[0].time, last, score: Math.round(score * 100) / 100 })
  }
  return rank(stories, i.now)
}

/** Best first: coverage and relevance, minus 0.25 a point per hour since the latest article. */
export function rank<T extends Pick<Story, 'score' | 'last'>>(stories: T[], now: Date = new Date()): T[] {
  const v = (s: T) => s.score - (now.getTime() - Date.parse(s.last)) / 3600_000 * 0.25
  return [...stories].sort((a, b) => v(b) - v(a))
}

// ---------- bars ----------
export interface Dot {
  outlet: Outlet
  value: number
}

/** Left/right bar: one dot per rated outlet; unrated outlets go to the "Not rated" chip. */
export function leanDots(story: Pick<Story, 'articles'>, outlets: Map<string, Outlet>): { dots: Dot[]; unrated: Outlet[] } {
  const dots: Dot[] = []
  const unrated: Outlet[] = []
  for (const id of new Set(story.articles.map((a) => a.outlet))) {
    const o = outlets.get(id)
    if (!o) continue
    if (o.lean === null) unrated.push(o)
    else dots.push({ outlet: o, value: o.lean })
  }
  return { dots, unrated }
}

/** Claude's read of one article (news/scores/YYYY-MM-DD.json, written by jobs/scores.mjs): what the article says, not who published it. */
export interface Read {
  outlet: string
  /** what Claude read: the full page, the opening and ending of the article, the headline and description, or only the headline */
  basis: 'page' | 'opening' | 'text' | 'headline'
  /** what the article itself says, before the outlet is mixed in (placeOf) */
  lean: number
  leanParts?: Record<string, number | null>
  leanWhy: string
  /** false = nothing political in it (a flood, a match report); missing in reads from before 26 Dec 2026 */
  political?: boolean
  /** finance stories only: false = no news for any company or market */
  market?: boolean | null
  /** finance stories only */
  sentiment: number | null
  sentimentParts?: Record<string, number | null>
  sentimentWhy: string | null
  scored: string
  /** where it happened: "Miami, Florida, US", "US", or null for no single place; missing in files from before 17 Dec 2026 */
  where?: string | null
}

export interface LeanPoint {
  /** the article's address for a read, the outlet's id for an outlet's usual position */
  key: string
  value: number
  outlet: Outlet
  read: Read | null
  /** nothing political to place (a flood, a match report): drawn hollow in the middle, so a solid dot there means centre */
  hollow: boolean
  /** Claude read it but could not tell a lean: drawn grey at the outlet's usual position (`unclear`) */
  grey: boolean
}

/**
 * How much the article's own score counts against its outlet's usual position (Sahaj, 25 Dec 2026). The more of it Claude
 * read, the more the article decides: a headline says little about how a story is told, so there the outlet says more.
 */
export const ARTICLE_SHARE: Record<Read['basis'], number> = { page: 0.75, opening: 0.7, text: 0.55, headline: 0.35 }

// reads from 18 to 25 Dec 2026 have no yes/no yet; their instructions kept "0 with every part 0" for exactly this
const allZero = (score: number | null, parts: Record<string, number | null> | undefined) => score === 0 && !!parts && Object.values(parts).every((p) => !p)
/** Nothing political in the article at all (not the same as an even-handed political report, which is centre). */
export const sideless = (r: Read): boolean => (r.political === undefined ? allZero(r.lean, r.leanParts) : !r.political)
/** No news for any company or market in the article (not the same as news that is neither good nor bad). */
export const marketless = (r: Read): boolean => (r.market === undefined || r.market === null ? allZero(r.sentiment, r.sentimentParts) : !r.market)

/** Under this an article "gives no clear lean" (the top of the "both sides fairly" band in jobs/summaries-prompt.md). */
export const CLEAR_LEAN = 0.1
/**
 * Claude read a political headline or description and found no clear lean in it: too little to go on, so the dot stands
 * where its outlet usually does and is grey (Sahaj, 26 Dec 2026). An article whose own text was read and is even-handed
 * is a finding, not a gap: that stays cyan, near the centre.
 */
export const unclear = (r: Read): boolean => !sideless(r) && (r.basis === 'headline' || r.basis === 'text') && Math.abs(r.lean) < CLEAR_LEAN

/** Where an article Claude read stands on the left/right bar: its own score mixed with its outlet's rating (if it has one). */
export function placeOf(r: Read, o: Pick<Outlet, 'lean'> | undefined): number {
  if (sideless(r)) return 0
  if (o?.lean === null || o?.lean === undefined) return r.lean
  if (unclear(r)) return o.lean
  const share = ARTICLE_SHARE[r.basis] ?? ARTICLE_SHARE.headline
  const v = share * r.lean + (1 - share) * o.lean
  // rounded away from the middle on both sides alike: Math.round alone would push every half to the right
  return Math.sign(v) * (Math.floor(Math.abs(v) * 100 + 0.5 + 1e-9) / 100) || 0
}

/**
 * The left/right bar: one dot per article Claude has read, where placeOf puts it. An outlet with an article
 * not read yet also gets one dot at its usual (rated) position; with no rating it goes to the "Not rated" chip.
 */
export function leanPoints(story: Pick<Story, 'articles'>, outlets: Map<string, Outlet>, reads: ReadonlyMap<string, Read>): { points: LeanPoint[]; unrated: Outlet[] } {
  const points: LeanPoint[] = []
  const waiting: Article[] = []
  for (const a of story.articles) {
    const o = outlets.get(a.outlet)
    const r = reads.get(a.url)
    if (r && o) points.push({ key: a.url, value: placeOf(r, o), outlet: o, read: r, hollow: sideless(r), grey: unclear(r) })
    else waiting.push(a)
  }
  const { dots, unrated } = leanDots({ articles: waiting }, outlets)
  return { points: [...points, ...dots.map((d) => ({ key: d.outlet.id, value: d.value, outlet: d.outlet, read: null, hollow: false, grey: false }))], unrated }
}

/**
 * The bar is a row of evenly spaced places from −1 to +1, so dots line up instead of drifting: as many as fit whole dots
 * side by side, from 21 (steps of 0.1) on a narrow phone to 81 (0.025) on a wide story page, so close scores stay apart.
 * A dot's exact score stays in its label; only where it is drawn is rounded (0.15 → 0.2, as leanLabel does).
 */
export const SLOTS = 21
export const MAX_SLOTS = 81
export const slotOf = (v: number, slots = SLOTS): number => {
  const half = (slots - 1) / 2
  const n = Math.floor(Math.min(1, Math.abs(v)) * half + 0.5 + 1e-9)
  return half + (v < 0 ? -n : n)
}
/** How many places a bar this wide has: neighbours never overlap (`dot` + 1 px each), and always an odd number, so there is a middle. */
export const slotsFor = (width: number, dot: number): number => {
  const fit = Math.floor(width / (dot + 1)) + 1
  return Math.max(SLOTS, Math.min(MAX_SLOTS, fit % 2 ? fit : fit - 1))
}
/** Where each dot is drawn: its place across the bar, and how high in that place's straight column (0 = on the line). */
export function dotColumns(values: number[], slots = SLOTS): { slot: number; row: number }[] {
  const height = new Map<number, number>()
  return values.map((v) => {
    const slot = slotOf(v, slots)
    const row = height.get(slot) ?? 0
    height.set(slot, row + 1)
    return { slot, row }
  })
}

/** Dots this close together cover each other under a finger. */
export const NEAR = 0.12

/**
 * Tapping dots that sit on top of each other: the first tap picks the dot, tapping the same spot again steps
 * through its neighbours from left to right, and after the last one nothing is picked.
 * `anchor` is the dot under the finger, `at` the one being described.
 */
export interface Tap {
  anchor: string
  at: string
}
export const nearDots = (dots: { key: string; value: number }[], key: string): string[] => {
  const p = dots.find((d) => d.key === key)
  if (!p) return []
  const near = dots.filter((d) => d.key !== key && Math.abs(d.value - p.value) < NEAR).sort((a, b) => a.value - b.value)
  return [key, ...near.map((d) => d.key)]
}
export function nextTap(dots: { key: string; value: number }[], cur: Tap | null, clicked: string): Tap | null {
  // the dot being described is drawn on top, so a second tap on the pile usually lands on that one
  if (!cur || (cur.anchor !== clicked && cur.at !== clicked)) return { anchor: clicked, at: clicked }
  const ring = nearDots(dots, cur.anchor)
  const next = ring.includes(cur.at) ? ring[ring.indexOf(cur.at) + 1] : undefined
  return next ? { anchor: cur.anchor, at: next } : null
}

/** Plain word for where one article sits. Within 0.15 of the middle is Centre. */
export function leanLabel(x: number): string {
  const a = Math.abs(x)
  if (a < CENTRE) return 'Centre'
  const side = x < 0 ? 'left' : 'right'
  return a < 0.5 ? `Lean ${side}` : a < 0.85 ? (x < 0 ? 'Left' : 'Right') : `Far ${side}`
}

/** Alpha Vantage bands (skill finance-news-sentiment). */
export function sentimentLabel(x: number): string {
  if (x <= -0.35) return 'Bearish'
  if (x <= -0.15) return 'Somewhat bearish'
  if (x < 0.15) return 'Neutral'
  if (x < 0.35) return 'Somewhat bullish'
  return 'Bullish'
}

/** An outlet that only reached us through Alpha Vantage: never rated, never on the bar. */
export function unratedOutlet(id: string, name: string): Outlet {
  return { id, name, url: '', feed: '', via: 'rss', country: '', region: 'INTL', desk: 'finance', lean: null, rater: 'none', raterLabel: 'Not rated (reached us through Alpha Vantage)', raterUrl: null, raterUpdated: null, factual: null, questionable: false, checked: '' }
}

// ---------- Claude's summaries (news/summaries/YYYY-MM-DD.json) ----------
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
