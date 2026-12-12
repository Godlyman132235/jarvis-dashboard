import { describe, expect, it } from 'vitest'
import seed from '../../../jobs/news-outlets.json'
import { freeStories, isPaywalled, PAYWALL } from './paywall'
import type { Outlet } from './core'

describe('free news only', () => {
  it('paywalled sites and their subdomains are out, free sites stay', () => {
    expect(isPaywalled('https://www.afr.com/markets/x')).toBe(true)
    expect(isPaywalled('https://www.nytimes.com/2026/12/05/us/a.html')).toBe(true)
    expect(isPaywalled('https://amp.theaustralian.com.au/nation/a')).toBe(true)
    expect(isPaywalled('https://www.reuters.com/world/a')).toBe(true)
    expect(isPaywalled('https://www.abc.net.au/news/2026-12-05/a/1')).toBe(false)
    expect(isPaywalled('https://apnews.com/article/a')).toBe(false)
    expect(isPaywalled('https://news.google.com/rss/articles/abc')).toBe(false)
  })
  it('a look-alike domain is not caught by a real one', () => {
    expect(isPaywalled('https://notwsj.com/a')).toBe(false)
    expect(isPaywalled('https://wsj.com.example.org/a')).toBe(false)
    expect(isPaywalled('https://www.afr.com./x')).toBe(true) // trailing dot
  })
  it('paid-only pages on mostly free sites are out by their address', () => {
    expect(isPaywalled('https://www.washingtonexaminer.com/premium/4821242/which-way-for-the-democrats/')).toBe(true)
    expect(isPaywalled('https://www.washingtonexaminer.com/news/4821243/a/')).toBe(false)
    expect(isPaywalled('https://economictimes.indiatimes.com/prime/consumer/x/primearticleshow/78132485.cms')).toBe(true)
    expect(isPaywalled('https://economictimes.indiatimes.com/markets/stocks/news/x/articleshow/1.cms')).toBe(false)
  })
  it('anything that is not a web page counts as not readable', () => {
    expect(isPaywalled('not a url')).toBe(true)
    expect(isPaywalled('javascript:alert(1)')).toBe(true)
  })
  it('every list entry has evidence', () => {
    for (const d of [...PAYWALL.domains, ...PAYWALL.premiumPaths]) expect(d.evidence).toMatch(/^https:\/\//)
  })
  it('at least one free outlet is left for every region', () => {
    const free = (seed as Outlet[]).filter((o) => !isPaywalled(o.url))
    for (const r of ['AU', 'US', 'IN', 'INTL']) expect(free.some((o) => o.region === r && o.desk === 'general')).toBe(true)
    for (const r of ['AU', 'US', 'IN']) expect(free.some((o) => o.region === r && o.desk === 'finance')).toBe(true)
  })
  it('freeStories: paid outlets leave the bars and counts, all-paid stories go', () => {
    const outlets = new Map([
      ['wsj', { url: 'https://www.wsj.com' }],
      ['apnews', { url: 'https://apnews.com' }],
    ])
    const a = (outlet: string, url: string) => ({ outlet, url })
    const mixed = { id: 's1', articles: [a('wsj', 'https://news.google.com/rss/articles/x'), a('apnews', 'https://apnews.com/article/1')] }
    const allPaid = { id: 's2', articles: [a('wsj', 'https://www.wsj.com/a')] }
    const free = { id: 's3', articles: [a('apnews', 'https://apnews.com/article/2')] }
    const out = freeStories([mixed, allPaid, free], outlets)
    expect(out.map((s) => s.id)).toEqual(['s1', 's3'])
    expect(out[0].articles.map((x) => x.outlet)).toEqual(['apnews'])
    expect(out[1]).toBe(free) // untouched stories are not copied
  })
})
