// Pure rules for the map basemap look (no MapLibre import, so they can be tested on a fixture).
// Only country borders and country/city/town labels stay; state lines, state names, suburbs,
// villages and other small places are hidden; every label is shown in English.

import type { LineLayerSpecification } from 'maplibre-gl'
import { LAYERS, type LayerId } from './core'

export interface StyleLayerLike {
  id: string
  type: string
  'source-layer'?: string
  layout?: Record<string, unknown>
}

/** name:en first, then name_en, then the local name */
export const ENGLISH_NAME = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name']] as const

const SMALL_PLACE = /state|province|region|county|district|suburb|village|hamlet|neighbo|quarter|isolated|island|other/
const ROAD = /^(highway|railway|road_)/

/** Should this basemap layer be hidden? Robust to OpenFreeMap id changes: uses id and source-layer. */
export function isHidden(l: StyleLayerLike): boolean {
  const id = l.id.toLowerCase()
  const src = l['source-layer'] ?? ''
  if (ROAD.test(id)) return true
  // boundaries: keep country borders only
  if (src === 'boundary' || id.startsWith('boundary')) return !id.includes('country')
  // places: keep country, city and town labels only
  if (src === 'place' || id.startsWith('place_')) return !id.includes('country') && SMALL_PLACE.test(id)
  return false
}

/** Country borders: OpenFreeMap draws them 1 px, blurred, near-black grey, so they vanished on
 * the dark map (Part 1 triage). Clearer slate line, no blur, thicker as you zoom in; still
 * dimmer than every data colour so dots stay on top visually. */
export const BORDER_COLOR = '#4f8196'
/** OpenFreeMap has no land layer: the background layer is the land. Before (orange theme), land was #0b0b10,
 * darker than the sea, so coastlines disappeared. Land is now clearly lighter than water (a shade
 * above the page colour #04080c, so the globe's edge shows against space); tiles clip water polygons, so an outline would show tile seams instead. */
export const LAND = '#16303d'
export const WATER = '#07121a'
/** Buildings (zoom 13+) a step above land so they still show */
export const BUILDING = '#204353'
export const BORDER_PAINT = {
  'line-color': BORDER_COLOR,
  'line-opacity': 0.9,
  'line-blur': 0,
  'line-width': ['interpolate', ['linear'], ['zoom'], 0, 0.6, 3, 0.9, 6, 1.4, 10, 2.2],
} as const satisfies LineLayerSpecification['paint']
/** Hide sea borders (straight lines across oceans, e.g. south of New Zealand): keep land borders
 * only. OpenMapTiles marks them `maritime: 1`; the style's own filter is kept. */
export function landBordersOnly(filter: unknown): unknown[] {
  const land = ['!=', ['get', 'maritime'], 1]
  return filter ? ['all', filter, land] : land
}
/** The same line on the phone's SVG world preview (viewBox units, see MapPanel) */
export const SVG_BORDER = { stroke: BORDER_COLOR, strokeWidth: 0.6 } as const

export interface RestylePlan {
  /** layer ids to set `visibility: none` */
  hide: string[]
  /** visible symbol layers whose text-field becomes the English-name expression */
  englishText: string[]
  /** the layer new data goes under (a visible place label), or undefined = on top */
  before: string | undefined
}

export function planRestyle(layers: StyleLayerLike[]): RestylePlan {
  const hide = layers.filter(isHidden).map((l) => l.id)
  const gone = new Set(hide)
  const visible = layers.filter((l) => !gone.has(l.id))
  const englishText = visible.filter((l) => l.type === 'symbol' && l.layout && 'text-field' in l.layout).map((l) => l.id)
  const symbols = visible.filter((l) => l.type === 'symbol')
  const before = (symbols.find((l) => l.id.startsWith('place_')) ?? symbols[0])?.id
  return { hide, englishText, before }
}

/** First view: the home panel frames Australia (and NZ); the full map fits every country. */
export const START = {
  australia: [[110, -46], [180, -8]],
  world: [[-170, -56], [180, 75]],
} as const satisfies Record<string, [[number, number], [number, number]]>
/** A pin's normal outline. Hotspots are rings drawn by their outline, so theirs is their colour. */
export const strokeOf = (id: LayerId) => (id === 'waterways' ? '#f2f2f2' : id === 'hotspots' ? LAYERS.find((l) => l.id === id)!.color : '#04080c')

