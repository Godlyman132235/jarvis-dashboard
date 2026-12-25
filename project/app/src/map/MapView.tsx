// MapLibre map (lazy chunk only). OpenFreeMap dark basemap recoloured to the Jarvis tokens;
// data layers sit under the place labels; severity is size + colour (never colour alone);
// a click picks a pin and the app shows its details as plain text (no HTML from outside data).
import * as maplibregl from 'maplibre-gl'
import type { ExpressionSpecification, FilterSpecification, GeoJSONSource, Map as MLMap, MapLayerMouseEvent, MapMouseEvent } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
// MapLibre 6 with Vite 8: point it at the bundled worker (docs: "Bundler examples")
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { useEffect, useRef } from 'react'
import { planRestyle, ENGLISH_NAME, BORDER_PAINT, landBordersOnly, BUILDING, LAND, WATER, START, strokeOf } from './style'
import { inWindow, LAYERS, type LayerId, type Pin, type PinProps, type Window } from './core'

maplibregl.setWorkerUrl(workerUrl)

const colorOf = (id: LayerId) => LAYERS.find((l) => l.id === id)!.color
const STYLE = 'https://tiles.openfreemap.org/styles/dark'
const FONT = ['Noto Sans Bold']

/** The dark basemap in the app's colours (phase-6 spec look). Returns the layer our data goes under. */
function restyle(map: MLMap): string | undefined {
  const set = (id: string, prop: string, v: unknown) => map.getLayer(id) && map.setPaintProperty(id, prop as Parameters<MLMap['setPaintProperty']>[1], v as Parameters<MLMap['setPaintProperty']>[2])
  set('background', 'background-color', LAND)
  set('water', 'fill-color', WATER)
  set('waterway', 'line-color', WATER)
  for (const id of ['landcover_wood', 'landuse_park', 'landuse_residential', 'landcover_glacier', 'landcover_ice_shelf']) set(id, 'fill-color', LAND)
  set('building', 'fill-color', BUILDING)
  for (const id of ['boundary_country_z0-4', 'boundary_country_z5-']) {
    if (!map.getLayer(id)) continue
    for (const [prop, v] of Object.entries(BORDER_PAINT)) set(id, prop, v)
    map.setFilter(id, landBordersOnly(map.getFilter(id)) as FilterSpecification)
  }
  for (const l of map.getStyle().layers ?? []) {
    if (l.type !== 'symbol' || !l.id.startsWith('place_')) continue
    set(l.id, 'text-color', l.id.startsWith('place_country') ? '#93adb8' : '#6e8b98')
    set(l.id, 'text-halo-color', 'rgba(4,8,12,0.85)')
    set(l.id, 'text-halo-width', 1.2)
  }
  // only country borders and bigger places; every label in English (rules + tests in style.ts)
  const plan = planRestyle((map.getStyle().layers ?? []) as Parameters<typeof planRestyle>[0])
  for (const id of plan.hide) map.setLayoutProperty(id, 'visibility', 'none')
  for (const id of plan.englishText) map.setLayoutProperty(id, 'text-field', ENGLISH_NAME as unknown as ExpressionSpecification)
  return plan.before
}

const radius = (base: number) => ['match', ['get', 'severity'], 3, base + 6, 2, base + 3, 1, base + 1, base] as unknown as number

/** Add one source + style layers per map layer, all below the place labels. */
function addLayers(map: MLMap, before: string | undefined) {
  for (const { id } of LAYERS) {
    if (map.getSource(id)) continue
    map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, promoteId: 'id' })
    const c = colorOf(id)
    if (id === 'sanctions') {
      map.addLayer({ id: `${id}-fill`, type: 'fill', source: id, paint: { 'fill-color': c, 'fill-opacity': ['match', ['get', 'severity'], 3, 0.28, 2, 0.2, 1, 0.13, 0.08] } }, before)
      map.addLayer({ id: `${id}-line`, type: 'line', source: id, paint: { 'line-color': c, 'line-width': 0.8, 'line-opacity': 0.6 } }, before)
      continue
    }
    if (id === 'conflicts') {
      map.addLayer({ id: `${id}-pt`, type: 'circle', source: id, paint: { 'circle-color': c, 'circle-opacity': 0.5, 'circle-radius': ['interpolate', ['linear'], ['get', 'n'], 1, 2.5, 10, 5, 50, 9, 200, 14], 'circle-stroke-width': 0 } }, before)
      continue
    }
    if (id === 'hotspots') {
      map.addLayer({ id: `${id}-pt`, type: 'circle', source: id, paint: { 'circle-color': 'rgba(0,0,0,0)', 'circle-radius': radius(11), 'circle-stroke-color': strokeOf(id), 'circle-stroke-width': 2 } }, before)
      map.addLayer({ id: `${id}-label`, type: 'symbol', source: id, layout: { 'text-field': ['concat', '#', ['get', 'rank']], 'text-font': FONT, 'text-size': 11, 'text-offset': [0, -1.9], 'text-allow-overlap': true }, paint: { 'text-color': c, 'text-halo-color': 'rgba(4,8,12,0.9)', 'text-halo-width': 1.2 } })
      continue
    }
    const base = id === 'bases' ? 2.2 : id === 'military' ? 3 : id === 'nuclear' ? 3 : id === 'waterways' ? 6 : 4
    map.addLayer({
      id: `${id}-pt`, type: 'circle', source: id,
      paint: {
        // natural disasters always red (severe weather is orange); a smaller disaster is fainter, not another colour
        'circle-color': id === 'waterways' ? ['case', ['>=', ['get', 'severity'], 2], '#e5484d', c] : c,
        'circle-radius': radius(base),
        'circle-opacity': id === 'bases' ? 0.7 : id === 'natural' ? ['case', ['>=', ['get', 'severity'], 2], 0.95, 0.8] : 0.9,
        'circle-stroke-color': strokeOf(id),
        'circle-stroke-width': id === 'waterways' ? 1 : 0.8,
      },
    }, before)
    if (id === 'military')
      map.addLayer({ id: `${id}-label`, type: 'symbol', source: id, minzoom: 4, layout: { 'text-field': ['get', 'title'], 'text-font': FONT, 'text-size': 10, 'text-offset': [0, 1.1], 'text-anchor': 'top' }, paint: { 'text-color': c, 'text-halo-color': 'rgba(4,8,12,0.9)', 'text-halo-width': 1 } })
    if (id === 'waterways')
      map.addLayer({ id: `${id}-label`, type: 'symbol', source: id, minzoom: 2.5, layout: { 'text-field': ['get', 'title'], 'text-font': FONT, 'text-size': 10, 'text-offset': [0, 1.2], 'text-anchor': 'top' }, paint: { 'text-color': '#c9cad4', 'text-halo-color': 'rgba(4,8,12,0.9)', 'text-halo-width': 1 } })
  }
}

export interface PickedPin {
  props: PinProps
  lon: number
  lat: number
}

export default function MapView({
  layers, on, window: win, onPick, focus, globe = false, compact = false, selectedId,
}: {
  layers: Partial<Record<LayerId, Pin[]>>
  on: LayerId[]
  window: Window
  onPick?: (p: PickedPin | null) => void
  focus?: { lon: number; lat: number; zoom: number; at: number; bbox?: [number, number, number, number] } | null
  globe?: boolean
  compact?: boolean
  selectedId?: string | null
}) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<MLMap | null>(null)
  const ready = useRef(false)
  const moved = useRef(false)
  const latest = useRef({ layers, on, win, onPick, selectedId })
  latest.current = { layers, on, win, onPick, selectedId }

  const push = () => {
    const m = map.current
    if (!m || !ready.current) return
    const { layers: ls, on: o, win: w } = latest.current
    const now = new Date()
    for (const { id } of LAYERS) {
      const src = m.getSource(id) as GeoJSONSource | undefined
      if (!src) continue
      const pins = (ls[id] ?? []).filter((p) => inWindow(p.properties, w, now))
      const features = pins.map((p, i) => ({
        ...p,
        properties: { ...p.properties, n: p.properties.w ? (w === '24h' ? p.properties.w.d1 : w === '48h' ? p.properties.w.d2 : p.properties.w.d7) : 1, rank: i + 1, w: undefined, parts: undefined, stories: undefined },
      }))
      src.setData({ type: 'FeatureCollection', features } as Parameters<GeoJSONSource['setData']>[0])
      const vis = o.includes(id) ? 'visible' : 'none'
      for (const suffix of ['-pt', '-fill', '-line', '-label']) if (m.getLayer(id + suffix)) m.setLayoutProperty(id + suffix, 'visibility', vis)
    }
  }

  /** Outline the picked pin; every other pin keeps its own outline (hotspot rings stay yellow). */
  const highlight = () => {
    const m = map.current
    if (!m || !ready.current) return
    const sel = latest.current.selectedId ?? ''
    for (const { id } of LAYERS) if (m.getLayer(`${id}-pt`)) m.setPaintProperty(`${id}-pt`, 'circle-stroke-color', ['case', ['==', ['get', 'id'], sel], '#67e8ff', strokeOf(id)])
  }

  useEffect(() => {
    const m = new maplibregl.Map({
      container: box.current!,
      style: STYLE,
      bounds: START.australia, // Sahaj wants every map to open on Australia first
      fitBoundsOptions: { padding: compact ? 12 : 8, animate: false },
      attributionControl: { compact: true }, // the OpenFreeMap style carries its own attribution
      dragRotate: false,
      pitchWithRotate: false,
      // where the map sits inside a scrolling page: one finger (or the wheel) scrolls the page, two fingers (or ⌘ + wheel) move the map
      cooperativeGestures: compact || !matchMedia('(min-width: 1280px)').matches,
      maxZoom: 9,
    })
    map.current = m
    // MapLibre opens the compact credit box on load, which covers the small home panel (and a
    // phone-width map). Keep it as the small (i) button; the licence text is one tap away.
    const collapseAttribution = () => {
      if (compact || (box.current?.clientWidth ?? 0) < 640) box.current?.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
    }
    m.on('load', collapseAttribution)
    m.on('resize', collapseAttribution)
    m.touchZoomRotate.disableRotation()
    if (!compact) m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right')
    m.on('style.load', () => {
      const before = restyle(m)
      addLayers(m, before && m.getLayer(before) ? before : undefined)
      collapseAttribution()
      ready.current = true
      push()
      highlight()
      if (globe) m.setProjection({ type: 'globe' })
    })
    const clickable = LAYERS.flatMap(({ id }) => (id === 'sanctions' ? [`${id}-fill`] : [`${id}-pt`]))
    const onClick = (e: MapLayerMouseEvent) => {
      const f = m.queryRenderedFeatures(e.point, { layers: clickable.filter((l) => m.getLayer(l)) })[0]
      if (!f) return latest.current.onPick?.(null)
      const pin = [...Object.values(latest.current.layers)].flat().find((p) => p?.properties.id === f.properties.id)
      if (!pin) return
      const c = pin.geometry.type === 'Point' ? (pin.geometry.coordinates as [number, number]) : [e.lngLat.lng, e.lngLat.lat]
      latest.current.onPick?.({ props: pin.properties, lon: c[0], lat: c[1] })
    }
    m.on('click', onClick)
    m.on('mousemove', (e: MapMouseEvent) => {
      const hit = m.queryRenderedFeatures(e.point, { layers: clickable.filter((l) => m.getLayer(l)) }).length > 0
      m.getCanvas().style.cursor = hit ? 'pointer' : ''
    })
    // Open on Australia. The map is built while its page is still opening (no size yet), so the
    // first fit can miss; re-fit as the box settles until a person moves the map or a story flies it.
    const pad = compact ? 12 : 8
    const fitStart = () => {
      const el = box.current
      if (moved.current || !el || el.clientWidth < 4 * pad || el.clientHeight < 4 * pad) return
      m.fitBounds(START.australia, { padding: pad, animate: false })
    }
    m.on('movestart', (e) => { if ((e as { originalEvent?: Event }).originalEvent) moved.current = true })
    m.on('load', fitStart)
    const ro = new ResizeObserver(() => { m.resize(); fitStart() })
    ro.observe(box.current!)
    return () => {
      ro.disconnect()
      m.remove()
      map.current = null
      ready.current = false
    }
    // the map is created once; data and options flow in through the effects below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(push, [layers, on, win])
  useEffect(() => {
    const m = map.current
    if (m && ready.current) m.setProjection({ type: globe ? 'globe' : 'mercator' })
  }, [globe])
  useEffect(() => {
    const m = map.current
    if (!focus || !m) return
    moved.current = true
    if (focus.bbox) m.fitBounds([[focus.bbox[0], focus.bbox[1]], [focus.bbox[2], focus.bbox[3]]], { padding: 40, maxZoom: 9, speed: 1.4 })
    else m.flyTo({ center: [focus.lon, focus.lat], zoom: Math.max(m.getZoom(), focus.zoom), speed: 1.4 })
  }, [focus?.at]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(highlight, [selectedId])

  return <div ref={box} className="h-full w-full" role="application" aria-label="World map. Use the layer list and the panels beside it for the same information as text." />
}
