// US House periodic transaction report (PTR) parser. Pure code: positioned text in, trades out.
// No PDF library here (that is api/_lib/ptr.js), so tests and the app's types stay light.
//
// A PTR (the House Clerk's e-filing PDF) is a table:
//   ID | Owner | Asset | Transaction Type | Date | Notification Date | Amount | Cap. Gains > $200?
// Each trade is one row; the asset name and the amount wrap onto a second line; below the row come
// labelled lines (Filing Status, Subholding Of, Location, Description, Comments). The labels are
// printed in small capitals, which the PDF text layer returns as "F S: New", "D: Sold 31,600 shares.".
// A trade's lines can continue on the next page (the page repeats the column header first).
//
// Rules (market-data-integrity): never invent. Anything this code cannot read is null, and the
// app shows [NO DATA: reason]. A report with no text at all is scanned paper: scanned = true.

const DATE = /^\d{1,2}\/\d{1,2}\/\d{4}$/
const HEADER_WORDS = new Set(['ID', 'Owner', 'Asset', 'Transaction', 'Type', 'Date', 'Notification', 'Amount', 'Cap.', 'Gains >', '$200?', 'Gains', '>'])
const LABELS = [
  [/^F(?:ILING)? S(?:TATUS)?\s*:\s*/, 'filingStatus'],
  [/^S(?:UBHOLDING)? O(?:F)?\s*:\s*/, 'subholdingOf'],
  [/^D(?:ESCRIPTION)?\s*:\s*/, 'description'],
  [/^L(?:OCATION)?\s*:\s*/, 'location'],
  [/^C(?:OMMENTS?)?\s*:\s*/, 'comments'],
]
const TYPES = { P: 'buy', S: 'sell', 'S (partial)': 'partial_sell', E: 'exchange' }
const OWNERS = new Set(['SP', 'JT', 'DC'])

/** "01/14/2025" → "2025-01-14"; anything else → null. */
export function usDate(s) {
  const m = DATE.exec((s ?? '').trim())
  if (!m) return null
  const [mo, d, y] = m[0].split('/').map(Number)
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** "$1,001 - $15,000" → {min:1001,max:15000}; "Over $1,000,000" → {min:1000000,max:null}; else null. */
export function parseAmount(text) {
  const t = (text ?? '').replace(/\s+/g, ' ').trim()
  let m = /^\$([\d,]+) ?- ?\$([\d,]+)$/.exec(t)
  if (m) {
    const min = Number(m[1].replace(/,/g, ''))
    const max = Number(m[2].replace(/,/g, ''))
    return Number.isFinite(min) && Number.isFinite(max) && min <= max ? { min, max } : null
  }
  m = /^Over \$([\d,]+)$/i.exec(t)
  if (m) return { min: Number(m[1].replace(/,/g, '')), max: null }
  return null
}

/** "Alphabet Inc. - Class A Common Stock (GOOGL) [OP]" → {name, ticker, assetType}; unreadable parts → null. */
export function parseAsset(raw) {
  // the PDF text layer splits "Financial, Inc." into "Financial , Inc ." — close those gaps
  let s = (raw ?? '').replace(/\s+/g, ' ').replace(/ ([,.])(?= |$)/g, '$1').trim()
  if (!s) return { name: null, ticker: null, assetType: null }
  let assetType = null
  const code = /\s*\[([A-Z]{2})\]\s*$/.exec(s)
  if (code) {
    assetType = code[1]
    s = s.slice(0, code.index).trim()
  }
  let ticker = null
  // the ticker only counts when it sits right before the type code: "... (NVDA) [ST]"
  const tk = /\s*\(([A-Z][A-Z0-9.\-/]{0,9})\)\s*$/.exec(s)
  if (tk && assetType) {
    ticker = tk[1]
    s = s.slice(0, tk.index).trim()
  }
  return { name: s || null, ticker, assetType }
}

const clean = (s) => (s ?? '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim()

/** Group one page's items into lines (same y within 2 units), items sorted left to right. */
function toLines(items) {
  const rows = items
    .map((i) => ({ x: i.x, y: i.y, s: clean(i.s) }))
    .filter((i) => i.s !== '')
    .sort((a, b) => b.y - a.y || a.x - b.x)
  const lines = []
  for (const it of rows) {
    const last = lines[lines.length - 1]
    if (last && Math.abs(last.y - it.y) <= 2) last.items.push(it)
    else lines.push({ y: it.y, items: [it] })
  }
  for (const l of lines) l.items.sort((a, b) => a.x - b.x)
  return lines
}

/**
 * @param {{x:number,y:number,s:string}[][]} pages  positioned text items per page (PDF coordinates)
 * @returns {{trades: object[], scanned: boolean, filingId: string|null, member: string|null}}
 */
export function parsePtr(pages) {
  const all = pages.flat()
  const hasText = all.some((i) => clean(i.s) !== '')
  if (!hasText) return { trades: [], scanned: true, filingId: null, member: null }

  const trades = []
  let anchors = null // column left edges from the header row
  let cur = null
  let inTable = false
  let filingId = null
  let member = null

  const column = (x) => {
    let best = null
    for (const [name, ax] of anchors) if (x >= ax - 6 && (best === null || ax > best.ax)) best = { name, ax }
    return best?.name ?? null
  }
  const finish = () => {
    if (cur) trades.push(finalise(cur))
    cur = null
  }

  for (const page of pages) {
    for (const line of toLines(page)) {
      const text = line.items.map((i) => i.s).join(' ')
      const id = /Filing ID #\s*(\d+)/.exec(text)
      if (id) {
        filingId ??= id[1]
        continue
      }
      const nm = /^Name:\s*(.+)$/.exec(text)
      if (nm && !member) member = nm[1].trim()

      // column header row: take the x of each heading (repeated on every page)
      const at = (w) => line.items.find((i) => i.s === w)
      if (at('Owner') && at('Asset')) {
        anchors = [
          ['id', at('ID')?.x ?? 0],
          ['owner', at('Owner').x],
          ['asset', at('Asset').x],
          ['type', (at('Transaction') ?? at('Type'))?.x ?? at('Asset').x + 157],
          ['date', at('Date')?.x ?? at('Asset').x + 221],
          ['notified', at('Notification')?.x ?? at('Asset').x + 276],
          ['amount', at('Amount')?.x ?? at('Asset').x + 340],
          ['gains', at('Cap.')?.x ?? at('Asset').x + 421],
        ]
        inTable = true
        continue
      }
      if (!inTable || !anchors) continue
      if (line.items.every((i) => HEADER_WORDS.has(i.s))) continue // wrapped header words
      if (/^\* For the complete list/.test(text)) {
        finish()
        inTable = false
        continue
      }

      const cells = {}
      for (const it of line.items) {
        const c = column(it.x)
        if (c) (cells[c] ??= []).push(it.s)
      }
      const dateCell = cells.date?.join(' ') ?? ''
      if (DATE.test(dateCell.trim()) || (cells.type && DATE.test((cells.notified ?? [''])[0]))) {
        // a new trade row
        finish()
        cur = { owner: cells.owner?.join(' ') ?? '', asset: [cells.asset?.join(' ') ?? ''], type: cells.type?.join(' ') ?? '', date: dateCell, notified: cells.notified?.join(' ') ?? '', amount: [cells.amount?.join(' ') ?? ''], labelled: [], lastLabel: null }
        continue
      }
      if (!cur) continue

      // continuation lines of the current trade
      const assetText = cells.asset?.join(' ') ?? ''
      const label = LABELS.find(([re]) => re.test(assetText))
      if (label) {
        cur.lastLabel = label[1]
        cur.labelled.push([label[1], assetText.replace(label[0], '')])
      } else if (cur.lastLabel && assetText && !cells.amount && !cells.type) {
        cur.labelled[cur.labelled.length - 1][1] += ` ${assetText}` // wrapped description
      } else {
        if (assetText) cur.asset.push(assetText)
        if (cells.amount) cur.amount.push(cells.amount.join(' '))
      }
    }
  }
  finish()
  return { trades, scanned: false, filingId, member }
}

function finalise(r) {
  const a = parseAsset(r.asset.join(' '))
  const typeRaw = r.type.replace(/\s+/g, ' ').trim()
  const owner = r.owner.trim()
  const notes = Object.fromEntries(r.labelled.map(([k, v]) => [k, clean(v) || null]))
  const amountText = r.amount.join(' ').replace(/\s+/g, ' ').trim()
  return {
    owner: owner === '' ? 'self' : OWNERS.has(owner) ? owner : null,
    asset: a.name,
    ticker: a.ticker,
    assetType: a.assetType,
    type: TYPES[typeRaw] ?? null,
    typeCode: typeRaw || null,
    date: usDate(r.date),
    notified: usDate(r.notified),
    amount: parseAmount(amountText),
    amountText: amountText || null,
    description: notes.description ?? null,
    comments: notes.comments ?? null,
    location: notes.location ?? null,
    subholdingOf: notes.subholdingOf ?? null,
    filingStatus: notes.filingStatus ?? null,
  }
}
