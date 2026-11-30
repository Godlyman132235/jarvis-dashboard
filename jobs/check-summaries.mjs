// Checks one news/summaries/YYYY-MM-DD.json before the 07:00 summary task pushes it (Part 2d).
// Plain Node, no packages, so the cloud task can run it straight from the jarvis-dashboard checkout:
//   node jarvis-dashboard/jobs/check-summaries.mjs news/summaries/2026-11-29.json news/stories.json
// Prints every problem and exits 1, or prints "ok" and exits 0. Same rules as
// schemas/news.summary.schema.json, plus: every source link must be one of that story's own articles.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const KEYS = ['short', 'long', 'framing', 'sentiment', 'sentimentReason', 'sources', 'written']
const isIso = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(s) && !Number.isNaN(Date.parse(s))
const strOrNull = (v, max) => v === null || (typeof v === 'string' && v.length <= max)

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
    if (s.long !== undefined && !strOrNull(s.long, 2500)) bad('"long" must be text up to 2500 characters, or null')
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
    if (!Array.isArray(s.sources) || s.sources.length < 1) bad('"sources" must list at least one {"outlet", "url"} from the story')
    else {
      const urls = byId?.get(id) ? new Set(byId.get(id).articles.map((a) => a.url)) : null
      if (byId && !urls) bad('this story id is not in news/stories.json')
      for (const x of s.sources) {
        if (!x || typeof x.outlet !== 'string' || !x.outlet || typeof x.url !== 'string' || !/^https?:\/\//.test(x.url)) bad('each source needs "outlet" (name) and "url" (http/https)')
        else if (urls && !urls.has(x.url)) bad(`source ${x.url} is not one of this story's articles`)
        if (x && Object.keys(x).some((k) => k !== 'outlet' && k !== 'url')) bad('a source may only have "outlet" and "url"')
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
