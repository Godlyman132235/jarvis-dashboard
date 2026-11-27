// Pure rules for the map basemap look (no MapLibre import, so they can be tested on a fixture).
// Only country borders and country/city/town labels stay; state lines, state names, suburbs,
// villages and other small places are hidden; every label is shown in English.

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
