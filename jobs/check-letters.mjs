// Opens every letter in jobs/investor-letters.json and checks each quote is in it, word for word.
// Run after adding a quote: node jobs/check-letters.mjs   (needs the internet; a quote that isn't found must not be saved)
import { readFileSync } from 'node:fs'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

const letters = JSON.parse(readFileSync(new URL('./investor-letters.json', import.meta.url), 'utf8'))
// line breaks, page numbers and words split over two lines are the page's, not the writer's
const plain = (s) => s.replace(/-\s*\n\s*/g, '-').replace(/\s+/g, ' ')
const pages = new Map()
async function textOf(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } })
  if (!res.ok) throw new Error(`${url} answered ${res.status}`)
  const doc = await getDocument({ data: new Uint8Array(await res.arrayBuffer()), verbosity: 0 }).promise
  let out = ''
  for (let i = 1; i <= doc.numPages; i++) {
    const lines = (await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str + (x.hasEOL ? '\n' : '')).join('').split('\n')
    out += lines.filter((l) => !/^\s*\d{1,3}\s*$/.test(l)).join('\n') + '\n'
  }
  return plain(out)
}
let wrong = 0
for (const [ticker, quotes] of Object.entries(letters)) {
  for (const q of quotes) {
    if (!pages.has(q.url)) pages.set(q.url, await textOf(q.url))
    const ok = pages.get(q.url).includes(plain(q.text))
    if (!ok) wrong++
    console.log(`${ok ? 'found  ' : 'MISSING'} ${ticker.padEnd(6)} ${q.who}: ${q.text.slice(0, 70)}…`)
  }
}
process.exit(wrong ? 1 : 0)
