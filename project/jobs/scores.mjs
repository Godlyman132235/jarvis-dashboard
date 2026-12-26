// Claude's read of each ARTICLE for the two news bars (far left ↔ far right, bearish ↔ bullish). Used by the
// news routine (jobs/summaries-prompt.md) from the jarvis-data checkout. Plain Node, no packages:
//   node ../jarvis-dashboard/jobs/scores.mjs list              articles not scored yet, one JSON object per line
//   node ../jarvis-dashboard/jobs/scores.mjs add batch.json    check a batch and add it to today's news/scores file
//   node ../jarvis-dashboard/jobs/scores.mjs check             check today's file before pushing
// "list" never shows the outlet's name or its rating, so each article is judged on what it says. Articles are
// named by a short key instead of their address, so an address can never be mistyped.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export const BASIS = ['page', 'opening', 'text', 'headline']
/**
 * The parts of each read, judged one by one before the overall score (Sahaj, 18 Dec 2026: scores bunched on the
 * same few values; 65% of world articles were exactly 0). The overall score is still Claude's own call, but it
 * must sit between the lowest and highest part. "voices" and "missing" need the page or its description, so a
 * headline-only read may leave them null; a finance article with no figures may leave "numbers" null.
 */
export const LEAN_PARTS = ['words', 'voices', 'missing', 'helps']
export const SENTIMENT_PARTS = ['facts', 'numbers', 'tone', 'outlook']
const MAY_BE_NULL = { voices: (r) => r.basis === 'headline', missing: (r) => r.basis === 'headline', numbers: () => true }
export const WHY_MAX = 160
/** A quote that proves the collected article text was read: copied from it, this long. */
export const QUOTE_MIN = 20
export const QUOTE_MAX = 160
/** Days of score files that count as "already scored" (stories cover 48 h). */
const LOOK_BACK = 4


/** Short stable key for an article address (FNV-1a, 53 bits). */
export function keyOf(url) {
  let a = 0x811c9dc5
  let b = 0x01000193
  for (let i = 0; i < url.length; i++) {
    const c = url.charCodeAt(i)
    a = Math.imul(a ^ c, 0x01000193) >>> 0
    b = Math.imul(b ^ c, 0x85ebca6b) >>> 0
  }
  return `a${((a & 0x1fffff) * 2 ** 32 + b).toString(36)}`
}

/**
 * Take an outlet's own name out of its text ("Smith told Fox News Digital"), so the article is judged and not who
 * published it (26 Dec 2026: 23 of 100 collected texts named their outlet). `name` is outlets.json's name for it.
 */
export function hideOutlet(text, name) {
  const core = name?.replace(/^The\s+/i, '').trim()
  if (!text || !core || core.length < 3) return text
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // "PBS News" is also written "PBS": the short form counts when it is all capitals
  const short = /^([A-Z]{3,5})\s/.exec(core)?.[1]
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])(?:The\\s+)?(?:${[core, short].filter(Boolean).map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'giu'), (m) => (short && m.replace(/^The\s+/i, '').length === short.length && m.replace(/^The\s+/i, '') !== short ? m : '[this outlet]'))
}

/**
 * Every article once, best story first: url -> {outlet, section, story, headline, description, body}.
 * `texts` is news/text.json's items: the opening and ending of articles the news job could collect.
 * `names` (outlet id -> name) hides each outlet's own name in its article.
 */
export function articlesOf(stories, texts = {}, names = new Map()) {
  const out = new Map()
  for (const s of stories) {
    for (const a of s.articles ?? []) {
      if (out.has(a.url)) continue
      const hide = (t) => hideOutlet(t, names.get(a.outlet)) || null
      out.set(a.url, { outlet: a.outlet, section: s.section, sid: s.id, story: hide(s.title), headline: hide(a.headline), description: hide(a.description), body: hide(Object.hasOwn(texts, a.url) ? texts[a.url]?.text : null) })
    }
  }
  return out
}

/** One line per article still to score. No outlet name and no address (it would give the outlet away): the article is judged, not who published it. */
export function listUnscored(stories, done, texts = {}, names = new Map()) {
  const lines = []
  for (const [url, a] of articlesOf(stories, texts, names)) {
    if (done.has(url)) continue
    lines.push({ k: keyOf(url), section: a.section, story: a.story, headline: a.headline, ...(a.description ? { text: a.description } : {}), ...(a.body ? { body: a.body } : {}) })
  }
  return lines
}

const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
const inRange = (x) => typeof x === 'number' && x >= -1 && x <= 1
const why = (x) => typeof x === 'string' && x.trim().length > 0 && x.length <= WHY_MAX
const isIso = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(s) && !Number.isNaN(Date.parse(s))
const FIELDS = ['basis', 'quote', 'political', 'market', 'lean', 'leanParts', 'leanWhy', 'sentiment', 'sentimentParts', 'sentimentWhy', 'where']

/** Problems with one set of parts; `score` must sit between its lowest and highest part. */
export function partsProblems(parts, names, score, label, r) {
  if (!isObj(parts)) return [`"${label}Parts" must be {${names.map((n) => `"${n}": …`).join(', ')}}, each a number from -1 to 1, judged one at a time`]
  const out = []
  for (const k of Object.keys(parts)) if (!names.includes(k)) out.push(`"${label}Parts" has an unexpected part "${k}"`)
  const nums = []
  for (const n of names) {
    const v = parts[n]
    if (v === null && MAY_BE_NULL[n]?.(r)) continue
    if (!inRange(v)) out.push(`"${label}Parts.${n}" must be a number from -1 to 1${MAY_BE_NULL[n] ? (n === 'numbers' ? ' (or null when there are no figures)' : ' (null only when "basis" is "headline"; 0 when it favours neither side)') : ''}`)
    else nums.push(v)
  }
  if (!out.length && inRange(score) && nums.length && (score < Math.min(...nums) - 0.005 || score > Math.max(...nums) + 0.005))
    out.push(`"${label}" ${score} must sit between its lowest part (${Math.min(...nums)}) and highest part (${Math.max(...nums)})`)
  return out
}
const COUNTRIES = new Set(JSON.parse(readFileSync(new URL('./where-places.json', import.meta.url), 'utf8')).places.filter((p) => p.t === 'country').map((p) => p.c))

/** "Miami, Florida, US", "Florida, US", "US", or null for no single place. The app looks the place up in its own list. */
export function whereProblem(w) {
  if (w === null) return null
  const form = '"where" must be "City, State, COUNTRY", "State, COUNTRY" or "COUNTRY" (2-letter code last, e.g. "Miami, Florida, US"), or null for no single place'
  if (typeof w !== 'string' || w.length > 80 || /[<>{}\n]/.test(w)) return form
  const bits = w.split(',').map((x) => x.trim())
  if (bits.length > 3 || bits.some((x) => !x)) return form
  const c = bits.at(-1)
  return COUNTRIES.has(c) ? null : `${form}; "${c}" is not a country code${c === 'UK' ? ' (the United Kingdom is GB)' : ''}`
}

const flat = (s) => s.normalize('NFKC').replace(/[\u2018\u2019\u02bc]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ' ').trim().toLowerCase()

/** The article's text was handed over, so the read must be made from it and show a line copied from it. */
export function quoteProblem(r, a) {
  if (!a.body) return r.basis === 'opening' ? '"basis" is "opening" but this article came without a "body": use "text" or "headline"' : null
  if (r.basis !== 'opening' && r.basis !== 'page') return 'this article came with its text ("body"): read it, score it from that, and use "basis": "opening"'
  if (typeof r.quote !== 'string' || r.quote.trim().length < QUOTE_MIN || r.quote.length > QUOTE_MAX) return `"quote" is missing: copy the ${QUOTE_MIN} to ${QUOTE_MAX} characters of "body" that decided the score most`
  return flat(a.body).includes(flat(r.quote)) ? null : '"quote" is not in the article\'s "body": copy it word for word, do not write it from memory'
}

/** false must mean false: an article with no side (or no market news) has 0 everywhere, and the other way round is a real score. */
export function flagProblem(flag, score, parts, name, label) {
  if (typeof flag !== 'boolean') return `"${name}" must be true or false`
  if (!flag && (score !== 0 || (isObj(parts) && Object.values(parts).some((p) => p)))) return `"${name}" is false, so "${label}" and all its parts must be 0`
  return null
}

/** Problems with one read; `a` is the article it is about. */
export function readProblems(r, a) {
  if (!isObj(r)) return ['must be an object with named fields']
  const out = []
  for (const k of Object.keys(r)) if (!FIELDS.includes(k)) out.push(`unexpected field "${k}"`)
  if (!BASIS.includes(r.basis)) out.push(`"basis" must be one of ${BASIS.join(', ')}`)
  else if (r.basis === 'text' && !a.description) out.push('"basis" is "text" but this article has only a headline: use "headline", or "page" if you opened it')
  const q = quoteProblem(r, a)
  if (q) out.push(q)
  const p = flagProblem(r.political, r.lean, r.leanParts, 'political', 'lean')
  if (p) out.push(p)
  if (!inRange(r.lean)) out.push('"lean" must be a number from -1 (far left) to 1 (far right)')
  out.push(...partsProblems(r.leanParts, LEAN_PARTS, r.lean, 'lean', r))
  if (!why(r.leanWhy)) out.push(`"leanWhy" must be one line, up to ${WHY_MAX} characters`)
  const w = r.where === undefined ? '"where" is missing: say where it happened, or null for no single place' : whereProblem(r.where)
  if (w) out.push(w)
  if (a.section === 'finance') {
    const m = flagProblem(r.market, r.sentiment, r.sentimentParts, 'market', 'sentiment')
    if (m) out.push(m)
    if (!inRange(r.sentiment)) out.push('finance article: "sentiment" must be a number from -1 (bearish) to 1 (bullish)')
    out.push(...partsProblems(r.sentimentParts, SENTIMENT_PARTS, r.sentiment, 'sentiment', r))
    if (!why(r.sentimentWhy)) out.push(`finance article: "sentimentWhy" must be one line, up to ${WHY_MAX} characters`)
  } else if (r.sentiment != null || r.sentimentWhy != null || r.sentimentParts != null || r.market != null) out.push('"market", "sentiment", "sentimentParts" and "sentimentWhy" are only for finance articles')
  return out
}

/** Turn a batch ({key: read}) into file items. Nothing is returned when anything is wrong. */
export function batchItems(batch, stories, now, texts = {}, names = new Map()) {
  if (!isObj(batch)) return { items: {}, problems: ['the batch must be one JSON object: {"<k>": {"basis": …}, …}'] }
  const byKey = new Map([...articlesOf(stories, texts, names)].map(([url, a]) => [keyOf(url), { url, ...a }]))
  const items = {}
  const problems = []
  for (const [k, r] of Object.entries(batch)) {
    const a = byKey.get(k)
    if (!a) {
      problems.push(`${k}: no such article in news/stories.json`)
      continue
    }
    const bad = readProblems(r, a)
    if (bad.length) problems.push(...bad.map((m) => `${k}: ${m}`))
    else items[a.url] = { outlet: a.outlet, basis: r.basis, political: r.political, ...(a.section === 'finance' ? { market: r.market } : {}), lean: r.lean, leanParts: r.leanParts, leanWhy: r.leanWhy.trim(), sentiment: r.sentiment ?? null, ...(r.sentimentParts ? { sentimentParts: r.sentimentParts } : {}), sentimentWhy: r.sentimentWhy?.trim() ?? null, where: r.where, scored: now }
  }
  return { items: problems.length ? {} : items, problems }
}

/**
 * Signs that the articles were not really read: scores copied from the outlets' ratings, or one reason
 * pasted everywhere. Only judged on 20 or more articles.
 */
export function lazyProblems(items, outlets, articles = new Map()) {
  const all = Object.values(items)
  const out = [...bunchedProblems(items, articles)]
  const rated = all.map((x) => [x.lean, outlets.get(x.outlet)?.lean]).filter(([, o]) => typeof o === 'number' && o !== 0)
  const same = rated.filter(([l, o]) => Math.abs(l - o) < 0.005).length
  if (rated.length >= 20 && same / rated.length > 0.5) out.push(`${same} of ${rated.length} "lean" scores are exactly the outlet's own rating: score what each article says, not who published it`)
  if (all.length >= 20) {
    const n = new Map()
    for (const x of all) n.set(x.leanWhy.toLowerCase(), (n.get(x.leanWhy.toLowerCase()) ?? 0) + 1)
    const [text, most] = [...n].sort((a, b) => b[1] - a[1])[0]
    const asked = all.filter((x) => x.where !== undefined)
    const nowhere = asked.filter((x) => x.where === null).length
    if (asked.length >= 40 && nowhere / asked.length > 0.9) out.push(`"where" is null on ${nowhere} of ${asked.length} articles: most news happens somewhere, so name the place`)
    if (most / all.length > 0.25) out.push(`the same "leanWhy" is on ${most} of ${all.length} articles ("${text.slice(0, 60)}"): say what is in each article`)
  }
  return out
}

/**
 * Signs that articles were scored as a group, not one by one: most of them exactly 0, or every article of a
 * story given the same score. Only reads made with parts (from 18 Dec 2026) count, so older reads in the same
 * day file never trip it. `articles` is articlesOf(stories): url -> {section, sid, story}.
 */
export function bunchedProblems(items, articles) {
  const out = []
  const fresh = Object.entries(items).filter(([, x]) => isObj(x?.leanParts))
  const world = fresh.filter(([u]) => articles.get(u)?.section !== 'finance')
  // articles with nothing political are 0 by definition; only a run that calls most of the news "not political" is suspicious
  const none = world.filter(([, x]) => x.political === false).length
  if (world.length >= 40 && none / world.length > 0.65)
    out.push(`${none} of ${world.length} world articles have "political": false: government, elections, courts, war, protest, tax, migration and rights are political. Re-read the rest`)
  // a bare headline can honestly be 0, so only reads made from the text or description count: never push anyone to invent a tilt
  const sided = world.filter(([, x]) => x.political !== false && x.basis !== 'headline')
  const zero = sided.filter(([, x]) => x.lean === 0).length
  if (sided.length >= 20 && zero / sided.length > 0.5)
    out.push(`${zero} of ${sided.length} political "lean" scores made from the text are exactly 0: 0 is only for a political article that is truly even in every part. Re-read the rest and give each its own score, two decimals`)
  const fin = fresh.filter(([u, x]) => articles.get(u)?.section === 'finance' && typeof x.sentiment === 'number' && x.market !== false)
  const flat = fin.filter(([, x]) => x.sentiment === 0).length
  if (fin.length >= 10 && flat / fin.length > 0.5)
    out.push(`${flat} of ${fin.length} finance "sentiment" scores are exactly 0: 0 is only for news that is neither good nor bad for the company or market. Re-read the rest`)
  // one number pasted into every part is a formula, not four judgements (26 Dec 2026: 27 of 34). A bare headline has only
  // two parts to judge, so it may honestly repeat
  const pasted = (parts, score) => {
    const v = Object.values(parts ?? {}).filter((p) => typeof p === 'number')
    return score !== 0 && v.length >= 3 && new Set(v).size === 1
  }
  const judged = fresh.filter(([, x]) => x.basis !== 'headline' && (x.lean !== 0 || (x.sentiment ?? 0) !== 0))
  const same4 = judged.filter(([, x]) => pasted(x.leanParts, x.lean) || pasted(x.sentimentParts, x.sentiment)).length
  if (judged.length >= 12 && same4 / judged.length > 0.25)
    out.push(`${same4} of ${judged.length} articles read from their text have one number in every part: judge "words", "voices", "missing" and "helps" (or "facts", "numbers", "tone", "outlook") separately, never fill them in with a formula. Re-read those and add them again`)
  const byStory = new Map()
  for (const [u, x] of fresh) {
    const a = articles.get(u)
    if (!a?.sid || x.political === false && a.section !== 'finance' || x.market === false) continue
    const v = a.section === 'finance' ? x.sentiment : x.lean
    if (typeof v !== 'number') continue
    const g = byStory.get(a.sid) ?? byStory.set(a.sid, { title: a.story, v: [] }).get(a.sid)
    g.v.push(v)
  }
  const groups = [...byStory.values()].filter((g) => g.v.length >= 3)
  const same = groups.filter((g) => new Set(g.v).size === 1)
  if (same.length >= 3 && same.length / groups.length > 1 / 3)
    out.push(`${same.length} of ${groups.length} stories with 3+ articles gave every article the same score (${same.slice(0, 3).map((g) => `"${String(g.title).slice(0, 50)}"`).join(', ')}): compare the articles of one story side by side and score each on its own wording, voices and omissions`)
  return out
}

/** Whole-file check: shape, then the lazy signs. `articles` is articlesOf(stories), for the bunching signs. */
export function checkScores(day, outlets = new Map(), articles = new Map()) {
  if (!isObj(day) || !isObj(day.items)) return ['the file must be {"written": ..., "items": {...}}']
  const out = []
  for (const k of Object.keys(day)) if (k !== 'written' && k !== 'items') out.push(`unexpected top-level key "${k}"`)
  if (!isIso(day.written)) out.push('"written" must be an ISO date-time')
  for (const [url, x] of Object.entries(day.items)) {
    const bad = (m) => out.push(`${url}: ${m}`)
    if (!/^https?:\/\//.test(url)) bad('must be a web address')
    if (!isObj(x)) {
      bad('must be an object')
      continue
    }
    if (typeof x.outlet !== 'string' || !x.outlet) bad('"outlet" is missing')
    if (!isIso(x.scored)) bad('"scored" must be an ISO date-time')
    if (!BASIS.includes(x.basis) || !inRange(x.lean) || !why(x.leanWhy)) bad('"basis", "lean" or "leanWhy" is missing or wrong')
    if (x.political !== undefined && flagProblem(x.political, x.lean, x.leanParts, 'political', 'lean')) bad(flagProblem(x.political, x.lean, x.leanParts, 'political', 'lean'))
    if (x.market != null && flagProblem(x.market, x.sentiment, x.sentimentParts, 'market', 'sentiment')) bad(flagProblem(x.market, x.sentiment, x.sentimentParts, 'market', 'sentiment'))
    if (x.where !== undefined && whereProblem(x.where)) bad(whereProblem(x.where))
    if (x.leanParts !== undefined) for (const m of partsProblems(x.leanParts, LEAN_PARTS, x.lean, 'lean', x)) bad(m)
    if (x.sentimentParts !== undefined) for (const m of partsProblems(x.sentimentParts, SENTIMENT_PARTS, x.sentiment, 'sentiment', x)) bad(m)
    if (!(x.sentiment === null || inRange(x.sentiment)) || (x.sentiment === null) !== (x.sentimentWhy === null) || !(x.sentimentWhy === null || why(x.sentimentWhy))) bad('"sentiment" and "sentimentWhy" must both be filled in or both be null')
  }
  return out.length ? out : lazyProblems(day.items, outlets, articles)
}

// ---------- command line ----------
export const perthDate = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Perth', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'))

/** @returns {{code: number, text: string}} */
export function run(args, root = process.cwd(), now = new Date()) {
  const [cmd, file] = args
  const dir = join(root, 'news', 'scores')
  const days = existsSync(dir) ? readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort() : []
  const today = `${perthDate(now)}.json`
  const path = join(dir, today)
  const stories = readJson(join(root, 'news', 'stories.json'))
  const outlets = new Map(readJson(join(root, 'news', 'outlets.json')).map((o) => [o.id, o]))
  const names = new Map([...outlets].map(([id, o]) => [id, o.name]))
  const textPath = join(root, 'news', 'text.json')
  const texts = existsSync(textPath) ? readJson(textPath).items ?? {} : {}
  const scored = () => new Set([...new Set([...days, ...(existsSync(path) ? [today] : [])])].sort().slice(-LOOK_BACK).flatMap((f) => Object.keys(readJson(join(dir, f)).items ?? {})))
  const fail = (problems) => ({ code: 1, text: `${problems.length} problem(s):\n${problems.slice(0, 40).join('\n')}${problems.length > 40 ? `\n… +${problems.length - 40} more` : ''}` })

  if (cmd === 'list') {
    const lines = listUnscored(stories, scored(), texts, names)
    return { code: 0, text: [`${lines.length} article(s) to score${lines.some((l) => l.body) ? `, ${lines.filter((l) => l.body).length} with their text ("body")` : ''}`, ...lines.map((l) => JSON.stringify(l))].join('\n') }
  }
  if (cmd === 'add' && file) {
    let batch
    try {
      batch = readJson(file)
    } catch (e) {
      return fail([`${file} is not valid JSON: ${e.message}`])
    }
    const { items, problems } = batchItems(batch, stories, now.toISOString(), texts, names)
    if (problems.length) return fail([...problems, 'Nothing was added. Fix the batch and run add again.'])
    const day = { written: now.toISOString(), items: { ...(existsSync(path) ? readJson(path).items : {}), ...items } }
    mkdirSync(dir, { recursive: true })
    writeFileSync(path, JSON.stringify(day))
    return { code: 0, text: `added ${Object.keys(items).length}; ${listUnscored(stories, scored()).length} still to score` }
  }
  if (cmd === 'check') {
    if (!existsSync(path)) return fail([`news/scores/${today} does not exist yet`])
    const problems = checkScores(readJson(path), outlets, articlesOf(stories))
    return problems.length ? fail(problems) : { code: 0, text: `ok (${listUnscored(stories, scored()).length} article(s) not scored)` }
  }
  return { code: 2, text: 'usage: node jobs/scores.mjs list | add <batch.json> | check   (run inside the jarvis-data checkout)' }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = run(process.argv.slice(2))
  ;(r.code ? console.error : console.log)(r.text)
  process.exitCode = r.code
}
