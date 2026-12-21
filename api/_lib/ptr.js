// US House periodic transaction report (PTR) reader: GET /api/house/ptr?year=YYYY&doc=NNNNNNNN (7 digits = a paper report)
// Fetches ONE fixed-shape URL on the House Clerk's site, reads the text out of the PDF with
// Mozilla's pdf.js (no worker thread, no eval, no fonts), and returns the trades (houseTrades.js).
// Plain code, no model. Used by the Vercel function api/house/ptr.js and the Mac helper.
//
// Safety: year and doc id are checked strictly and the URL is built from them alone, so the only
// thing this can ever fetch is a House Clerk PTR PDF (no SSRF, no redirects followed). Size and
// time are capped. A parse failure is an error, never a made-up trade.
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import * as pdfWorker from 'pdfjs-dist/legacy/build/pdf.worker.mjs'
import { parsePtr } from './houseTrades.js'

// Run pdf.js on this thread, from the module we already imported (nothing is looked up at run time,
// so it also works in the single-file Mac helper bundle and in a Vercel function).
globalThis.pdfjsWorker ??= pdfWorker

export const PTR_BASE = 'https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/'
export const MAX_BYTES = 5 * 1024 * 1024
export const MAX_PAGES = 80
const TIMEOUT_MS = 15_000
const DAY = 86_400

/** Strict checks. Returns {year, doc} or {error}. */
export function validatePtr(year, doc, now = new Date()) {
  if (!/^\d{4}$/.test(year ?? '')) return { error: 'bad year' }
  const y = Number(year)
  if (y < 2008 || y > now.getUTCFullYear() + 1) return { error: 'bad year' }
  if (!/^\d{7,9}$/.test(doc ?? '')) return { error: 'bad doc id' }
  return { year: y, doc }
}

export const ptrUrl = (year, doc) => `${PTR_BASE}${year}/${doc}.pdf`

class HttpError extends Error {
  constructor(message, status) {
    super(message)
    this.status = status
  }
}

/** Fetch the PDF with a size cap and a timeout. Never follows redirects. */
async function download(url) {
  const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': 'jarvis-dashboard personal-research-tool', Accept: 'application/pdf' } })
  if (res.status === 404) throw new HttpError('report not found at the House Clerk', 404)
  if (!res.ok) throw new HttpError(`House Clerk answered ${res.status}`, 502)
  const len = Number(res.headers.get('content-length') ?? 0)
  if (len > MAX_BYTES) throw new HttpError('report is too large to read', 413)
  const chunks = []
  let total = 0
  for await (const c of res.body) {
    total += c.length
    if (total > MAX_BYTES) throw new HttpError('report is too large to read', 413)
    chunks.push(c)
  }
  const bytes = new Uint8Array(total)
  let o = 0
  for (const c of chunks) {
    bytes.set(c, o)
    o += c.length
  }
  if (String.fromCharCode(...bytes.subarray(0, 5)) !== '%PDF-') throw new HttpError('not a PDF', 502)
  return bytes
}

/** PDF bytes → positioned text items per page: [[{x, y, s}]]. */
export async function extractItems(bytes) {
  const task = pdfjs.getDocument({
    data: bytes,
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    useWorkerFetch: false,
    useWasm: false,
    verbosity: 0,
  })
  const doc = await task.promise
  try {
    if (doc.numPages > MAX_PAGES) throw new HttpError('report has too many pages to read', 413)
    const pages = []
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p)
      const tc = await page.getTextContent()
      pages.push(tc.items.filter((i) => typeof i.str === 'string').map((i) => ({ x: i.transform[4], y: i.transform[5], s: i.str })))
      page.cleanup()
    }
    return pages
  } finally {
    await task.destroy()
  }
}

/** PDF bytes → {trades, scanned, ...}. Exported for the tests. */
export async function readPtr(bytes) {
  return parsePtr(await extractItems(bytes))
}

// ---------- tiny cache: a report never changes, so keep good answers for a day ----------
const memo = new Map()
export function clearPtrCache() {
  memo.clear()
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers:
      status === 200
        ? { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=3600, s-maxage=${DAY}`, 'Vercel-CDN-Cache-Control': `max-age=${DAY}` }
        : { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  })

/** The route. `fetchPdf` is replaceable so tests never touch the network. */
export async function handlePtr(request, { fetchPdf = download, now = () => new Date() } = {}) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return json({ error: 'read only' }, 405)
  const q = new URL(request.url).searchParams
  const v = validatePtr(q.get('year'), q.get('doc'), now())
  if (v.error) return json({ error: v.error }, 400)
  const key = `${v.year}/${v.doc}`
  const hit = memo.get(key)
  if (hit && hit.until > Date.now()) return json(hit.body)
  const url = ptrUrl(v.year, v.doc)
  try {
    const parsed = await readPtr(await fetchPdf(url))
    const body = { doc: v.doc, year: v.year, trades: parsed.trades, scanned: parsed.scanned, source: url, fetched: now().toISOString() }
    memo.set(key, { body, until: Date.now() + DAY * 1000 })
    if (memo.size > 100) memo.delete(memo.keys().next().value)
    return json(body)
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status)
    if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return json({ error: 'House Clerk took too long' }, 504)
    return json({ error: 'could not read this report' }, 502)
  }
}
