// Builds api/_lib/sec-tickers.js: ticker -> SEC CIK number, so the stock page never needs
// www.sec.gov (it refuses Jarvis's requests with 403; data.sec.gov, which holds the filings, still
// answers). Refresh now and then (new listings) from a copy of SEC's list saved by a browser:
//   1. open https://www.sec.gov/files/company_tickers.json in Safari, File -> Save As -> company_tickers.json
//   2. node jobs/sec-tickers.mjs ~/Downloads/company_tickers.json
// The file is outside data: only tickers that look like tickers and whole-number CIKs are kept.
import { readFileSync, writeFileSync } from 'node:fs'

export function slimTickers(raw) {
  const out = {}
  for (const row of Object.values(raw ?? {})) {
    const t = typeof row?.ticker === 'string' ? row.ticker.toUpperCase() : ''
    const cik = Number(row?.cik_str)
    if (!/^[A-Z0-9.-]{1,10}$/.test(t) || !Number.isInteger(cik) || cik <= 0 || cik > 9_999_999_999) continue
    if (!(t in out)) out[t] = cik // SEC lists the main share class first
  }
  return out
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) {
  const src = process.argv[2]
  if (!src) {
    console.error('usage: node jobs/sec-tickers.mjs path/to/company_tickers.json')
    process.exit(2)
  }
  const map = slimTickers(JSON.parse(readFileSync(src, 'utf8')))
  const n = Object.keys(map).length
  if (n < 5000) {
    console.error(`only ${n} tickers: that does not look like SEC's full list; nothing written`)
    process.exit(1)
  }
  const day = new Date().toISOString().slice(0, 10)
  writeFileSync(new URL('../api/_lib/sec-tickers.js', import.meta.url), `// Ticker -> SEC CIK, from SEC's company_tickers.json (saved ${day}). Built by jobs/sec-tickers.mjs.\nexport const SEC_TICKERS_DATE = '${day}'\nexport default ${JSON.stringify(map)}\n`)
  console.log(`wrote ${n} tickers`)
}
