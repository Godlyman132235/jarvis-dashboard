// SEC Form 4 (company insiders' trades) reader. Pure code, no network: XML text in, trades out.
// Regex, because the format is fixed and this also runs where there is no DOM. Shared by the stock
// page's route (proxy.js /sec/insiders) and the market-wide job (jobs/insiders.ts), so both sort people
// into the same groups.
//
// Rules (market-data-integrity): anything missing is null, never 0. A price can carry a footnote
// (<transactionPricePerShare><value>12.3</value><footnoteId id="F1"/></…>) and still counts.

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const decode = (s) =>
  s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos));/gi, (m, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()]
    const n = dec ? Number(dec) : parseInt(hex, 16)
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m
  })

/** Text of the first <name>: its <value> when it has one (footnotes beside it are ignored); empty → null. */
function tag(src, name) {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(src)
  if (!m) return null
  const v = /<value>([\s\S]*?)<\/value>/i.exec(m[1])
  const text = decode((v ? v[1] : m[1].replace(/<[^>]*>/g, '')).trim()).replace(/\s+/g, ' ')
  return text === '' ? null : text
}
const number = (s) => (s !== null && Number.isFinite(Number(s)) ? Number(s) : null)
const yes = (s) => s === '1' || s?.toLowerCase() === 'true'

const CEO = /\b(?:chief executive(?: officer)?|(?:co-?)?ceo)\b/i
const NOT_CEO = /\b(?:former|ex)[ -]|\b(?:assistant|advis[eo]r|deputy|chief of staff)\b.*\b(?:ceo|chief executive)\b/i
const RANK = ['ceo', 'exec', 'director', 'owner', 'other']

/** One group per person, by their most senior job at the company. */
export function insiderGroup({ officer, title, director, tenPercent }) {
  if (officer) return title && CEO.test(title) && !NOT_CEO.test(title) ? 'ceo' : 'exec'
  if (director) return 'director'
  if (tenPercent) return 'owner'
  return 'other'
}

function person(xml) {
  const p = {
    name: tag(xml, 'rptOwnerName'),
    director: yes(tag(xml, 'isDirector')),
    officer: yes(tag(xml, 'isOfficer')),
    title: tag(xml, 'officerTitle'),
    tenPercent: yes(tag(xml, 'isTenPercentOwner')),
  }
  const role = [p.director && 'Director', p.officer && (p.title || 'Officer'), p.tenPercent && '10% owner'].filter(Boolean).join(', ')
  return { name: p.name, role: role || null, group: insiderGroup(p) }
}

/** The whole report: company, who (the most senior of a joint filing), and its share trades. */
export function readForm4(xml) {
  const people = (xml.match(/<reportingOwner>[\s\S]*?<\/reportingOwner>/gi) ?? [xml]).map(person)
  const main = [...people].sort((a, b) => RANK.indexOf(a.group) - RANK.indexOf(b.group))[0]
  const rows = (xml.match(/<nonDerivativeTransaction>[\s\S]*?<\/nonDerivativeTransaction>/gi) ?? []).map((b) => ({
    owner: main.name,
    role: main.role,
    date: tag(b, 'transactionDate')?.slice(0, 10) ?? null,
    code: tag(b, 'transactionCode'), // P = open-market buy, S = sale, A = award, M = option exercise, F = tax
    acquired: tag(b, 'transactionAcquiredDisposedCode') === 'A',
    shares: number(tag(b, 'transactionShares')),
    price: number(tag(b, 'transactionPricePerShare')),
    after: number(tag(b, 'sharesOwnedFollowingTransaction')),
  }))
  return {
    company: tag(xml, 'issuerName'),
    cik: number(tag(xml, 'issuerCik')),
    symbol: tag(xml, 'issuerTradingSymbol'),
    amended: tag(xml, 'documentType') === '4/A',
    who: main.name,
    role: main.role,
    group: main.group,
    others: people.length - 1,
    rows,
  }
}

/** Just the share trades (kept for the callers that only need these). */
export const parseForm4 = (xml) => readForm4(xml).rows

/** SEC asks automated tools to say who to contact. SEC_CONTACT (a secret, never in the code) adds it. */
export function secUserAgent(env = globalThis.process?.env ?? {}) {
  const c = (env.SEC_CONTACT ?? '').trim()
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(c) ? `jarvis-dashboard personal-research-tool ${c}` : 'jarvis-dashboard personal-research-tool'
}
