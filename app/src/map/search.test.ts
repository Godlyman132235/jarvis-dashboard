// Map search: Photon parsing (good / malformed / markup), fallback order, Perth, debounce + cache.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import small from '../../../jobs/gazetteer.json'
import big from '../../../jobs/gazetteer-search.json'
import perth from './fixtures/photon-perth.json'
import { cleanText, createPlaceSearch, parsePhoton, photonUrl, queryKey, searchLocal, zoomFor, type Fetcher, type SearchPlace } from './search'

const feat = (props: Record<string, unknown>, coordinates: unknown = [115.86, -31.95]) => ({ type: 'Feature', properties: props, geometry: { type: 'Point', coordinates } })
const smallPlaces = small.places as SearchPlace[]
const bigPlaces = big.places as SearchPlace[]

describe('parsePhoton', () => {
  it('reads the real Perth answer: name, state/country, kind, bbox', () => {
    const hits = parsePhoton(perth)
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.length).toBeLessThanOrEqual(6)
    expect(hits[0]).toMatchObject({ name: 'Perth', detail: 'Western Australia, Australia', kind: 'city', source: 'photon' })
    expect(hits[0].lat).toBeCloseTo(-31.96, 1)
    expect(hits[0].lon).toBeCloseTo(115.86, 1)
    const withBox = hits.find((h) => h.bbox)
    expect(withBox?.bbox?.[0]).toBeLessThan(withBox!.bbox![2]) // [west, south, east, north]
    expect(withBox?.bbox?.[1]).toBeLessThan(withBox!.bbox![3])
  })
  it('turns Photon extent [minLon, maxLat, maxLon, minLat] into [w, s, e, n]', () => {
    const [h] = parsePhoton({ features: [feat({ name: 'X', osm_key: 'place', osm_value: 'state', extent: [10, 20, 30, 5] })] })
    expect(h.bbox).toEqual([10, 5, 30, 20])
  })
  it('skips malformed features and survives garbage', () => {
    for (const bad of [null, undefined, 'x', 42, {}, { features: 'no' }, { features: [null, 1, 'a', {}] }]) expect(parsePhoton(bad)).toEqual([])
    const hits = parsePhoton({
      features: [
        feat({ name: 'NoCoords' }, null),
        feat({ name: 'BadLat' }, [10, 123]),
        feat({ name: 'BadLon' }, [200, 10]),
        feat({ name: 'StringNums' }, ['10', '20']),
        feat({ name: 'NaN' }, [NaN, 1]),
        feat({ name: '' }),
        feat({ name: 42 }),
        feat({ name: 'Good', extent: [50, 10, 40, 20] }, [1, 2]), // reversed extent is dropped, the point stays
      ],
    })
    expect(hits.map((h) => h.name)).toEqual(['Good'])
    expect(hits[0].bbox).toBeUndefined()
  })
  it('strips markup and control characters; caps length', () => {
    const [h] = parsePhoton({ features: [feat({ name: '<img src=x onerror=alert(1)>Paris<script>x</script>', state: '<b>Île</b>-de-France\u0000', country: 'France', osm_key: 'place', osm_value: 'city' })] })
    expect(h.name).not.toMatch(/[<>]/)
    expect(h.name).toContain('Paris')
    expect(h.detail).toBe('Île-de-France, France')
    expect(cleanText('a'.repeat(500)).length).toBe(80)
    expect(cleanText({})).toBe('')
  })
  it('never returns more than 6 and drops duplicates', () => {
    const many = Array.from({ length: 20 }, (_, i) => feat({ name: `Town${i}`, osm_type: 'N', osm_id: i }, [i, i]))
    expect(parsePhoton({ features: many })).toHaveLength(6)
    expect(parsePhoton({ features: [many[0], many[0]] })).toHaveLength(1)
  })
})

describe('urls and keys', () => {
  it('builds the Photon request: limit 6, English, encoded query', () => {
    const u = new URL(photonUrl('  São Paulo & co  '))
    expect(u.origin + u.pathname).toBe('https://photon.komoot.io/api/')
    expect(u.searchParams.get('q')).toBe('São Paulo & co')
    expect(u.searchParams.get('limit')).toBe('6')
    expect(u.searchParams.get('lang')).toBe('en')
  })
  it('cache key ignores case and spacing', () => {
    expect(queryKey('  PERTH   Australia ')).toBe('perth australia')
  })
  it('zoom by kind, wider for countries and states', () => {
    expect(zoomFor('country')).toBeLessThan(zoomFor('state'))
    expect(zoomFor('state')).toBeLessThan(zoomFor('city'))
    expect(zoomFor('whatever')).toBeGreaterThan(5)
  })
})

describe('built-in search', () => {
  it('the 110m list misses Perth; the 1:10m list finds it (Western Australia)', () => {
    expect(searchLocal('perth', smallPlaces).filter((h) => h.name === 'Perth')).toHaveLength(0)
    const hits = searchLocal('Perth', bigPlaces)
    expect(hits[0]).toMatchObject({ name: 'Perth', detail: 'Western Australia, Australia', kind: 'city', source: 'built-in' })
    expect(hits.some((h) => h.detail.includes('Scotland') || h.detail.includes('Perthshire'))).toBe(true)
  })
  it('countries rank first, results are capped at 6, chokepoints are straits', () => {
    expect(searchLocal('ind', bigPlaces)[0].name).toBe('India')
    expect(searchLocal('a', bigPlaces)).toEqual([]) // needs 2 letters
    expect(searchLocal('sa', bigPlaces).length).toBeLessThanOrEqual(6)
    expect(searchLocal('hormuz', bigPlaces)[0]).toMatchObject({ kind: 'strait' })
  })
  it('the built-in file stays small', () => {
    expect(JSON.stringify(big).length).toBeLessThan(1_500_000)
  })
})

describe('placeSearch: gazetteer first, Photon on a miss', () => {
  const okFetch = (body: unknown = perth) => vi.fn<Fetcher>(async () => ({ ok: true, json: async () => body }))
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('a gazetteer hit never touches the network', async () => {
    const fetcher = okFetch()
    const s = createPlaceSearch({ local: (q) => searchLocal(q, bigPlaces), fetcher })
    const r = await s.search('Tokyo')
    expect(r?.source).toBe('built-in')
    expect(r?.hits[0].name).toBe('Tokyo')
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('a miss asks Photon (after the 300 ms pause) and Perth resolves from the fixture', async () => {
    const fetcher = okFetch()
    const s = createPlaceSearch({ local: (q) => searchLocal(q, smallPlaces.filter((p) => p.t !== 'city')), fetcher })
    const p = s.search('Perth')
    await vi.advanceTimersByTimeAsync(299)
    expect(fetcher).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    const r = await p
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0][0]).toContain('https://photon.komoot.io/api/?q=Perth&limit=6&lang=en')
    expect(r).toMatchObject({ source: 'photon', offline: false })
    expect(r?.hits[0]).toMatchObject({ name: 'Perth', detail: 'Western Australia, Australia' })
  })
  it('typing fast sends one request for the last text only; the stale search resolves null', async () => {
    const fetcher = okFetch()
    const s = createPlaceSearch({ local: () => [], fetcher })
    const a = s.search('Per')
    await vi.advanceTimersByTimeAsync(100)
    const b = s.search('Pert')
    await vi.advanceTimersByTimeAsync(100)
    const c = s.search('Perth')
    await vi.advanceTimersByTimeAsync(300)
    expect(await a).toBeNull()
    expect(await b).toBeNull()
    expect((await c)?.hits.length).toBeGreaterThan(0)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0][0]).toContain('q=Perth')
  })
  it('aborts the request in flight when a newer search starts', async () => {
    let signal: AbortSignal | undefined
    const fetcher: Fetcher = (_u, init) => new Promise((_res, rej) => { signal = init.signal; init.signal.addEventListener('abort', () => rej(new Error('aborted'))) })
    const s = createPlaceSearch({ local: () => [], fetcher, debounceMs: 0 })
    const first = s.search('Perth')
    await vi.advanceTimersByTimeAsync(0)
    s.cancel()
    expect(signal?.aborted).toBe(true)
    expect(await first).toBeNull()
  })
  it('caches by normalised query', async () => {
    const fetcher = okFetch()
    const s = createPlaceSearch({ local: () => [], fetcher })
    const a = s.search('Perth'); await vi.advanceTimersByTimeAsync(300); await a
    const b = s.search('  PERTH '); await vi.advanceTimersByTimeAsync(300)
    expect((await b)?.hits.length).toBeGreaterThan(0)
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it('a failed request says offline, shows nothing made up, and is not cached', async () => {
    const fetcher = vi.fn<Fetcher>().mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ ok: false, json: async () => ({}) }).mockResolvedValue({ ok: true, json: async () => perth })
    const s = createPlaceSearch({ local: () => [], fetcher })
    const a = s.search('Perth'); await vi.advanceTimersByTimeAsync(300)
    expect(await a).toEqual({ hits: [], source: 'none', offline: true })
    const b = s.search('Perth'); await vi.advanceTimersByTimeAsync(300)
    expect((await b)?.offline).toBe(true) // HTTP error
    const c = s.search('Perth'); await vi.advanceTimersByTimeAsync(300)
    expect((await c)?.offline).toBe(false)
    expect(fetcher).toHaveBeenCalledTimes(3)
  })
  it('two letters never reach the network', async () => {
    const fetcher = okFetch()
    const s = createPlaceSearch({ local: () => [], fetcher })
    const p = s.search('zz'); await vi.advanceTimersByTimeAsync(300)
    expect(await p).toEqual({ hits: [], source: 'none', offline: false })
    expect(fetcher).not.toHaveBeenCalled()
  })
})
