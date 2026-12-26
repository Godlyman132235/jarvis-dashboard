// Types for the plain-JS proxy (imported by the app's dev server and by jarvis-mcp).
export const SYMBOL: RegExp
export function handle(request: Request): Promise<Response>
export function clearCache(): void
export function normaliseChart(raw: unknown, symbol: string, now?: number): unknown
export { parseForm4 } from './form4.js'
export function slimFilings(sub: unknown, cik: string): unknown[]
export function slimFacts(raw: unknown): unknown
export const CONCEPTS: Record<string, string[]>
export function normaliseAccounts(raw: unknown, symbol: string): { currency: string | null; years: ({ year: string } & Record<string, unknown>)[] }
