// Opens the source page of every quote in jobs/quotes.json and checks the words are on it, word for word.
// Run after adding a quote: node jobs/check-quotes.mjs   (needs the internet; a quote that isn't found must not be saved)
// Only spacing and the shape of quote marks may differ. Who said it is for a person to read on the page: --context
// prints the words around each quote. Plain code, no model.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', shy: '' }
const BLOCK = /<\/?(?:p|div|br|li|ul|ol|h[1-6]|tr|td|th|table|blockquote|section|article|header|footer|nav|center|pre|hr|dd|dt|dl)\b[^>]*>/gi

/** A web page (or plain text) as one line of its own words. */
export function pageText(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|sup|noscript)\b[\s\S]*?<\/\1>/gi, '')
    // page numbers printed into a transcription are not the writer's
    .replace(/<span[^>]*class="[^"]*\b(?:pagenum|ws-pagenum)\b[^"]*"[^>]*>(?:<span[^>]*>[^<]*<\/span>|[^<])*<\/span>/gi, '')
    .replace(BLOCK, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e) => {
      if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? all
      return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
    })
    .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '')
    .replace(/\s+/g, ' ')
}

// one character for one character, so a place found here is the same place in the page's own words
const same = (s) => s.replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"')

/** The page's own words matching `quote`, with the words either side; null when they are not there. */
export function findQuote(page, quote) {
  const q = quote.replace(/\s+/g, ' ').trim()
  const at = q ? same(page).indexOf(same(q)) : -1
  return at < 0 ? null : { words: page.slice(at, at + q.length), before: page.slice(Math.max(0, at - 200), at), after: page.slice(at + q.length, at + q.length + 200) }
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms))

export async function readPage(url) {
  let res
  // some sites (Wikisource) ask a quick reader to slow down: wait as long as they say and try again
  for (let tries = 0; ; tries++) {
    await wait(1000)
    res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; quote-check)' }, signal: AbortSignal.timeout(30_000) })
    if (res.status !== 429 || tries === 3) break
    await wait(Math.min(Number(res.headers.get('retry-after')) || 30, 90) * 1000)
  }
  if (!res.ok) throw new Error(`the page answered ${res.status}`)
  const bytes = await res.arrayBuffer()
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 2000))
  const charset = /charset=["']?([\w-]+)/i.exec(res.headers.get('content-type') ?? '')?.[1] ?? /charset=["']?([\w-]+)/i.exec(head)?.[1] ?? 'utf-8'
  return pageText(new TextDecoder(charset).decode(bytes))
}

async function main(args) {
  const context = args.includes('--context')
  const file = args.find((a) => !a.startsWith('--')) ?? new URL('./quotes.json', import.meta.url)
  const quotes = JSON.parse(readFileSync(file, 'utf8'))
  const pages = new Map()
  let wrong = 0
  for (const q of quotes) {
    if (!pages.has(q.url)) pages.set(q.url, readPage(q.url).catch((e) => e))
    const page = await pages.get(q.url)
    const hit = typeof page === 'string' ? findQuote(page, q.text) : null
    if (!hit) wrong++
    const why = typeof page === 'string' ? '' : ` (${page.message})`
    console.log(`${hit ? 'found  ' : 'MISSING'} ${q.name}: ${q.text.slice(0, 70)}…${why}`)
    if (context && hit) console.log(`        [${hit.before}] >>> ${hit.words} <<< [${hit.after}]`)
  }
  console.log(`${quotes.length - wrong} of ${quotes.length} found at their source`)
  process.exit(wrong ? 1 : 0)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2))
