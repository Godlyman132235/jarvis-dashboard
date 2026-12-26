// Which countries an ASX-listed fund invests in, from the fund company's own published figures (J101). Free, no key.
//   Vanguard Australia   the country table behind the Portfolio tab of the fund's page (month end)
//   Betashares           the holdings file on the fund's page, one row per company with its country (daily)
//   iShares Australia    "Exposure Breakdowns → Geography" on the fund's page (daily)
// A fund is matched by its ASX code, never by its name. What the company leaves unnamed ("Other", cash) stays unnamed
// in `rest`, so the parts always add up to the whole fund. No table, or one that doesn't add up → no answer.
const VANGUARD = 'https://www.vanguard.com.au/personal/api/products/personal/'
const VANGUARD_PAGE = 'https://www.vanguard.com.au/personal/invest-with-us/etf?tab=portfolio&portId='
const BETASHARES = 'https://www.betashares.com.au/files/csv/'
const BLACKROCK = 'https://www.blackrock.com/au/'

// ---------- country names → two-letter codes ----------
const ALIAS = { 'korea (south)': 'KR', korea: 'KR', britain: 'GB', 'great britain': 'GB', 'czech republic': 'CZ', turkey: 'TR', 'hong kong': 'HK', macao: 'MO', macau: 'MO', 'russian federation': 'RU', usa: 'US', 'united states of america': 'US' }
let byName
let codes
function load() {
  if (!byName) {
    byName = new Map(Object.entries(ALIAS))
    codes = new Set()
    const names = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' })
    const az = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
    for (const a of az)
      for (const b of az) {
        const c = a + b
        // old codes (DD, SU, UK…) turn into today's: only today's count. EU, UN and the like are not countries
        if (/^(EU|EZ|UN|Q[M-Z]|X[A-JL-Z]|ZZ)$/.test(c) || new Intl.Locale(`und-${c}`).region !== c) continue
        const n = names.of(c)?.toLowerCase()
        if (!n) continue
        codes.add(c)
        if (!byName.has(n)) byName.set(n, c)
      }
  }
  return { byName, codes }
}
export const countryCode = (name) => load().byName.get(String(name ?? '').trim().toLowerCase()) ?? null
/** Fund companies make up codes too (Vanguard: OT = Other, SP = Supranational): only a real country's code passes. */
export const realCode = (code) => (load().codes.has(code) ? code : null)

/** [code or null, % of the fund][] → the split, or null when it can't be trusted. */
export function splitOf(rows) {
  const sum = new Map()
  let named = 0
  for (const [code, pct] of rows) {
    if (!Number.isFinite(pct)) return null
    if (!code) continue
    sum.set(code, (sum.get(code) ?? 0) + pct)
    named += pct
  }
  // under half named says too little to split by; over 102 (borrowing) or below zero (a bet against) isn't a share of the fund
  if (named < 50 || named > 102 || [...sum.values()].some((p) => p < -0.5)) return null
  const scale = named > 100 ? 100 / named : 1
  const countries = [...sum].map(([code, p]) => ({ code, pct: Math.round(p * scale * 1e4) / 1e4 })).filter((c) => c.pct > 0).sort((a, b) => b.pct - a.pct || (a.code < b.code ? -1 : 1))
  return { countries, rest: Math.max(0, Math.round((100 - countries.reduce((s, c) => s + c.pct, 0)) * 1e4) / 1e4) }
}

// ---------- the three companies' files ----------
/** Vanguard keeps the same table under several index makers' country lists: the first whole one is used, never a mix. */
export function readVanguard(raw) {
  const all = raw?.data?.[0]?.marketAllocation
  if (!Array.isArray(all)) return null
  for (const list of ['FTCTYATPCS', 'MSCTYATPCS', 'CNTRYATPCB']) {
    const rows = all.filter((r) => r?.holdingStatCode === list && r.countryCode && r.fundMktPercent !== null)
    const total = rows.reduce((s, r) => s + r.fundMktPercent, 0)
    const date = rows[0]?.date
    if (!(total > 98 && total < 102) || !/^\d{4}-\d{2}-\d{2}$/.test(date ?? '') || rows.some((r) => r.date !== date)) continue
    const split = splitOf(rows.map((r) => [realCode(r.countryCode), r.fundMktPercent]))
    if (split) return { ...split, date }
  }
  return null
}

const cells = (line) => [...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map((m) => (m[1] !== undefined ? m[1].replace(/""/g, '"') : m[2]).trim())
export function readBetashares(text, code) {
  const rows = text.replace(/^\uFEFF/, '').split(/\r?\n/).map(cells)
  const head = rows.findIndex((r) => r[0] === 'Ticker')
  const top = Object.fromEntries(rows.slice(0, Math.max(0, head)).map((r) => [r[0], r[1]]))
  const [c, w] = ['Country', 'Weight (%)'].map((n) => rows[head]?.indexOf(n) ?? -1)
  if (c < 0 || w < 0 || top['Fund ASX Code'] !== code || !/^\d{4}-\d{2}-\d{2}$/.test(top.Date ?? '')) return null
  const split = splitOf(rows.slice(head + 1).filter((r) => r.length === rows[head].length).map((r) => [countryCode(r[c]), Number(r[w] || 0)]))
  return split && { ...split, date: top.Date }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** Is this page the fund with that ASX code? Its title reads "iShares S&P 500 ETF | IVV | -". */
export const isIshares = (html, code) => (/<title>([^<]*)/i.exec(html)?.[1] ?? '').split('|')[1]?.trim() === code
export function readIshares(html, code) {
  if (!isIshares(html, code)) return null
  const table = /subTabsCountriesDataTable\s*=\s*\[([\s\S]*?)\]\s*;/.exec(html)
  const d = table && /as of (\d{1,2})-([A-Z][a-z]{2})[a-z]*-(\d{4})/.exec(html.slice(table.index, table.index + 20_000))
  const month = d ? MONTHS.indexOf(d[2]) + 1 : 0
  if (!month) return null
  const split = splitOf([...table[1].matchAll(/"name":\s*"([^"]*)",\s*"value":\s*"([^"]*)"/g)].map((m) => [countryCode(m[1]), Number(m[2])]))
  return split && { ...split, date: `${d[3]}-${String(month).padStart(2, '0')}-${d[1].padStart(2, '0')}` }
}

// ---------- asking them ----------
const UA = { 'User-Agent': 'Mozilla/5.0' }
async function get(url, as) {
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(8000) })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`answered ${res.status}`)
  return res[as]()
}
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Each gives null (not one of its funds), {none: true} (its fund, but no usable country table) or the split. */
const COMPANIES = [
  ['Vanguard Australia', async (code) => {
    const fund = (await get(`${VANGUARD}funds/etf`, 'json'))?.data?.find((f) => f?.productType === 'etf' && f.tradingSymbols?.TICKER === code)
    if (!fund || !/^[A-Z0-9]{1,8}$/.test(fund.portId)) return null
    const split = readVanguard(await get(`${VANGUARD}fund/${fund.portId}/holdings?limit=1`, 'json'))
    return split ? { ...split, url: VANGUARD_PAGE + fund.portId } : { none: true }
  }],
  ['Betashares', async (code) => {
    const url = `${BETASHARES}${code}_Portfolio_Holdings.csv`
    const text = await get(url, 'text')
    if (!text || /^\s*</.test(text)) return null
    const split = readBetashares(text, code)
    return split ? { ...split, url } : { none: true }
  }],
  ['iShares Australia (BlackRock)', async (code) => {
    const hits = (await get(`${BLACKROCK}autoComplete.search?type=autocomplete&term=${code}`, 'json')) ?? []
    const ids = hits.flatMap((h) => { const id = h?.category === 'productAutocomplete' && /\/products\/(\d+)\//.exec(h.id ?? '')?.[1]; return id && /ishares/i.test(h.label) ? [`${id}/${slug(h.label)}`] : [] })
    for (const id of ids.slice(0, 2)) {
      const url = `${BLACKROCK}products/${id}`
      const html = await get(url, 'text')
      if (!html || !isIshares(html, code)) continue
      const split = readIshares(html, code)
      return split ? { ...split, url } : { none: true }
    }
    return null
  }],
]

/** {found}, or {why} in plain words. `sure` = every company answered, so asking again soon is no use. */
export async function fundCountries(symbol) {
  const code = /^([A-Z0-9]{3,6})\.AX$/.exec(symbol.toUpperCase())?.[1]
  if (!code) return { why: 'only funds listed in Australia can be looked up for free', sure: true }
  const silent = []
  for (const [company, ask] of COMPANIES) {
    try {
      const r = await ask(code)
      if (r?.none) return { why: `${company} gives no usable country figures for this fund`, sure: true }
      if (r) return { found: { symbol: symbol.toUpperCase(), countries: r.countries, rest: r.rest, date: r.date, source: company, url: r.url }, sure: true }
    } catch {
      silent.push(company)
    }
  }
  if (silent.length) return { why: `${silent.join(' and ')} did not answer just now`, sure: false }
  return { why: 'not one of the funds Vanguard, Betashares or iShares publish country figures for', sure: true }
}
