// Basemap rules on a copy of the real OpenFreeMap dark layer list.
import { describe, expect, it } from 'vitest'
import fixture from './fixtures/openfreemap-dark-layers.json'
import { LAYERS } from './core'
import { BORDER_COLOR, BORDER_PAINT, BUILDING, LAND, WATER, isHidden, landBordersOnly, planRestyle, SVG_BORDER, START, strokeOf, type StyleLayerLike } from './style'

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

describe('country borders', () => {
  // relative luminance (WCAG) so "visible" is a number, not a feeling
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
  const lum = (hex: string) => {
    const [r, g, b] = rgb(hex).map((c) => c / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const contrast = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
  /** the border as drawn: BORDER_COLOR at line-opacity over the background */
  const drawn = (bg: string) => {
    const o = BORDER_PAINT['line-opacity']
    const [f, b] = [rgb(BORDER_COLOR), rgb(bg)]
    return '#' + f.map((c, i) => Math.round(c * o + b[i] * (1 - o)).toString(16).padStart(2, '0')).join('')
  }
  it('stand out from land, sea and the phone preview, as drawn (old #333548 did not)', () => {
    for (const bg of [LAND, WATER]) expect(contrast(drawn(bg), bg)).toBeGreaterThan(2.2)
    expect(contrast('#333548', '#0b0b10')).toBeLessThan(1.7) // the old, too-faint line
  })
  it('land is clearly lighter than water, so coastlines show', () => {
    expect(lum(LAND)).toBeGreaterThan(lum(WATER))
    expect(contrast(LAND, WATER)).toBeGreaterThanOrEqual(1.3)
    expect(lum(BUILDING)).toBeGreaterThan(lum(LAND))
  })
  it('stay dimmer than every data layer colour, so dots read first', () => {
    for (const c of [...LAYERS.map((l) => l.color), '#9a9aa8']) expect(lum(BORDER_COLOR)).toBeLessThan(lum(c))
  })
  it('hide sea borders but keep the style\'s own filter', () => {
    const own = ['==', ['get', 'admin_level'], 2]
    expect(landBordersOnly(own)).toEqual(['all', own, ['!=', ['get', 'maritime'], 1]])
    expect(landBordersOnly(undefined)).toEqual(['!=', ['get', 'maritime'], 1])
  })
  it('are sharp and get thicker as you zoom in', () => {
    expect(BORDER_PAINT['line-blur']).toBe(0)
    const stops = BORDER_PAINT['line-width'].slice(3) as number[]
    const widths = stops.filter((_, i) => i % 2 === 1)
    expect(widths).toEqual([...widths].sort((a, b) => a - b))
    expect(widths[0]).toBeGreaterThanOrEqual(0.5)
    expect(SVG_BORDER.stroke).toBe(BORDER_COLOR)
  })
})

describe('pin outlines and first view', () => {
  it('hotspot rings keep their own colour (they were repainted black after a pick)', () => {
    expect(strokeOf('hotspots')).toBe(LAYERS.find((l) => l.id === 'hotspots')!.color)
    expect(strokeOf('waterways')).toBe('#f2f2f2')
    expect(strokeOf('natural')).toBe('#0b0b10')
  })
  it('home frames Australia; the full map spans every inhabited latitude and longitude', () => {
    const [[w, s], [e, n]] = START.australia
    expect(w < 115 && e > 155 && s < -43 && n > -11).toBe(true) // Perth to Brisbane, Tasmania to Cape York
    const [[ww, ws], [we, wn]] = START.world
    expect(we - ww).toBeGreaterThanOrEqual(345)
    expect(ws <= -55 && wn >= 70).toBe(true) // Cape Horn to northern Russia
  })
})
