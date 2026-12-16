// What the PDF reader (api/_lib/ptr.js, GET /api/house/ptr) sends back, and how the page words it.
// The PDF itself is read on the server side only (pdf.js stays out of the app bundle); every field
// the reader could not read arrives as null and the page shows [NO DATA: reason].

export type TradeKind = 'buy' | 'sell' | 'partial_sell' | 'exchange'
export type TradeOwner = 'self' | 'SP' | 'JT' | 'DC'

export interface PtrTrade {
  owner: TradeOwner | null
  asset: string | null
  ticker: string | null
  /** House asset-type code: ST stock, OP option, OT other... */
  assetType: string | null
  type: TradeKind | null
  /** the code as printed: P, S, S (partial), E */
  typeCode: string | null
  date: string | null // YYYY-MM-DD, the trade
  notified: string | null // YYYY-MM-DD, when the member was told of it
  amount: { min: number; max: number | null } | null
  amountText: string | null
  description: string | null
  comments: string | null
  location: string | null
  subholdingOf: string | null
  filingStatus: string | null
}

export interface PtrAnswer {
  doc: string
  year: number
  trades: PtrTrade[]
  /** true when the PDF has no text layer (scanned paper): nothing could be read */
  scanned: boolean
  source: string
  fetched: string
}

export const KIND_LABEL: Record<TradeKind, { word: string; arrow: string; tone: string }> = {
  buy: { word: 'Buy', arrow: '▲', tone: 'text-up' },
  sell: { word: 'Sell', arrow: '▼', tone: 'text-down' },
  partial_sell: { word: 'Sell (partial)', arrow: '▼', tone: 'text-down' },
  exchange: { word: 'Exchange', arrow: '■', tone: 'text-mute' },
}

export const OWNER_LABEL: Record<TradeOwner, string> = { self: 'Member', SP: 'Spouse', JT: 'Joint', DC: 'Dep. child' }

const usd = (n: number) => `US$${n.toLocaleString('en-AU')}`

/** {min:1001,max:15000} → "US$1,001 – US$15,000"; open-ended → "Over US$1,000,000"; unreadable → null. */
export function amountLabel(a: PtrTrade['amount']): string | null {
  if (!a) return null
  return a.max === null ? `Over ${usd(a.min)}` : `${usd(a.min)} – ${usd(a.max)}`
}

/** Year of a filing, from its PDF link (".../ptr-pdfs/2025/20030630.pdf"); null if the link is not that shape. */
export function filingYear(url: string): number | null {
  const m = /\/ptr-pdfs\/(\d{4})\/\d+\.pdf$/.exec(url)
  return m ? Number(m[1]) : null
}

export function ptrPath(year: number, doc: string): string {
  return `/api/house/ptr?year=${year}&doc=${encodeURIComponent(doc)}`
}

/** Read the reader's answer, or throw a short plain reason. Does not trust the shape. */
export function readPtrAnswer(raw: unknown): PtrAnswer {
  const j = raw as Partial<PtrAnswer> | null
  if (!j || typeof j !== 'object' || !Array.isArray(j.trades) || typeof j.scanned !== 'boolean' || typeof j.source !== 'string' || typeof j.fetched !== 'string') throw new Error('unexpected answer')
  return j as PtrAnswer
}
