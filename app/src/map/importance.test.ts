// Importance 1–5 for every layer (Part 4b): real recorded samples + made-up dots with known answers.
import { describe, expect, it } from 'vitest'
import adsb from './fixtures/adsb.json'
import eonet from './fixtures/eonet.json'
import gdacs from './fixtures/gdacs.json'
import ioda from './fixtures/ioda.json'
import nws from './fixtures/nws.json'
import usgs from './fixtures/usgs.json'
import gaz from '../../../jobs/gazetteer.json'
import { fromAdsb, fromEonet, fromGdacs, fromIoda, fromNws, fromUsgs, type Pin, type PinProps, type Place } from './core'
import { rate, rateAll, rateCtx } from './importance'

const NOW = new Date('2026-11-29T12:00:00Z')
const places = gaz.places as Place[]
const ctx = rateCtx(places, NOW)
const pin = (at: [number, number], p: Partial<PinProps>): Pin => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: at },
  properties: { layer: 'natural', id: 'x', title: 't', place: '', time: NOW.toISOString(), severity: 0, source: 's', sourceUrl: null, asOf: NOW.toISOString(), ...p },
})
const old = new Date(NOW.getTime() - 3 * 86400_000).toISOString()
const warAt = (at: [number, number]) => rateCtx(places, NOW, [pin(at, { layer: 'conflicts' })])

describe('every real sample gets a rating with its reason', () => {
  const all = [
    ...fromUsgs(usgs, NOW.toISOString()), ...fromGdacs(gdacs, NOW.toISOString()), ...fromEonet(eonet, NOW.toISOString()),
    ...fromNws(nws, NOW.toISOString(), () => [-80, 38]), ...fromIoda(ioda, NOW.toISOString(), () => [0, 0]), ...fromAdsb(adsb, NOW.toISOString()),
  ]
  it.each(all.map((p) => [p.properties.layer, p.properties.id, p] as const))('%s %s', (_l, _id, p) => {
    const r = rate(p, ctx)
    expect([1, 2, 3, 4, 5]).toContain(r.importance)
    expect(r.why).toMatch(/^(people|economy|other|ranked)/)
    expect(r.why.length).toBeLessThanOrEqual(300)
  })
  it('rateAll keeps the dot and adds importance + why', () => {
    const [x] = rateAll(fromUsgs(usgs, NOW.toISOString()).slice(0, 1), ctx)
    expect(x.properties).toMatchObject({ layer: 'natural', kind: 'quake', importance: expect.any(Number), why: expect.stringContaining('people:') })
  })
})

describe('natural and weather', () => {
  it('M6.5 near Tokyo, PAGER orange, today → 5 (people, big economy, severe, recent)', () => {
    const r = rate(pin([139.9, 35.4], { kind: 'quake', severity: 2, detail: 'depth 30 km · PAGER alert orange' }), ctx)
    expect(r.importance).toBe(5)
    expect(r.why).toMatch(/people: USGS PAGER orange, Tokyo \(36M\) \d+ km away; economy: Japan is economy #3; other: source level 2\/3, last 24 h/)
  })
  it('M7.0 in the open Pacific, 3 days old → 3, and says the country is not known', () => {
    const r = rate(pin([-150, -30], { kind: 'quake', severity: 3, time: old }), ctx)
    expect(r.importance).toBe(3)
    expect(r.why).toContain('no big city within 150 km')
    expect(r.why).toContain('[NO DATA: country not known]')
  })
  it('a storm near a chokepoint adds trade exposure', () => {
    const r = rate(pin([56.3, 26.5], { layer: 'weather', kind: 'storm', severity: 1, time: old }), ctx)
    expect(r.why).toContain('Strait of Hormuz')
  })
  it('a small quake near a big city stays small: PAGER green wins over the city (M5.0 near Los Angeles, 29 Nov run)', () => {
    const r = rate(pin([-118.3, 33.9], { kind: 'quake', severity: 1, time: old, detail: 'depth 10 km · PAGER alert green' }), ctx)
    expect(r.importance).toBe(3)
    expect(r.why).toMatch(/^people: USGS PAGER green, Los Angeles/)
  })
  it('an alert far from any city of 1M+ gets no economy points', () => {
    const r = rate(pin([-110, 47], { layer: 'weather', kind: 'alert', severity: 2, iso2: 'US' }), ctx)
    expect(r.why).toContain('economy: no city of 1M+ within 100 km')
    expect(r.importance).toBe(3)
  })
  it('a tsunami flag adds to people', () => {
    const a = rate(pin([-150, -30], { kind: 'quake', severity: 2, time: old }), ctx)
    const b = rate(pin([-150, -30], { kind: 'quake', severity: 2, time: old, detail: 'tsunami flag set' }), ctx)
    expect(b.why).toContain('tsunami flag')
    expect(b.importance).toBeGreaterThanOrEqual(a.importance)
  })
})

describe('outages', () => {
  it('a severe outage in India → 5 (1.4B people, economy #5)', () => {
    const r = rate(pin([78, 21], { layer: 'outages', iso2: 'IN', severity: 2 }), ctx)
    expect(r.importance).toBe(5)
    expect(r.why).toMatch(/India has 1366M people; economy: India is economy #5/)
  })
  it('an unknown country says [NO DATA] and scores low', () => {
    const r = rate(pin([0, 0], { layer: 'outages', iso2: 'ZZ', severity: 0, time: old }), ctx)
    expect(r.importance).toBe(1)
    expect(r.why).toContain('[NO DATA: country population not known]')
  })
})

describe('wars, hotspots, aircraft, bases, plants', () => {
  it('a busy war dot near the Suez Canal → 5', () => {
    const r = rate(pin([34.45, 31.5], { layer: 'conflicts', severity: 3, w: { d1: 60, d2: 90, d7: 300 } }), ctx)
    expect(r.importance).toBe(5)
    expect(r.why).toMatch(/people: 60 combat reports in 24 h.*economy: Suez Canal \d+ km away/)
  })
  it('hotspots follow their rank', () => {
    expect([1, 3, 6, 10].map((n) => rate(pin([0, 0], { layer: 'hotspots', title: `#${n} X: activity score 5` }), ctx).importance)).toEqual([5, 4, 3, 2])
  })
  it('an aircraft flying near a current war → 3; one parked far from any war → 1', () => {
    expect(rate(pin([31, 50.5], { layer: 'military', detail: '20,000 ft · 400 kt' }), warAt([30.5, 50.4]))).toMatchObject({ importance: 3, why: expect.stringContaining('current war combat reports') })
    expect(rate(pin([-100, 40], { layer: 'military', detail: 'on ground' }), warAt([30.5, 50.4])).importance).toBe(1)
  })
  it('an air base → 2; next to a war → higher', () => {
    expect(rate(pin([-100, 40], { layer: 'bases', severity: 1 }), ctx).importance).toBe(2)
    expect(rate(pin([34.5, 31.4], { layer: 'bases', severity: 1 }), warAt([34.45, 31.5])).importance).toBe(3)
  })
  it('an operating nuclear plant near a war counts the war', () => {
    const r = rate(pin([34.58, 47.51], { layer: 'nuclear', kind: 'power plant', severity: 1 }), warAt([35, 47.8]))
    expect(r.importance).toBeGreaterThanOrEqual(3)
    expect(r.why).toContain('operating plant, current war combat reports')
  })
})

describe('sanctions, chokepoints, economic news', () => {
  it('heavy US sanctions on Russia (economy #11) → 3', () => {
    const r = rate(pin([100, 60], { layer: 'sanctions', iso2: 'RU', severity: 3, value: 4000 }), ctx)
    expect(r.importance).toBe(3)
    expect(r.why).toContain('Russia is economy #11')
  })
  it('a chokepoint is always economic; traffic down and a war nearby push it to 5', () => {
    expect(rate(pin([56.25, 26.57], { layer: 'waterways', severity: 0, value: 80, time: old }), ctx).importance).toBe(3)
    expect(rate(pin([56.25, 26.57], { layer: 'waterways', severity: 2, value: 40, time: old }), warAt([56, 27])).importance).toBe(5)
  })
  it('a story about a ticker on your list counts as economy', () => {
    expect(rate(pin([121, 23.5], { layer: 'economic', place: 'Taiwan', value: 12, detail: 'tickers TSM NVDA' }), ctx)).toMatchObject({ importance: 5, why: expect.stringContaining('about TSM, NVDA (your list)') })
    expect(rate(pin([0, 0], { layer: 'economic', place: 'Atlantis', value: 1, time: old }), ctx).importance).toBe(1)
  })
  it('a trade story that names tickers on your list is still read as those tickers', () => {
    expect(rate(pin([121, 23.5], { layer: 'economic', place: 'Taiwan', value: 12, detail: 'about trade · tickers TSM NVDA' }), ctx).why).toContain('about TSM, NVDA (your list)')
  })
})
