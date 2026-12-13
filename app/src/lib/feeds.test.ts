// Shared feeds: Jarvis reads jarvis-data with its Sync token; Dashboard asks its own site's /api/feeds.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appNameOf, featuresOf } from '../editionCore'

const readFile = vi.fn(async (_path: string) => ({ data: { from: 'jarvis-data' }, sha: 'x' }))
let token = ''
vi.mock('./sync', () => ({ getToken: () => token, readFile: (p: string) => readFile(p) }))

afterEach(() => {
  vi.doUnmock('../edition')
  vi.resetModules()
  vi.unstubAllGlobals()
  readFile.mockClear()
  token = ''
})

function asDashboard() {
  vi.doMock('../edition', () => ({ EDITION: 'dashboard', IS_JARVIS: false, APP_NAME: appNameOf('dashboard'), FEATURES: featuresOf('dashboard') }))
}

describe('Jarvis', () => {
  it('reads jarvis-data with the Sync token and never calls /api/feeds', async () => {
    const f = vi.fn()
    vi.stubGlobal('fetch', f)
    const { feedsReady, readFeed, feedMissing } = await import('./feeds')
    expect(feedsReady()).toBe(false)
    expect(feedMissing('news')).toBe('connect jarvis-data in Settings → Sync')
    token = 'github_pat_x'
    expect(feedsReady()).toBe(true)
    expect(await readFeed('news/stories.json')).toMatchObject({ data: { from: 'jarvis-data' } })
    expect(readFile).toHaveBeenCalledWith('news/stories.json')
    expect(f).not.toHaveBeenCalled()
    expect(feedMissing('news')).toBe('the news job has not run yet')
  })
})

describe('Dashboard', () => {
  it('needs no token and asks its own site, never GitHub', async () => {
    asDashboard()
    const f = vi.fn(async () => new Response('[{"id":"s1"}]', { status: 200 }))
    vi.stubGlobal('fetch', f)
    const { feedsReady, readFeed } = await import('./feeds')
    expect(feedsReady()).toBe(true)
    expect(await readFeed('map/layers/natural.geojson')).toEqual({ data: [{ id: 's1' }] })
    expect(f).toHaveBeenCalledWith('/api/feeds?path=map%2Flayers%2Fnatural.geojson', expect.objectContaining({ credentials: 'same-origin' }))
    expect(readFile).not.toHaveBeenCalled()
  })
  it('treats "not written yet" as no data and other problems as a plain error', async () => {
    asDashboard()
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"not written yet"}', { status: 404 })))
    const { readFeed, feedMissing } = await import('./feeds')
    expect(await readFeed('news/meta.json')).toEqual({ data: null })
    expect(feedMissing('news')).toBe('the news feed has nothing yet; try again later')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":"the feed token was refused (it may have expired)"}', { status: 502 })))
    await expect(readFeed('news/meta.json')).rejects.toThrow('the shared feed is unavailable: the feed token was refused (it may have expired)')
  })
  it('news skips Claude’s summaries', async () => {
    asDashboard()
    const asked: string[] = []
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal('fetch', vi.fn(async (u: string) => {
      asked.push(u)
      const p = decodeURIComponent(u.split('path=')[1] ?? '')
      const body = p === 'news/stories.json' ? [{ id: 's1', title: 'A', articles: [], section: 'world', updated: new Date().toISOString() }]
        : p === 'news/outlets.json' ? [{ id: 'abc', name: 'ABC News', country: 'AU' }]
        : p === 'news/meta.json' ? { built: new Date().toISOString(), feeds: {} } : null
      return body ? new Response(JSON.stringify(body)) : new Response('{}', { status: 404 })
    }))
    const { refreshNews } = await import('../news/data')
    await refreshNews()
    expect(asked.some((u) => u.includes('summaries'))).toBe(false)
    expect(asked.filter((u) => u.startsWith('/api/feeds')).length).toBe(3)
    expect(readFile).not.toHaveBeenCalled()
  })
})

describe('Dashboard re-tags stories from its own holdings and watchlist', () => {
  it('finds his tickers in the headlines, and none when his lists are empty', async () => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    const { ownTickers } = await import('../news/data')
    const story = (headline: string) => ({ id: headline, title: headline, section: 'finance' as const, regions: [], topic: 'economy' as const, articles: [{ outlet: 'abc', url: 'https://x', time: '2026-12-13T00:00:00Z', headline }], badges: [], tickers: [], first: '', last: '', score: 1 })
    const stories = [story('Nvidia beats estimates'), story('BHP digs deeper'), story('Rain in Perth')]
    const mine = { watch: [{ ticker: 'NVDA', name: 'NVIDIA Corporation' }], lots: [{ ticker: 'BHP.AX' }] } as never
    expect(ownTickers(stories, mine).map((s) => s.tickers)).toEqual([['NVDA'], [], []])
    const withName = { watch: [{ ticker: 'NVDA', name: 'NVIDIA Corporation' }, { ticker: 'BHP.AX', name: 'BHP Group' }], lots: [] } as never
    expect(ownTickers(stories, withName).map((s) => s.tickers)).toEqual([['NVDA'], ['BHP.AX'], []])
    expect(ownTickers(stories, { watch: [], lots: [] } as never).every((s) => s.tickers.length === 0)).toBe(true)
  })
})
