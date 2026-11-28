// Basemap rules on a copy of the real OpenFreeMap dark layer list.
import { describe, expect, it } from 'vitest'
import fixture from './fixtures/openfreemap-dark-layers.json'
import { isHidden, planRestyle, type StyleLayerLike } from './style'

const layers = fixture.layers as StyleLayerLike[]

describe('planRestyle', () => {
  const plan = planRestyle(layers)
  it('hides state lines, state names and small places; keeps country borders and big places', () => {
    for (const id of ['boundary_state', 'place_state', 'place_suburb', 'place_village', 'place_other']) expect(plan.hide).toContain(id)
    for (const id of ['boundary_country_z0-4', 'boundary_country_z5-', 'place_country_major', 'place_country_minor', 'place_country_other', 'place_city', 'place_city_large', 'place_town']) expect(plan.hide).not.toContain(id)
  })
  it('still hides roads', () => {
    expect(plan.hide).toContain('highway_motorway_inner')
    expect(plan.hide).toContain('railway')
    expect(plan.hide).toContain('road_oneway')
  })
  it('keeps a valid, visible "before" id for the data layers (not the old hidden place_other)', () => {
    expect(plan.before).toBeTruthy()
    expect(layers.map((l) => l.id)).toContain(plan.before)
    expect(plan.hide).not.toContain(plan.before)
    expect(layers.find((l) => l.id === plan.before)?.type).toBe('symbol')
  })
  it('puts English names on every visible label layer', () => {
    expect(plan.englishText).toEqual(expect.arrayContaining(['place_city', 'place_country_major', 'water_name']))
    expect(plan.englishText.some((id) => plan.hide.includes(id))).toBe(false)
    expect(plan.englishText).not.toContain('place_state')
  })
  it('is robust to unknown ids: judges by source-layer, falls back to any visible symbol, else undefined', () => {
    expect(isHidden({ id: 'x_admin_1', type: 'line', 'source-layer': 'boundary' })).toBe(true)
    expect(isHidden({ id: 'x_admin_0_country', type: 'line', 'source-layer': 'boundary' })).toBe(false)
    expect(isHidden({ id: 'label_hamlet', type: 'symbol', 'source-layer': 'place' })).toBe(true)
    expect(planRestyle([{ id: 'place_state', type: 'symbol', layout: { 'text-field': 'x' } }, { id: 'water_name', type: 'symbol', layout: { 'text-field': 'x' } }]).before).toBe('water_name')
    expect(planRestyle([{ id: 'background', type: 'background' }]).before).toBeUndefined()
  })
})
