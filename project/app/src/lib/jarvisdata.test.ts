// Once Sync has a token, news and the map are read from the jobs' files in jarvis-data (the same
// code runs on the website and inside the Mac app). Without a token nothing is read from GitHub.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const files: Record<string, unknown> = {}
let token = ''
const readFile = vi.fn(async (path: string) => ({ data: (files[path] as never) ?? null, sha: null }))
vi.mock('./sync', () => ({ getToken: () => token, readFile: (p: string) => readFile(p) }))

const mem = new Map<string, string>()
beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) })
  vi.stubGlobal('fetch', vi.fn(async () => new Response('not here', { status: 404 })))
  readFile.mockClear()
  for (const k of Object.keys(files)) delete files[k]
})
afterEach(() => vi.unstubAllGlobals())

const story = { id: 's1', title: 'A story', articles: [], section: 'world', updated: '2026-11-27T04:00:00Z' }
const outlet = { id: 'abc', name: 'ABC News', country: 'AU' }

describe('reading jarvis-data after Sync is connected', () => {
  it('news: reads stories, outlets, meta and summaries; no live fallback needed', async () => {
    token = 'github_pat_test'
    files['news/stories.json'] = [story]
    files['news/outlets.json'] = [outlet]
    files['news/meta.json'] = { built: new Date().toISOString(), feeds: {} }
    const { refreshNews } = await import('../news/data')
    await refreshNews()
    const asked = readFile.mock.calls.map((c) => c[0])
    expect(asked).toEqual(expect.arrayContaining(['news/stories.json', 'news/outlets.json', 'news/meta.json']))
    expect(asked.some((p) => /^news\/summaries\/\d{4}-\d{2}-\d{2}\.json$/.test(p))).toBe(true)
    expect(fetch).not.toHaveBeenCalledWith('/api/news', expect.anything())
  })

  it('map: reads meta, then each layer it lists', async () => {
    token = 'github_pat_test'
    files['map/meta.json'] = { layers: { natural: { updated: new Date().toISOString(), count: 1, source: 'USGS' } } }
    files['map/layers/natural.geojson'] = { type: 'FeatureCollection', features: [] }
    const { loadMap } = await import('../map/data')
    await loadMap()
    const asked = readFile.mock.calls.map((c) => c[0])
    expect(asked[0]).toBe('map/meta.json')
    expect(asked).toContain('map/layers/natural.geojson')
    expect(fetch).not.toHaveBeenCalledWith('/api/map/dev', expect.anything())
  })

  it('without a token nothing is read from GitHub', async () => {
    token = ''
    vi.resetModules()
    const { refreshNews } = await import('../news/data')
    const { loadMap } = await import('../map/data')
    await refreshNews()
    await loadMap()
    expect(readFile).not.toHaveBeenCalled()
  })
})
