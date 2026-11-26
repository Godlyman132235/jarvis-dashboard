// The hourly news job end to end, with fake feeds and a fake GitHub (no live calls).
import { describe, expect, it } from 'vitest'
import { runNews } from '../../jobs/news'
import type { Outlet, Story } from '../../app/src/news/core'
import { DataClient } from '../src/github'
import { FakeGithub } from './fakeGithub'

const NOW = new Date('2026-11-26T04:00:00Z')
const item = (title: string, link: string) => `<item><title>${title}</title><link>${link}</link><pubDate>Thu, 26 Nov 2026 03:00:00 GMT</pubDate></item>`

describe('news job', () => {
  it('seeds outlets once, writes valid stories and meta, and reports a dead feed', async () => {
    const gh = new FakeGithub()
    gh.set('holdings/lots.json', [{ id: 'l1', ticker: 'NVDA', exchange: 'US', date: '2025-01-01', units: 1, price: 1, fees: 0, currency: 'USD', source: 'manual' }])
    gh.set('watchlist.json', [{ id: 'w-nvda', ticker: 'NVDA', name: 'NVIDIA', industry: 'ai-tech', listed: true, tier: 'major', note: null, source: 'SEC industry code' }])
    const feeds = (async (url: string) => {
      const u = String(url)
      if (u.includes('nytimes')) return new Response(`<rss>${item('Nvidia shares jump after Jensen Huang returns as chief executive', 'https://nyt.example/a')}</rss>`)
      if (u.includes('foxnews')) return new Response(`<rss>${item('Nvidia shares jump as Jensen Huang returns to chief executive role', 'https://fox.example/a')}</rss>`)
      if (u.includes('bbci')) return new Response(`<rss>${item('Nvidia shares jump after Jensen Huang returns as boss', 'https://bbc.example/a')}</rss>`)
      return new Response('down', { status: 503 })
    }) as unknown as typeof fetch
    const data = new DataClient({ token: 't', fetch: gh.fetch })
    await runNews(data, { now: NOW, fetch: feeds, log: () => {} })
    const outlets = gh.json<Outlet[]>('news/outlets.json')
    expect(outlets.length).toBe(50)
    const stories = gh.json<Story[]>('news/stories.json')
    const nv = stories.find((s) => s.tickers.includes('NVDA'))!
    expect(nv.articles.map((a) => a.outlet).sort()).toEqual(['bbc', 'fox', 'nyt'])
    expect(nv.section).toBe('finance')
    // Fox is a questionable source on MBFC, so this is not "Confirmed" yet (NYT left of centre, BBC centre)
    expect(nv.badges).not.toContain('Confirmed')
    const meta = gh.json<{ feeds: { ok: boolean }[]; sentiment: string }>('news/meta.json')
    expect(meta.feeds.filter((f) => !f.ok).length).toBe(47)
    expect(meta.sentiment).toBe('none')
    // second run: outlets not rewritten
    const writes = gh.writes
    await runNews(data, { now: NOW, fetch: feeds, log: () => {} })
    expect(gh.writes - writes).toBe(0) // nothing changed, so nothing written
  })
})
