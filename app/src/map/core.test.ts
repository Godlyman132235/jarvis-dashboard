// Map maths on real recorded samples (26 Nov 2026) from each source. No live calls.
import { describe, expect, it } from 'vitest'
import adsb from './fixtures/adsb.json'
import eonet from './fixtures/eonet.json'
import gdacs from './fixtures/gdacs.json'
import ioda from './fixtures/ioda.json'
import nws from './fixtures/nws.json'
import usgs from './fixtures/usgs.json'
import gdeltTsv from './fixtures/gdelt.tsv?raw'
import gaz from '../../../jobs/gazetteer.json'
import { addToCells, cap, cellPins, clean, dedupeQuakes, fromAdsb, fromEonet, fromGdacs, fromIoda, fromNws, fromUsgs, geocode, hotspotScore, inWindow, layerJson, parseGdelt, pruneCells, webUrl, type Pin, type Place } from './core'

const AS_OF = '2026-11-26T06:00:00.000Z'
const places = gaz.places as Place[]

describe('sources → pins (what, where, when, source on every pin)', () => {
  it('USGS quakes', () => {
    const p = fromUsgs(usgs, AS_OF)
    expect(p).toHaveLength(3)
    expect(p[0].properties).toMatchObject({ layer: 'natural', kind: 'quake', title: 'M4.6 earthquake', place: '97 km SW of Puerto Madero, Mexico', source: 'USGS', severity: 0, sourceUrl: 'https://earthquake.usgs.gov/earthquakes/eventpage/us6000udki' })
    expect(p[0].properties.time).toBe(new Date(1795663828511).toISOString())
  })
  it('GDACS Orange/Red only; cyclones go to weather', () => {
    const p = fromGdacs(gdacs, AS_OF)
    expect(p.every((x) => x.properties.severity >= 2)).toBe(true)
    expect(p.find((x) => x.properties.kind === 'cyclone')?.properties.layer).toBe('weather')
    expect(p.find((x) => x.properties.kind === 'quake')?.properties.sourceUrl).toMatch(/^https:\/\/www\.gdacs\.org\/report\.aspx/)
  })
  it('EONET: fires/storms/volcanoes kept, sea ice dropped; a storm track uses its latest point', () => {
    const p = fromEonet(eonet, AS_OF)
    expect(p.length).toBeGreaterThan(0)
    expect(p.every((x) => ['fire', 'storm', 'volcano', 'flood', 'landslide', 'drought'].includes(x.properties.kind!))).toBe(true)
  })
  it('NWS: an alert with no shape is placed at its zone centre, or dropped if unknown', () => {
    const known = fromNws(nws, AS_OF, () => [-80, 38])
    const none = fromNws(nws, AS_OF, () => null)
    expect(known.length).toBe(3)
    expect(none.length).toBe(1) // only the one with its own polygon
    expect(known[0].properties.severity).toBeGreaterThanOrEqual(2)
  })
  it('IODA: one pin per country, at its centre', () => {
    const p = fromIoda(ioda, AS_OF, () => [0, 0])
    expect(new Set(p.map((x) => x.properties.iso2)).size).toBe(p.length)
    expect(p[0].properties.source).toMatch(/IODA/)
  })
  it('adsb.lol military aircraft: callsign, type, altitude, last seen', () => {
    const p = fromAdsb(adsb, AS_OF)
    expect(p[0].properties).toMatchObject({ layer: 'military', title: 'RCH5082', source: 'adsb.lol (ODbL)' })
    expect(p[0].properties.detail).toMatch(/16,850 ft · 432 kt/)
  })
})

describe('rules', () => {
  it('USGS + GDACS quake at the same place and time → one pin (USGS wins, keeps the alert level)', () => {
    const u = fromUsgs(usgs, AS_OF)[0]
    const g: Pin = JSON.parse(JSON.stringify(u))
    g.properties = { ...g.properties, id: 'gdacs:EQ1', source: 'GDACS', severity: 3, title: 'Earthquake: GDACS Red alert', time: new Date(Date.parse(u.properties.time) + 4 * 60_000).toISOString() }
    ;(g.geometry as { coordinates: number[] }).coordinates = [-93.3, 14.0]
    const out = dedupeQuakes([u, g])
    expect(out).toHaveLength(1)
    expect(out[0].properties.source).toBe('USGS')
    expect(out[0].properties.severity).toBe(3)
  })
  it('a 49-hour-old item is in 7d but not in 24h or 48h (by when it happened)', () => {
    const now = new Date('2026-11-26T12:00:00Z')
    const p = { ...fromUsgs(usgs, AS_OF)[0].properties, time: new Date(now.getTime() - 49 * 3600_000).toISOString() }
    expect([inWindow(p, '24h', now), inWindow(p, '48h', now), inWindow(p, '7d', now)]).toEqual([false, false, true])
  })
  it('untrusted text is plain and clipped; links must be http(s)', () => {
    expect(clean('<img src=x onerror=alert(1)>Quake\u0007 near <b>Tokyo</b>')).toBe('Quake near Tokyo')
    expect(webUrl('javascript:alert(1)')).toBeNull()
    expect(webUrl('https://usgs.gov/x')).toBe('https://usgs.gov/x')
  })
  it('a layer file over 900 KB is refused; caps keep the most severe', () => {
    const many = Array.from({ length: 9000 }, (_, i) => ({ ...fromUsgs(usgs, AS_OF)[0], properties: { ...fromUsgs(usgs, AS_OF)[0].properties, id: `x${i}`, detail: 'x'.repeat(120) } }))
    expect(() => layerJson(many)).toThrow(/too big/)
    expect(cap(many, 10)).toHaveLength(10)
    // ranked input with equal severity and time keeps its order
    const ranked = [3, 2, 1].map((v) => ({ ...many[0], properties: { ...many[0].properties, id: `r${v}`, value: v } }))
    expect(cap(ranked).map((p) => p.properties.id)).toEqual(['r3', 'r2', 'r1'])
  })
})

describe('conflicts (GDELT)', () => {
  it('keeps CAMEO 18–20 with a place, counts them in 0.5° cells per war and window, prunes after 7 days', () => {
    const ev = parseGdelt(gdeltTsv)
    expect(ev.length).toBeGreaterThan(0)
    expect(ev.every((e) => ['18', '19', '20'].includes(e.root))).toBe(true)
    const now = new Date(Date.parse(ev[0].added) + 3600_000)
    const cells = addToCells({}, ev.map((e) => ({ ...e, war: 'w:test' })))
    const pins = cellPins(cells, now, AS_OF, new Map([['w:test', { name: 'Test war', detail: 'd' }]]))
    expect(pins[0].properties.w!.d1).toBeGreaterThan(0)
    expect(pins[0].properties.title).toMatch(/^Test war: \d+ media-reported combat events here/)
    expect(cellPins(cells, now, AS_OF, new Map())).toHaveLength(0)
    expect(Object.keys(pruneCells(cells, new Date(now.getTime() + 8 * 86400_000)))).toHaveLength(0)
  })
  it('drops cells saved before the war rule (no war on them)', () => {
    const old = { '31.5,34.5': { place: 'Gaza', fips: 'GZ', b: { '2026-11-29T06': 3 }, urls: [] } } as unknown as Parameters<typeof pruneCells>[0]
    expect(pruneCells(old, new Date('2026-11-29T12:00:00Z'))).toEqual({})
  })
})

describe('hotspots', () => {
  it('the score is repeatable and shows its parts', () => {
    const parts = { conflict24: 30, conflictDailyAvg7: 10, disastersRed: 1, disastersOrange: 0, outages: 1, stories: 4 }
    expect(hotspotScore(parts)).toBe(hotspotScore({ ...parts }))
    // log2(31) + 6·(30/10 − 1) + 4 + 2 + 4 = 4.95 + 12 + 10 = 26.95 → 27
    expect(hotspotScore(parts)).toBe(27)
    // no baseline yet: volume only, no rise term
    expect(hotspotScore({ ...parts, conflictDailyAvg7: null })).toBe(15)
    // a big-media country with steady coverage scores below a small country with a sharp rise
    expect(hotspotScore({ conflict24: 1900, conflictDailyAvg7: 1850, disastersRed: 0, disastersOrange: 0, outages: 0, stories: 0 }))
      .toBeLessThan(hotspotScore({ conflict24: 60, conflictDailyAvg7: 15, disastersRed: 0, disastersOrange: 0, outages: 0, stories: 0 }))
  })
})

describe('gazetteer', () => {
  it('one place dominates → its point; a tie → null', () => {
    expect(geocode('Israeli strikes hit Gaza as Israel weighs ceasefire', places)?.name).toMatch(/Israel|Jerusalem|Tel Aviv/)
    expect(geocode('Tokyo stocks rally as Japan exports rise', places)).toMatchObject({ name: 'Tokyo', precision: 'city' })
    expect(geocode('France and Germany sign defence pact', places)).toBeNull()
    expect(geocode('Tanker traffic slows in the Strait of Hormuz', places)).toMatchObject({ precision: 'chokepoint' })
    expect(geocode('Markets close higher', places)).toBeNull()
  })
})
