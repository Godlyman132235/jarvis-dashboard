// Types for jobs/check-quotes.mjs.
export function pageText(html: string): string
export function findQuote(page: string, quote: string): { words: string; before: string; after: string } | null
export function readPage(url: string): Promise<string>
