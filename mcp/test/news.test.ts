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
    const asked: string[] = []
    const feeds = (async (url: string) => {
      const u = String(url)
      asked.push(u)
      if (u.includes('theguardian')) return new Response(`<rss>${item('Nvidia shares jump after Jensen Huang returns as chief executive', 'https://guardian.example/a')}</rss>`)
      if (u.includes('foxnews')) return new Response(`<rss>${item('Nvidia shares jump as Jensen Huang returns to chief executive role', 'https://fox.example/a')}</rss>`)
      if (u.includes('bbci')) return new Response(`<rss>${item('Nvidia shares jump after Jensen Huang returns as boss', 'https://bbc.example/a')}</rss>`)
      return new Response('down', { status: 503 })
    }) as unknown as typeof fetch
    const data = new DataClient({ token: 't', fetch: gh.fetch })
    await runNews(data, { now: NOW, fetch: feeds, log: () => {} })
    const outlets = gh.json<Outlet[]>('news/outlets.json')
    expect(outlets.length).toBe(57)
    // free news only: the 18 paywalled outlets (NYT, AFR, WSJ, Reuters…) are listed but never fetched
    expect(asked.some((u) => /nytimes|afr\.com|wsj|reuters|bloomberg/.test(u))).toBe(false)
    const stories = gh.json<Story[]>('news/stories.json')
    const nv = stories.find((s) => s.tickers.includes('NVDA'))!
    expect(nv.articles.map((a) => a.outlet).sort()).toEqual(['bbc', 'fox', 'guardian-au'])
    expect(nv.section).toBe('finance')
    // Fox is a questionable source on MBFC, so this is not "Confirmed" yet (Guardian left of centre, BBC centre)
    expect(nv.badges).not.toContain('Confirmed')
    const meta = gh.json<{ feeds: { ok: boolean }[]; sentiment: string }>('news/meta.json')
    expect(meta.feeds.length).toBe(39)
    expect(meta.feeds.filter((f) => !f.ok).length).toBe(36)
    expect(meta.sentiment).toBe('none')
    // every run also replans reminders/queue.json (so the timer's file is never ~2 h stale)
    expect(gh.json<{ v: number; items: unknown[] }>('reminders/queue.json')).toMatchObject({ v: 1, items: [] })
    // second run with most feeds down: the last good stories are kept, and meta says stale
    const before = gh.files.get('news/stories.json')
    const r = await runNews(data, { now: NOW, fetch: feeds, log: () => {} })
    expect(r.partial).toBe(true)
    expect(gh.files.get('news/stories.json')).toBe(before)
    expect(gh.json<{ stale: boolean }>('news/meta.json').stale).toBe(true)
    // third identical run: nothing changed, so nothing written
    const writes = gh.writes
    await runNews(data, { now: NOW, fetch: feeds, log: () => {} })
    expect(gh.writes - writes).toBe(0)
  })

  it('Alpha Vantage is called at most once a Perth day', async () => {
    const gh = new FakeGithub()
    let avCalls = 0
    const f = (async (url: string) => {
      if (String(url).includes('alphavantage')) {
        avCalls++
        return new Response('{"feed":[]}')
      }
      return new Response(`<rss>${item('Markets steady as investors await central bank decision', 'https://x.example/' + Math.random())}</rss>`)
    }) as unknown as typeof fetch
    const data = new DataClient({ token: 't', fetch: gh.fetch })
    await runNews(data, { now: NOW, fetch: f, avKey: 'k', log: () => {} })
    const first = avCalls
    await runNews(data, { now: new Date(NOW.getTime() + 3600_000), fetch: f, avKey: 'k', log: () => {} })
    expect(first).toBeLessThanOrEqual(2)
    expect(avCalls).toBe(first) // same Perth day: no new calls
    await runNews(data, { now: new Date(NOW.getTime() + 24 * 3600_000), fetch: f, avKey: 'k', log: () => {} })
    expect(avCalls).toBe(first * 2)
  })
})
