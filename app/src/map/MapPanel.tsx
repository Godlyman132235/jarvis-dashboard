// Home "World map" panel. Desktop: a small live map (loads only when on screen) with hotspots,
// disasters and conflict. Phone: no map library, a light SVG world with the top hotspots; tap → full map.
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { asOfLabel } from '../lib/market'
import { inWindow, type LayerId, type Pin } from './core'
import { pickPin, useMapData, usePickedPin, usePrefs } from './data'
import { LAND, SVG_BORDER, WATER } from './style'
import { WORLD_PATH } from './worldPath'
const MapView = lazy(() => import('./MapView'))

const HOME_LAYERS: LayerId[] = ['hotspots', 'natural', 'conflicts', 'waterways']
const phone = () => typeof matchMedia !== 'undefined' && (matchMedia('(pointer: coarse)').matches || matchMedia('(max-width: 767px)').matches)

function Preview({ hotspots, natural, onOpen }: { hotspots: Pin[]; natural: Pin[]; onOpen: () => void }) {
  const xy = (p: Pin) => {
    const [lon, lat] = p.geometry.coordinates as [number, number]
    return [lon + 180, 90 - lat]
  }
  return (
    <button onClick={onOpen} className="relative block w-full overflow-hidden rounded-lg border border-rule" style={{ background: WATER }} aria-label="Open the world map">
      <svg viewBox="0 8 360 150" className="block h-auto w-full" aria-hidden>
        <path d={WORLD_PATH} fill={LAND} stroke={SVG_BORDER.stroke} strokeWidth={SVG_BORDER.strokeWidth} strokeLinejoin="round" />
        {natural.filter((p) => p.properties.severity >= 2).slice(0, 30).map((p) => {
          const [x, y] = xy(p)
          return <circle key={p.properties.id} cx={x} cy={y} r={1.6 + p.properties.severity * 0.5} fill="#e5484d" opacity="0.85" />
        })}
        {hotspots.map((p, i) => {
          const [x, y] = xy(p)
          return (
            <g key={p.properties.id}>
              <circle cx={x} cy={y} r={4.2} fill="none" stroke="#f2c14e" strokeWidth="1" />
              <text x={x} y={y - 6} textAnchor="middle" fontSize="6" fill="#f2c14e">#{i + 1}</text>
            </g>
          )
        })}
      </svg>
    </button>
  )
}

export function MapPanel({ onOpen }: { onOpen: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)
  const [isPhone] = useState(phone)
  const prefs = usePrefs()
  const data = useMapData()
  const picked = usePickedPin()
  useEffect(() => {
    if (isPhone || !box.current) return
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setVisible(true), io.disconnect()), { rootMargin: '100px' })
    io.observe(box.current)
    return () => io.disconnect()
  }, [isPhone])
  const hot = data.layers.hotspots ?? []
  const natural = (data.layers.natural ?? []).filter((p) => inWindow(p.properties, '24h'))
  const updated = Object.values(data.meta).map((m) => m.asOf).sort().at(-1)
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 px-4 pb-3">
      <div ref={box} className={`relative min-h-[150px] flex-1 overflow-hidden rounded-lg border border-rule bg-[#0b0b10] ${isPhone ? 'border-0 bg-transparent' : ''}`}>
        {isPhone ? (
          <Preview hotspots={hot} natural={natural} onOpen={onOpen} />
        ) : visible ? (
          <Suspense fallback={null}>
            <MapView compact layers={data.layers} on={HOME_LAYERS.filter((l) => prefs.on.includes(l) || l === 'hotspots')} window="24h"
              onPick={(p) => pickPin(p ? { id: p.props.id, title: p.props.title, lon: p.lon, lat: p.lat, place: p.props.place, iso2: p.props.iso2 ?? null } : null)} selectedId={picked?.id ?? null} />
          </Suspense>
        ) : null}
      </div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[11.5px]">
        {hot.slice(0, 3).map((h, i) => (
          <span key={h.properties.id} className="text-mute"><span className="num text-[#f2c14e]">#{i + 1}</span> {h.properties.place}</span>
        ))}
        {!hot.length && <span className="text-faint">{data.loading ? 'Loading layers…' : `[NO DATA: ${data.error ?? 'no hotspots yet'}]`}</span>}
        <span className="ml-auto text-[10.5px] text-faint">{picked ? <>Picked: {picked.place} · <button className="underline-offset-2 hover:underline" onClick={() => pickPin(null)}>clear</button></> : updated ? `updated ${asOfLabel(updated)}` : ''}</span>
      </div>
    </div>
  )
}
