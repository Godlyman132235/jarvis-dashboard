// Map job, conflicts step (Part 4 review fixes): the GDELT cursor is saved with the war state, and
// only a missing file (404) is skipped; any other failure stops so no 15-minute window is lost.
import { readFileSync } from 'node:fs'
import { deflateRawSync } from 'node:zlib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { runMap } from '../../jobs/map'
import type { DataClient } from '../src/github'

const TSV = readFileSync(new URL('../../app/src/map/fixtures/gdelt-wars.tsv', import.meta.url), 'utf8')
function zip(text: string): Buffer {
  const name = Buffer.from('x.export.CSV')
  const body = deflateRawSync(Buffer.from(text))
  const h = Buffer.alloc(30)
  h.writeUInt32LE(0x04034b50, 0)
  h.writeUInt16LE(8, 8)
  h.writeUInt32LE(body.length, 18)
  h.writeUInt16LE(name.length, 26)
  return Buffer.concat([h, name, body])
}

/** In-memory jarvis-data. */
function store(files: Record<string, unknown> = {}) {
  const f: Record<string, string> = Object.fromEntries(Object.entries(files).map(([k, v]) => [k, JSON.stringify(v)]))
  const client = {
    readJson: async (p: string) => ({ data: p in f ? JSON.parse(f[p]) : null, sha: null }),
    writeText: async (p: string, t: string) => void (f[p] = t),
    rewrite: async (p: string, make: (cur: string | null) => string | null) => {
      const next = make(f[p] ?? null)
      if (next !== null) f[p] = next
      return next !== null
    },
  }
  return { client: client as unknown as DataClient, json: (p: string) => (p in f ? JSON.parse(f[p]) : null) }
}

const NOW = new Date('2026-11-28T15:00:00Z')
const LAST = '20261128150000'
/** GDELT stub: `status(stamp)` per 15-minute file (200 = the fixture). */
function gdelt(status: (stamp: string) => number) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('lastupdate.txt')) return new Response(`1 2 http://data.gdeltproject.org/gdeltv2/${LAST}.export.CSV.zip\n`)
    const st = /(\d{14})\.export/.exec(url)?.[1]
    if (st) {
      asked.push(st)
      const s = status(st)
      return s === 200 ? new Response(zip(TSV)) : new Response('', { status: s })
    }
    return new Response('{}', { status: 404 })
  })
  return asked
}
afterEach(() => vi.unstubAllGlobals())
const run = (c: DataClient) => runMap(c, { now: NOW, only: ['conflicts'], log: () => {} })

describe('map job: GDELT cursor and failures', () => {
  it('reads from the war state’s own cursor, not an older one in meta.json (a crash after the conflicts step)', async () => {
    const s = store({
      'map/meta.json': { layers: {}, gdeltCursor: '20261128100000' }, // meta written last, so it can lag behind
      'map/wars-state.json': { v: 1, b: {}, last: {}, first: {}, cursor: '20261128140000' },
      'map/gdelt-cells.json': {},
    })
    const asked = gdelt(() => 200)
    await run(s.client)
    expect(asked).toEqual(['20261128141500', '20261128143000', '20261128144500', '20261128150000'])
    expect(s.json('map/wars-state.json').cursor).toBe(LAST)
    expect(s.json('map/meta.json').gdeltCursor).toBe(LAST)
  })

  it('skips a missing file (404) but stops at a server error, leaving the cursor before it', async () => {
    const s = store({ 'map/meta.json': { layers: {} }, 'map/wars-state.json': { v: 1, b: {}, last: {}, first: {}, cursor: '20261128140000' }, 'map/gdelt-cells.json': {} })
    gdelt((st) => (st === '20261128141500' ? 404 : st === '20261128144500' ? 503 : 200))
    await run(s.client)
    expect(s.json('map/wars-state.json').cursor).toBe('20261128143000') // 14:15 skipped, 14:30 read, 14:45 failed → retried next run
  })
})

describe('map job: kept weekly layers', () => {
  it('re-rates a kept layer and caps it again (2,200 old bases → the 2,000 most important, all rated)', async () => {
    const base = (i: number) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [-170 + (i % 340), -60 + ((i * 7) % 120)] },
      properties: { layer: 'bases', kind: 'airbase', id: `wd:Q${i}`, title: `Base ${i}`, place: 'Somewhere', time: NOW.toISOString(), severity: 1, source: 'Wikidata (CC0)', sourceUrl: null, asOf: NOW.toISOString() },
    })
    const s = store({
      'map/meta.json': { layers: { bases: { asOf: NOW.toISOString(), ok: true, built: '2026-11-27', count: 2200, source: 'Wikidata', licence: 'CC0', limits: '' } } },
      'map/layers/bases.geojson': { type: 'FeatureCollection', features: Array.from({ length: 2200 }, (_, i) => base(i)) },
      'map/layers/conflicts.geojson': { type: 'FeatureCollection', features: [] },
    })
    gdelt(() => 404)
    await runMap(s.client, { now: NOW, only: ['bases'], log: () => {} })
    const f = s.json('map/layers/bases.geojson').features
    expect(f).toHaveLength(2000)
    expect(s.json('map/meta.json').layers.bases.count).toBe(2000)
    expect(f.every((x: { properties: { importance?: number } }) => x.properties.importance! >= 1)).toBe(true)
  })
})

describe('map job: economic news dots', () => {
  const art = (headline: string) => ({ outlet: 'x', url: 'https://x.example/1', time: '2026-11-28T14:00:00Z', headline })
  const story = (id: string, headline: string, geo: unknown) => ({ id, title: headline, section: 'finance', regions: ['US'], topic: 'economy', articles: [art(headline)], badges: ['Single-source'], tickers: [], first: '2026-11-28T14:00:00Z', last: '2026-11-28T14:00:00Z', score: 1, geo })
  const FL = { lat: 28.1, lon: -81.6, name: 'Florida', precision: 'state', iso2: 'US', by: 'words', why: 'named in the headline' }

  it('only stories about the economy with a place get a dot, which says where and why', async () => {
    const s = store({ 'news/stories.json': [story('a', 'Florida unemployment rises', FL), story('b', 'House gets a makeover', FL), story('c', 'Inflation slows', null)] })
    await runMap(s.client, { now: NOW, only: ['economic'], log: () => {} })
    const pins = s.json('map/layers/economic.geojson').features
    expect(pins).toHaveLength(1)
    expect(pins[0].properties).toMatchObject({ title: 'Florida unemployment rises', place: 'Florida, United States', iso2: 'US', detail: 'about jobs and growth · placed by: named in the headline' })
    expect(pins[0].geometry.coordinates).toEqual([-81.6, 28.1])
  })

  it('the news job’s refresh leaves every other layer’s entry and the GDELT cursor alone', async () => {
    const other = { asOf: '2026-11-28T10:00:00Z', ok: true, count: 5, source: 'USGS', licence: 'public domain' }
    const s = store({ 'map/meta.json': { gdeltCursor: '20261128100000', layers: { natural: other } }, 'news/stories.json': [story('a', 'Florida unemployment rises', FL)] })
    await runMap(s.client, { now: NOW, only: ['economic'], log: () => {} })
    const meta = s.json('map/meta.json')
    expect(meta.gdeltCursor).toBe('20261128100000')
    expect(meta.layers.natural).toEqual(other)
    expect(meta.layers.economic).toMatchObject({ ok: true, count: 1 })
  })
})
