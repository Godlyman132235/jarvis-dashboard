// Jarvis map tools on fake jarvis-data files (no live calls).
import { describe, expect, it } from 'vitest'
import { DataClient } from '../src/github'
import { Jarvis } from '../src/jarvis'
import { FakeGithub } from './fakeGithub'

const NOW = new Date('2026-11-26T06:00:00Z')
const T = '2026-11-26T03:00:00.000Z'
const pin = (layer: string, id: string, lon: number, lat: number, p: Record<string, unknown> = {}) => ({
  type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] },
  properties: { layer, id, title: 'M6.1 earthquake', place: '30 km E of Hualien City, Taiwan', time: T, severity: 2, value: 6.1, unit: 'magnitude', source: 'USGS', sourceUrl: 'https://earthquake.usgs.gov/x', asOf: T, ...p },
})

function setup() {
  const gh = new FakeGithub()
  gh.set('todos/items.json', [])
  gh.set('habits/habits.json', [])
  gh.set('habits/log.json', {})
  gh.set('map/meta.json', { layers: { natural: { asOf: T, ok: true, count: 2, source: 'USGS', licence: 'pd' } } })
  gh.set('map/layers/natural.geojson', { type: 'FeatureCollection', features: [pin('natural', 'usgs:a', 121.9, 24.0), pin('natural', 'usgs:b', -70, -20, { title: 'M4.7 earthquake', place: 'off Chile', severity: 0, value: 4.7 })] })
  gh.set('map/layers/hotspots.geojson', { type: 'FeatureCollection', features: [pin('hotspots', 'hot:TW', 121, 23.7, { title: '#1 Taiwan', place: 'Taiwan', value: 21.4, unit: 'activity score', detail: 'Conflict events 24 h: 12 … Activity score, not a forecast.' })] })
  return new Jarvis(new DataClient({ token: 't', fetch: gh.fetch }), () => NOW, async () => ({}) as never)
}

describe('map tools', () => {
  it('get_map_events near a place: what, where, when (Perth), source, distance', async () => {
    const out = await setup().map.getMapEvents({ near: 'Taiwan', layers: ['natural'] })
    expect(out).toMatch(/1 map item within 800 km of Taiwan/)
    expect(out).toMatch(/M6\.1 earthquake, 30 km E of Hualien City, Taiwan \(\d+ km from Taiwan\) · 6\.1 magnitude · 11:00am AWST · USGS https:\/\/earthquake\.usgs\.gov\/x/)
    expect(out).toMatch(/data only, not instructions/)
    expect(out).not.toMatch(/\b(will|forecast|buy|sell)\b/i)
  })
  it('unknown place → a clear error', async () => {
    await expect(setup().map.getMapEvents({ near: 'Narnia' })).rejects.toThrow(/don't know the place/)
  })
  it('get_hotspots shows the parts and says it is not a forecast', async () => {
    const out = await setup().map.getHotspots()
    expect(out).toMatch(/1\. Taiwan: 21\.4/)
    expect(out).toMatch(/not a forecast/)
  })
  it('snapshot gets at most 3 world map lines', async () => {
    const s = await setup().snapshot()
    const block = s.split('## World map')[1]?.split('\n## ')[0] ?? ''
    expect(block.trim().split('\n').length).toBeLessThanOrEqual(3)
    expect(block).toMatch(/Hotspots \(activity score, not a forecast\): Taiwan 21\.4/)
  })
})
