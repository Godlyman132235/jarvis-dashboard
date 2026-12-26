// Collects the opening and ending of the top stories' articles, so Claude's news routine scores what an article says and
// not only its headline (25 Dec 2026: 1 of 4,959 reads had seen the article; the routine is told to open pages but doesn't).
// Plain code, no model. Runs inside the news job, only in the four runs just before the routine (7:07am, 1:37pm, 5:15pm and 9:15pm Perth).
// Free pages only: paywalled sites and Google News links (which don't lead to the article) are skipped, a site that says no
// is not asked again that run, and nothing is ever guessed. Writes news/text.json in the private data repo, replaced each time.
import { isPaywalled } from '../app/src/news/paywall'
import type { Story } from '../app/src/news/core'

export const MAX_ARTICLES = 100
/** ask for more than that, because some sites refuse; it stops as soon as it has enough */
export const MAX_ASKED = 170
/** at most this many from one story, so one big story does not use up the run */
export const PER_STORY = 6
const OPENING = 1600
const ENDING = 500
/** less than this is a cookie notice, a teaser or a video page: not an article */
export const MIN_TEXT = 350
const MAX_BYTES = 3_000_000
const AT_ONCE = 8

export interface TextFile {
  built: string
  items: Record<string, { text: string }>
}

/** True in the Perth hours whose news run lands just before Claude's routine. */
export const textDue = (now: Date): boolean => [6, 13, 17, 21].includes((now.getUTCHours() + 8) % 24)

/** The articles to open: best stories first, not scored yet, free, with an address of their own. */
export function toOpen(stories: Pick<Story, 'articles'>[], scored: ReadonlySet<string>, max = MAX_ASKED): string[] {
  const out = new Set<string>()
  for (const s of stories) {
    let n = 0
    for (const a of s.articles) {
      if (out.size >= max) return [...out]
      if (n >= PER_STORY || out.has(a.url) || scored.has(a.url) || !/^https:\/\//.test(a.url) || /^https:\/\/news\.google\.com\//.test(a.url) || isPaywalled(a.url)) continue
      out.add(a.url)
      n++
    }
  }
  return [...out]
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…' }
const plain = (html: string): string =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) => {
      const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : null
      if (code !== null) return code > 31 && code < 0x110000 ? String.fromCodePoint(code) : ' '
      return NAMED[name] ?? all
    })
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Lines that belong to the site, not the story. */
const SITE_LINE = /\b(cookies?|subscribe|subscription|sign up|newsletter|log ?in|all rights reserved|privacy policy|terms of (use|service)|download (the|our) app|follow us|advertisement)\b/i

/** The article's own paragraphs from a page: the site's structured copy when it gives one, else its <p> tags. */
export function articleText(html: string): string {
  for (const m of html.matchAll(/<script\b[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    const body = /"articleBody"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(m[1])?.[1]
    if (!body) continue
    try {
      const t = plain(JSON.parse(`"${body.replace(/[\n\r\t]/g, ' ')}"`))
      if (t.length >= MIN_TEXT) return t
    } catch {
      // broken structured data: use the page itself
    }
  }
  const page = html.replace(/<(script|style|noscript|nav|footer|aside|header|form|figure|button)\b[\s\S]*?<\/\1>/gi, ' ')
  const main = /<article\b[\s\S]*<\/article>/i.exec(page)?.[0] ?? page
  const lines = [...main.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map((m) => plain(m[1])).filter((p) => p.length > 40 && !(p.length < 220 && SITE_LINE.test(p)))
  return [...new Set(lines)].join(' ')
}

/** The opening, and the ending when there is more: who gets the last word matters for the left/right read. */
export function trimText(t: string): string {
  if (t.length <= OPENING + ENDING) return t
  const cut = t.lastIndexOf('. ', OPENING)
  const from = t.indexOf('. ', t.length - ENDING)
  return `${t.slice(0, cut > OPENING / 2 ? cut + 1 : OPENING)} […] ${t.slice(from > 0 && from < t.length - 100 ? from + 2 : t.length - ENDING)}`
}

/** One article's own words, whole, or null. Never throws. (Also used by jobs/investors.ts, which looks for quotes.) */
export async function readArticle(url: string, get: typeof fetch): Promise<{ text: string | null; refused: boolean }> {
  try {
    const res = await get(url, { redirect: 'follow', signal: AbortSignal.timeout(10_000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; NewsReader/1.0)', Accept: 'text/html' } })
    if (!res.ok) return { text: null, refused: res.status === 401 || res.status === 403 || res.status === 429 }
    if (!/html/i.test(res.headers.get('content-type') ?? 'text/html') || Number(res.headers.get('content-length') ?? 0) > MAX_BYTES || (res.url && isPaywalled(res.url))) return { text: null, refused: false }
    const html = await res.text()
    const text = html.length > MAX_BYTES ? '' : articleText(html)
    return { text: text.length >= MIN_TEXT ? text : null, refused: false }
  } catch {
    return { text: null, refused: false }
  }
}

export async function collectText(stories: Pick<Story, 'articles'>[], scored: ReadonlySet<string>, o: { now?: Date; fetch?: typeof fetch; log?: (s: string) => void } = {}): Promise<TextFile> {
  const urls = toOpen(stories, scored)
  const items: TextFile['items'] = {}
  const closed = new Set<string>()
  const queue = [...urls]
  let asked = 0
  const worker = async () => {
    for (let url = queue.shift(); url && Object.keys(items).length < MAX_ARTICLES; url = queue.shift()) {
      const host = new URL(url).hostname
      if (closed.has(host)) continue
      asked++
      const r = await readArticle(url, o.fetch ?? fetch)
      if (r.refused) closed.add(host)
      if (r.text && Object.keys(items).length < MAX_ARTICLES) items[url] = { text: trimText(r.text) }
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, worker))
  o.log?.(`article text: ${Object.keys(items).length} of ${asked} articles read${closed.size ? ` (would not open: ${[...closed].join(', ')})` : ''}`)
  // the order of the stories, so the file reads best first
  return { built: (o.now ?? new Date()).toISOString(), items: Object.fromEntries(urls.filter((u) => items[u]).map((u) => [u, items[u]])) }
}
