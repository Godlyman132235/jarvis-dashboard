export type InsiderGroup = 'ceo' | 'exec' | 'director' | 'owner' | 'other'
export interface Form4Row {
  owner: string | null
  role: string | null
  date: string | null
  code: string | null
  acquired: boolean
  shares: number | null
  price: number | null
  after: number | null
}
export interface Form4 {
  company: string | null
  cik: number | null
  symbol: string | null
  amended: boolean
  who: string | null
  role: string | null
  group: InsiderGroup
  others: number
  rows: Form4Row[]
}
export function insiderGroup(p: { officer: boolean; title: string | null; director: boolean; tenPercent: boolean }): InsiderGroup
export function readForm4(xml: string): Form4
export function parseForm4(xml: string): Form4Row[]
export function secUserAgent(env?: Record<string, string | undefined>): string
