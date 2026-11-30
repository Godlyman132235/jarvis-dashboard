// Current-wars rule on real GDELT rows (28 Nov 2026) and on made-up counts for the cut-offs.
import { describe, expect, it } from 'vitest'
import { addToCells, cellPins, parseGdelt } from './core'
import tsv from './fixtures/gdelt-wars.tsv?raw'
import list from '../../../jobs/wars.json'
import { WAR_RULE, addToWarState, currentWars, emptyWarState, isCombat, outletOf, pruneWarState, warDetail, warKey, warStats, type WarList, type WarState } from './wars'

const WARS = list as WarList
const FIPS: Record<string, string[]> = { POL: ['PL'], RUS: ['RS'], UKR: ['UP'], USA: ['US'], CAN: ['CA'], IRN: ['IR'], ISR: ['IS'], PSE: ['GZ', 'WE'], KWT: ['KU'], FIN: ['FI'] }
const fipsOf = (c: string) => FIPS[c] ?? []
const nameOf = (c: string) => ({ POL: 'Poland', RUS: 'Russia', FIN: 'Finland' })[c] ?? c

describe('which war an event belongs to (real rows)', () => {
  const ev = parseGdelt(tsv)
  it('reads both actors and the full event code', () => {
    expect(ev).toHaveLength(8)
    expect(ev[0]).toMatchObject({ code: '195', a1: { c: 'UKR', t: '' }, a2: { c: 'RUS', t: '' }, fips: 'UP' })
  })
  it('combat only: air strikes and armed forces count; police, trade "fights" and assaults do not', () => {
    expect(ev.map(isCombat)).toEqual([true, false, false, true, true, false, true, true])
  })
  it('puts events in named wars, auto-detected pairs, or nothing', () => {
    expect(ev.map((e) => warKey(e, WARS.wars, fipsOf))).toEqual([
      'w:russia-ukraine', // Ukraine vs Russia, air strike in Ukraine
      null, // US police shooting
      null, // Canada vs US "fight" with no armed force
      'w:sudan', // Sudanese military in Sudan
      'd:POL-RUS', // Russian strike landing in Poland: not in a named theatre
      null, // assault (CAMEO 180)
      'w:middle-east', // Israel vs Palestine
      'w:middle-east', // Iran vs US, in Iran
    ])
  })
  it('a pair already covered by a named war is not auto-detected again (Iran vs US in the US)', () => {
    const e = { ...ev[7], fips: 'US' }
    expect(warKey(e, WARS.wars, fipsOf)).toBeNull()
  })
  it('a region or group code (EUR, AFR, MEA…) is never one side of an auto-detected war', () => {
    const swap = (a: { c: string; t: string }) => (a.c === 'POL' ? { ...a, c: 'EUR' } : a)
    expect(warKey({ ...ev[4], a1: swap(ev[4].a1), a2: swap(ev[4].a2) }, WARS.wars, fipsOf)).toBeNull()
  })
  it('a pair fighting outside both countries is left out', () => {
    expect(warKey({ ...ev[4], fips: 'FI' }, WARS.wars, fipsOf)).toBeNull()
  })
  it('cells keep only war events, and pins only for current wars', () => {
    const tagged = ev.flatMap((e) => {
      const war = warKey(e, WARS.wars, fipsOf)
      return war ? [{ ...e, war }] : []
    })
    const cells = addToCells({}, tagged)
    expect(Object.values(cells).every((c) => c.war)).toBe(true)
    const now = new Date('2026-11-28T18:00:00Z')
    const pins = cellPins(cells, now, now.toISOString(), new Map([['w:russia-ukraine', { name: 'Russo-Ukrainian war', detail: 'why' }]]))
    expect(pins).toHaveLength(1)
    expect(pins[0].properties.title).toMatch(/^Russo-Ukrainian war: 1 media-reported combat events here/)
    expect(pins[0].properties.detail).toBe('why')
  })
})

// made-up counts: war → day → events per day (one 6-hour bucket each), outlets numbered
const NOW = new Date('2026-11-29T12:00:00Z')
const dayIso = (d: number) => new Date(NOW.getTime() - d * 86400_000).toISOString().slice(0, 10)
function stateWith(wars: Record<string, { days: number[]; perDay: number; outlets: number }>): WarState {
  const s = emptyWarState()
  for (const [war, { days, perDay, outlets }] of Object.entries(wars)) {
    s.b[war] = {}
    for (const d of days) s.b[war][`${dayIso(d)}T06`] = { n: perDay, o: Array.from({ length: outlets }, (_, i) => `o${i}.com`) }
    s.last[war] = `${dayIso(Math.min(...days))}T06:30:00Z`
  }
  return s
}
const range = (n: number, from = 0) => Array.from({ length: n }, (_, i) => i + from)

describe('current wars (cut-offs)', () => {
  it('a named war shows with any day of fighting in the window', () => {
    const w = currentWars(stateWith({ 'w:congo': { days: [3], perDay: 2, outlets: 1 } }), WARS.wars, NOW, nameOf)
    expect(w.map((x) => [x.key, x.auto, x.name])).toEqual([['w:congo', false, 'Congolese conflicts (Kivu, M23, Ituri)']])
  })
  it('one event a day is a quiet day', () => {
    expect(currentWars(stateWith({ 'w:congo': { days: range(14), perDay: 1, outlets: 5 } }), WARS.wars, NOW, nameOf)).toHaveLength(0)
  })
  it(`an auto pair needs ${WAR_RULE.autoDays} days, ${WAR_RULE.autoOutlets} outlets and ${WAR_RULE.autoEvents} events`, () => {
    const ok = { days: range(10), perDay: 5, outlets: 30 }
    expect(currentWars(stateWith({ 'd:POL-RUS': ok }), WARS.wars, NOW, nameOf).map((x) => [x.name, x.auto])).toEqual([['Poland – Russia', true]])
    expect(currentWars(stateWith({ 'd:POL-RUS': { ...ok, days: range(9) } }), WARS.wars, NOW, nameOf)).toHaveLength(0)
    expect(currentWars(stateWith({ 'd:POL-RUS': { ...ok, outlets: 29 } }), WARS.wars, NOW, nameOf)).toHaveLength(0)
    expect(currentWars(stateWith({ 'd:POL-RUS': { ...ok, perDay: 4 } }), WARS.wars, NOW, nameOf)).toHaveLength(0)
  })
  it('once listed an auto pair stays while it has any day of fighting, and drops after 14 quiet days', () => {
    const s = stateWith({ 'd:FIN-RUS': { days: [13], perDay: 2, outlets: 1 } })
    s.first['d:FIN-RUS'] = '2026-11-10T00:00:00.000Z'
    expect(currentWars(s, WARS.wars, NOW, nameOf).map((x) => x.firstSeen)).toEqual(['2026-11-10T00:00:00.000Z'])
    const later = new Date(NOW.getTime() + 2 * 86400_000)
    const pruned = pruneWarState(s, later)
    expect(currentWars(pruned, WARS.wars, later, nameOf)).toHaveLength(0)
    expect(pruned.first['d:FIN-RUS']).toBeUndefined()
  })
  it('first seen is set when a war is first listed; a war taken off the list is ignored', () => {
    const s = stateWith({ 'w:sudan': { days: [0], perDay: 3, outlets: 2 }, 'w:gone': { days: [0], perDay: 9, outlets: 9 } })
    const w = currentWars(s, WARS.wars, NOW, nameOf)
    expect(w.map((x) => x.key)).toEqual(['w:sudan'])
    expect(s.first['w:sudan']).toBe(NOW.toISOString())
  })
  it('counts events, distinct outlets, days with fighting and the last 24 h', () => {
    const s = stateWith({ 'w:sudan': { days: [0, 1, 5], perDay: 3, outlets: 4 } })
    expect(warStats(s.b['w:sudan'], NOW)).toEqual({ events14: 9, events24: 3, outlets14: 4, activeDays: 3 })
  })
})

describe('state file', () => {
  it('keeps 14 days, caps outlets per bucket, remembers the latest event', () => {
    const e = parseGdelt(tsv)[0]
    const s = emptyWarState()
    const many = Array.from({ length: 60 }, (_, i) => ({ ...e, war: 'w:russia-ukraine', url: `https://n${i}.example.com/a` }))
    addToWarState(s, many)
    const slot = Object.values(s.b['w:russia-ukraine'])[0]
    expect(slot.n).toBe(60)
    expect(slot.o).toHaveLength(WAR_RULE.outletsPerBucket)
    expect(s.last['w:russia-ukraine']).toBe(e.added)
    expect(Object.keys(pruneWarState(s, new Date(Date.parse(e.added) + 15 * 86400_000)).b)).toHaveLength(0)
  })
  it('outlet is the host without www', () => {
    expect(outletOf('https://www.aljazeera.com/news/x')).toBe('aljazeera.com')
    expect(outletOf(null)).toBeNull()
    expect(outletOf('not a url')).toBeNull()
  })
})

describe('popup text', () => {
  it('named: Wikipedia line with deaths and list date; auto: says auto-detected', () => {
    const s = stateWith({ 'w:russia-ukraine': { days: [0, 1], perDay: 4, outlets: 3 }, 'd:POL-RUS': { days: range(10), perDay: 5, outlets: 30 } })
    const [ru, pl] = currentWars(s, WARS.wars, NOW, nameOf).sort((a) => (a.auto ? 1 : -1))
    expect(warDetail(ru, WARS)).toMatch(/^Wikipedia major war \(10,000\+ combat deaths a year; 2025: 80,245 · 2026: 51,757; list of 2026-11-29\), since 2014\. Last 14 days: 8 media-reported combat events in 3 outlets, 2 days with fighting; 4 in the last 24 h/)
    expect(warDetail(pl, WARS)).toMatch(/^Auto-detected: two countries fighting/)
    expect(warDetail(pl, WARS).length).toBeLessThanOrEqual(400)
  })
})
