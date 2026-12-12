// Checks one news/summaries/YYYY-MM-DD.json before the 07:00 summary task pushes it (Part 2d).
// Plain Node, no packages, so the cloud task can run it straight from the jarvis-dashboard checkout:
//   node jarvis-dashboard/jobs/check-summaries.mjs news/summaries/2026-11-29.json news/stories.json
// Prints every problem and exits 1, or prints "ok" and exits 0. Same rules as
// schemas/news.summary.schema.json, plus: every "long" summary is BRIEF (50-120 words, less important stories)
// or FULL (180-310 words, the important ones); a finance story with no Alpha Vantage score has Claude's
// bearish-bullish "sentiment" (and other stories leave it null); and
// every source is one of that story's own articles or an https page the task read (at most 12), and
// no source is behind a paywall (the list in app/src/news/paywalled.json, same rules as paywall.ts).
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const KEYS = ['short', 'long', 'framing', 'sentiment', 'sentimentReason', 'perSource', 'sources', 'written']
const isIso = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(s) && !Number.isNaN(Date.parse(s))
const strOrNull = (v, max) => v === null || (typeof v === 'string' && v.length <= max)
/** BRIEF (aim 60-110) and FULL (aim 200-300) summaries; anything in between is neither */
export const LONG_WORDS = { brief: { min: 50, max: 120 }, full: { min: 180, max: 310 } }
const inBand = (n, b) => n >= b.min && n <= b.max
const words = (t) => t.trim().split(/\s+/).filter(Boolean).length

export const PAYWALL = JSON.parse(readFileSync(new URL('../app/src/news/paywalled.json', import.meta.url), 'utf8'))
const onSite = (host, domain) => host === domain || host.endsWith(`.${domain}`)
/** same rules as app/src/news/paywall.ts */
export function isPaywalled(url, l = PAYWALL) {
  let u
  try {
    u = new URL(url)
  } catch {
    return true
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return true
  const host = u.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '')
  if (l.domains.some((d) => onSite(host, d.domain))) return true
  return l.premiumPaths.some((p) => onSite(host, p.domain) && u.pathname.includes(p.path))
}

/** @returns {string[]} problems (empty = ok) */
export function checkDay(day, stories = null) {
  const out = []
  if (!day || typeof day !== 'object' || Array.isArray(day)) return ['the file must be one JSON object {"written": ..., "items": {...}}']
  for (const k of Object.keys(day)) if (k !== 'written' && k !== 'items') out.push(`unexpected top-level key "${k}"`)
  if (!isIso(day.written)) out.push('"written" must be an ISO date-time')
  if (!day.items || typeof day.items !== 'object' || Array.isArray(day.items)) return [...out, '"items" must be an object of story id -> summary']
  const byId = stories ? new Map(stories.map((s) => [s.id, s])) : null
  for (const [id, s] of Object.entries(day.items)) {
    const bad = (m) => out.push(`${id}: ${m}`)
    if (!/^s[0-9a-z]+$/.test(id)) bad('story id must look like "s1abc"')
    if (!s || typeof s !== 'object' || Array.isArray(s)) {
      bad('summary must be an object')
      continue
    }
    for (const k of Object.keys(s)) if (!KEYS.includes(k)) bad(`unexpected key "${k}"`)
    if (typeof s.short !== 'string' || s.short.length < 1 || s.short.length > 400) bad('"short" must be text, 1-400 characters')
    if (typeof s.long !== 'string' || s.long.length > 2500) bad('"long" must be text, up to 2500 characters')
    else {
      const n = words(s.long)
      const { brief, full } = LONG_WORDS
      if (!inBand(n, brief) && !inBand(n, full)) bad(`"long" has ${n} words; a BRIEF summary is ${brief.min}-${brief.max} words, a FULL one ${full.min}-${full.max}`)
    }
    if (s.framing !== undefined && s.framing !== null) {
      if (typeof s.framing !== 'object' || Array.isArray(s.framing)) bad('"framing" must be {"left": ..., "right": ...} or null (did a sentiment number land here?)')
      else {
        for (const k of Object.keys(s.framing)) if (k !== 'left' && k !== 'right') bad(`"framing" has unexpected key "${k}"`)
        if (s.framing.left !== undefined && !strOrNull(s.framing.left, 300)) bad('"framing.left" must be text up to 300 characters, or null')
        if (s.framing.right !== undefined && !strOrNull(s.framing.right, 300)) bad('"framing.right" must be text up to 300 characters, or null')
      }
    }
    if (s.sentiment !== undefined && s.sentiment !== null && !(typeof s.sentiment === 'number' && s.sentiment >= -1 && s.sentiment <= 1)) bad('"sentiment" must be a number from -1 to 1, or null')
    if (s.sentimentReason !== undefined && !strOrNull(s.sentimentReason, 200)) bad('"sentimentReason" must be text up to 200 characters, or null')
    if (s.perSource !== undefined && s.perSource !== null && (!Array.isArray(s.perSource) || s.perSource.length > 30)) bad('"perSource" must be a list of up to 30 {"url", "outlet", "sentiment"}, or null')
    else if (Array.isArray(s.perSource)) {
      // shape is checked even without stories.json; one score per article
      const seen = new Set()
      for (const x of s.perSource) {
        if (!x || typeof x !== 'object' || Object.keys(x).some((k) => !['url', 'outlet', 'sentiment'].includes(k)) || typeof x.url !== 'string' || !/^https?:\/\//.test(x.url) || typeof x.outlet !== 'string' || !x.outlet || !(typeof x.sentiment === 'number' && x.sentiment >= -1 && x.sentiment <= 1))
          bad('each "perSource" entry is exactly {"url": http(s) address, "outlet": name, "sentiment": -1 to 1}')
        else if (seen.has(x.url)) bad(`"perSource" scores ${x.url} twice: one score per article`)
        else seen.add(x.url)
      }
    }
    const story = byId?.get(id)
    if (story) {
      const needs = story.section === 'finance' && !(story.articles ?? []).some((a) => a?.sentimentBy === 'alphavantage' && typeof a.sentiment === 'number')
      if (needs && typeof s.sentiment !== 'number') bad('finance story with no Alpha Vantage score: "sentiment" (-1 bearish .. 1 bullish) is required')
      if (needs && !(typeof s.sentimentReason === 'string' && s.sentimentReason.trim())) bad('finance story with no Alpha Vantage score: a one-line "sentimentReason" is required')
      if (!needs && s.sentiment != null) bad('"sentiment" is only for finance stories with no Alpha Vantage score; use null')
      // one dot per source: every article of the story (up to 30) gets its own score
      const own = [...new Map((story.articles ?? []).map((a) => [a.url, a])).values()].slice(-30)
      if (needs) {
        if (!Array.isArray(s.perSource)) bad('finance story with no Alpha Vantage score: "perSource" is required, one {"url", "outlet", "sentiment"} for each of the story\'s articles')
        else {
          const got = new Set(s.perSource.map((x) => x?.url))
          const missing = own.filter((a) => !got.has(a.url))
          if (missing.length) bad(`"perSource" is missing ${missing.length} of the story's articles, e.g. ${missing[0].url}`)
        }
      } else if (s.perSource != null) bad('"perSource" is only for finance stories with no Alpha Vantage score; use null')
      if (Array.isArray(s.perSource)) {
        const urls = new Set(own.map((a) => a.url))
        for (const x of s.perSource) if (x && typeof x.url === 'string' && /^https?:\/\//.test(x.url) && !urls.has(x.url)) bad(`"perSource" url ${x.url} is not one of this story's articles`)
      }
    }
    if (!Array.isArray(s.sources) || s.sources.length < 1 || s.sources.length > 12) bad('"sources" must list 1-12 {"outlet", "url"}, the story\'s own articles first')
    else {
      const urls = byId?.get(id) ? new Set(byId.get(id).articles.map((a) => a.url)) : null
      if (byId && !urls) bad('this story id is not in news/stories.json')
      else if (urls && !s.sources.some((x) => urls.has(x?.url))) bad('"sources" must include at least one of this story\'s own articles')
      for (const x of s.sources) {
        if (!x || typeof x.outlet !== 'string' || !x.outlet || typeof x.url !== 'string' || !/^https?:\/\//.test(x.url)) bad('each source needs "outlet" (name) and "url" (http/https)')
        else if (urls && !urls.has(x.url) && !/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(x.url)) bad(`source ${x.url} is neither one of this story's articles nor an https web page`)
        if (x && Object.keys(x).some((k) => k !== 'outlet' && k !== 'url')) bad('a source may only have "outlet" and "url"')
        if (x && typeof x.url === 'string' && isPaywalled(x.url)) bad(`source ${x.url} is behind a paywall (see app/src/news/paywalled.json): use a free page instead`)
      }
    }
    if (!isIso(s.written)) bad('"written" must be an ISO date-time')
  }
  return out
}

// CLI
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dayPath, storiesPath] = process.argv.slice(2)
  if (!dayPath) {
    console.error('usage: node jobs/check-summaries.mjs news/summaries/YYYY-MM-DD.json [news/stories.json]')
    process.exit(2)
  }
  let problems
  try {
    problems = checkDay(JSON.parse(readFileSync(dayPath, 'utf8')), storiesPath ? JSON.parse(readFileSync(storiesPath, 'utf8')) : null)
  } catch (e) {
    problems = [`not valid JSON: ${e.message}`]
  }
  if (problems.length) {
    console.error(`${problems.length} problem(s):\n${problems.slice(0, 50).join('\n')}${problems.length > 50 ? `\n… +${problems.length - 50} more` : ''}`)
    process.exit(1)
  }
  console.log('ok')
}
