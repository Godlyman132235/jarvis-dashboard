// The World map full page: a calm Bloomberg-style situation board. Left: layers with counts,
// freshness and limits. Centre: the map. Right: the picked pin (what/where/when/source), stories
// near it, what changed in 24 h, hotspots with their parts. Bottom: data and licences.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { asOfLabel } from '../lib/market'
import { useStore } from '../lib/store'
import { useNews } from '../news/data'
import { openStory } from '../news/StoryView'
import { distanceKm, inWindow, LAYERS, type LayerId, type Pin, type PinProps, type Place, type Window } from './core'
import { pickPin, setPrefs, toggleLayer, useFocus, useMapData, usePickedPin, usePrefs, flyTo } from './data'
import type { PickedPin } from './MapView'
import gazetteer from '../../../jobs/gazetteer.json'
const MapView = lazy(() => import('./MapView'))

const places = gazetteer.places as Place[]
const WINDOWS: Window[] = ['24h', '48h', '7d']
const SEV = ['low', 'moderate', 'high', 'severe']

function Head({ title, children, right }: { title: string; children?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="flex min-h-8 items-center gap-2 border-b border-rule px-3 py-1.5">
      <h3 className="m-0 text-[11px] font-semibold tracking-[0.08em] text-mute uppercase">{title}</h3>
      {children}
      {right && <span className="ml-auto text-[10.5px] text-faint">{right}</span>}
    </div>
  )
}
const Box = ({ children, className = '' }: { children: React.ReactNode; className?: string }) => (
  <section className={`min-w-0 overflow-hidden rounded-[10px] border border-rule bg-[#0f1017] ${className}`}>{children}</section>
)
const when = (iso: string) => `${asOfLabel(iso)}`

function LayerRail({ counts }: { counts: Record<string, number> }) {
  const prefs = usePrefs()
  const { meta, live, source } = useMapData()
  return (
    <Box className="flex flex-col">
      <Head title="Layers" right={source ?? undefined} />
      <ul className="m-0 divide-y divide-rule/60 p-0" id="map-layers" tabIndex={-1}>
        {LAYERS.map((l) => {
          const m = meta[l.id]
          const on = prefs.on.includes(l.id)
          const liveAt = l.id === 'natural' ? live.quakes : l.id === 'military' ? live.mil : undefined
          return (
            <li key={l.id} className="list-none px-3 py-1.5">
              <button onClick={() => toggleLayer(l.id)} aria-pressed={on} className="flex w-full items-center gap-2 text-left touch-44">
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full border ${on ? '' : 'opacity-30'}`} style={{ background: on ? l.color : 'transparent', borderColor: l.color }} />
                <span className={`min-w-0 flex-1 truncate text-[12.5px] ${on ? 'text-ink' : 'text-mute'}`}>{l.label}</span>
                <span className="num text-[11px] text-faint">{m || liveAt ? counts[l.id] ?? 0 : '—'}</span>
              </button>
              <div className="pl-[18px] text-[10px] leading-snug text-faint">
                {liveAt ? <>live · {when(liveAt)}</> : m ? <>updated {when(m.asOf)}{m.built ? ` · built ${m.built}` : ''}</> : <>[NO DATA: layer not built yet]</>}
                {m?.stale && <span className="text-ember-hot"> · stale ({m.error})</span>}
                {m?.limits && <div className="text-faint/90">{m.limits}</div>}
                {l.id === 'weather' && (
                  <div>
                    Australia: [NO DATA: no free automatable BoM feed] ·{' '}
                    <a className="text-ember-hot hover:underline" href="https://www.bom.gov.au/australia/warnings/" target="_blank" rel="noreferrer">BoM warnings</a>
                  </div>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      <p className="m-0 border-t border-rule px-3 py-2 text-[10.5px] text-faint">Your layer choices and time range stay on this device. Press <kbd className="num">l</kbd> for layers, <kbd className="num">/</kbd> to find a place.</p>
    </Box>
  )
}

function PinCard({ pin }: { pin: PickedPin }) {
  const p = pin.props
  const { stories, outlets } = useNews()
  const near = useMemo(
    () => stories.filter((s) => s.geo && (distanceKm([s.geo.lon, s.geo.lat], [pin.lon, pin.lat]) <= 600 || (p.iso2 && places.find((x) => x.n === s.geo!.name)?.iso2 === p.iso2))).slice(0, 6),
    [stories, pin.lon, pin.lat, p.iso2],
  )
  void outlets
  return (
    <Box>
      <Head title="Selected" right={<button className="text-faint hover:text-ink" onClick={() => pickPin(null)}>Clear</button>} />
      <div className="space-y-1.5 px-3 py-2.5 text-[12.5px]">
        <p className="m-0 text-[14px] font-medium text-ink">{p.title}</p>
        <dl className="m-0 grid grid-cols-[64px_1fr] gap-x-2 gap-y-1">
          <dt className="text-faint">Where</dt><dd className="m-0 text-mute">{p.place || `${pin.lat.toFixed(2)}, ${pin.lon.toFixed(2)}`}</dd>
          <dt className="text-faint">When</dt><dd className="num m-0 text-mute">{p.layer === 'bases' || p.layer === 'nuclear' || p.layer === 'sanctions' ? `list built ${p.asOf.slice(0, 10)}` : p.layer === 'waterways' ? `daily data, latest day ${p.time.slice(0, 10)}` : when(p.time)}</dd>
          {p.value !== null && p.value !== undefined && (<><dt className="text-faint">Value</dt><dd className="num m-0 text-mute">{p.value.toLocaleString('en-AU')} {p.unit}</dd></>)}
          <dt className="text-faint">Level</dt><dd className="m-0 text-mute">{SEV[p.severity]} ({p.severity} of 3)</dd>
          <dt className="text-faint">Source</dt>
          <dd className="m-0">{p.sourceUrl ? <a className="text-ember-hot hover:underline" href={p.sourceUrl} target="_blank" rel="noreferrer noopener">{p.source}</a> : <span className="text-mute">{p.source}</span>}<span className="num text-faint"> · fetched {when(p.asOf)}</span></dd>
        </dl>
        {p.detail && <p className="m-0 text-[11.5px] leading-snug text-faint">{p.detail}</p>}
      </div>
      <div className="border-t border-rule px-3 py-2">
        <p className="m-0 mb-1 text-[11px] text-faint">News near here · the World news panel is filtered to it</p>
        {near.length ? (
          <ul className="m-0 space-y-1 p-0">
            {near.map((s) => (
              <li key={s.id} className="list-none">
                <button className="text-left text-[12.5px] leading-snug text-ink hover:text-ember-hot" onClick={() => openStory(s.id)}>{s.title}</button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-[12px] text-faint">No stories placed near here in the last two days.</p>
        )}
      </div>
    </Box>
  )
}

function WhatChanged({ layers }: { layers: Partial<Record<LayerId, Pin[]>> }) {
  const now = Date.now()
  const items = useMemo(() => {
    const out: { p: PinProps; c: [number, number]; why: string }[] = []
    const c = (x: Pin) => (x.geometry.type === 'Point' ? (x.geometry.coordinates as [number, number]) : null)
    const recent = (x: Pin) => now - Date.parse(x.properties.time) <= 24 * 3600_000
    for (const x of layers.natural ?? []) if (recent(x) && x.properties.severity >= 2 && c(x)) out.push({ p: x.properties, c: c(x)!, why: x.properties.kind === 'quake' ? x.properties.title : `${x.properties.source} ${x.properties.severity === 3 ? 'Red' : 'Orange'}` })
    for (const x of layers.weather ?? []) if (recent(x) && x.properties.severity >= 3 && c(x)) out.push({ p: x.properties, c: c(x)!, why: x.properties.title })
    for (const x of layers.outages ?? []) if (recent(x) && x.properties.severity >= 2 && c(x)) out.push({ p: x.properties, c: c(x)!, why: 'outage signal' })
    for (const x of layers.conflicts ?? []) {
      const w = x.properties.w
      if (!w || w.d1 < 15) continue
      const base = (w.d7 - w.d1) / 6
      if (base > 0 && w.d1 >= 2 * base && c(x)) out.push({ p: x.properties, c: c(x)!, why: `conflict reports ${w.d1} vs ~${base.toFixed(0)} a day` })
    }
    for (const x of layers.waterways ?? []) if (x.properties.severity >= 2 && c(x)) out.push({ p: x.properties, c: c(x)!, why: 'transits down 30%+' })
    return out.sort((a, b) => (a.p.time < b.p.time ? 1 : -1)).slice(0, 12)
  }, [layers, now])
  return (
    <Box>
      <Head title="What changed · 24 h" right="M6+ quakes, Red/Orange alerts, outages, conflict spikes, chokepoints" />
      {items.length ? (
        <ul className="m-0 divide-y divide-rule/50 p-0">
          {items.map((i) => (
            <li key={i.p.id} className="list-none">
              <button className="flex w-full items-baseline gap-2 px-3 py-1.5 text-left hover:bg-white/[0.03]" onClick={() => { flyTo(i.c[0], i.c[1], 4); pickPin({ id: i.p.id, title: i.p.title, lon: i.c[0], lat: i.c[1], place: i.p.place, iso2: i.p.iso2 ?? null }) }}>
                <span className="num w-[64px] shrink-0 text-[10.5px] text-faint">{asOfLabel(i.p.time).replace(' AWST', '')}</span>
                <span className="min-w-0 flex-1 text-[12px] leading-snug"><span className="text-ink">{i.why}</span> <span className="text-faint">· {i.p.place}</span></span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 px-3 py-2 text-[12px] text-faint">Nothing above the thresholds in the last 24 hours.</p>
      )}
    </Box>
  )
}

function Hotspots({ pins }: { pins: Pin[] }) {
  return (
    <Box>
      <Head title="Hotspots" right="activity score, not a forecast" />
      {pins.length ? (
        <ol className="m-0 divide-y divide-rule/50 p-0">
          {pins.map((h, i) => {
            const p = h.properties
            const parts = p.parts ?? {}
            const c = h.geometry.coordinates as [number, number]
            return (
              <li key={p.id} className="list-none px-3 py-1.5">
                <button className="flex w-full items-baseline gap-2 text-left" onClick={() => { flyTo(c[0], c[1], 3.5); pickPin({ id: p.id, title: p.title, lon: c[0], lat: c[1], place: p.place, iso2: p.iso2 ?? null }) }}>
                  <span className="num w-5 text-[11px] text-faint">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink">{p.place}</span>
                  <span className="num text-[12px] text-[#f2c14e]">{p.value}</span>
                </button>
                <p className="m-0 pl-7 text-[10.5px] leading-snug text-faint">
                  conflict 24 h {parts.conflict24 ?? 0}{parts.conflictDailyAvg7 !== undefined && parts.conflictDailyAvg7 >= 0 ? ` vs ${parts.conflictDailyAvg7}/day` : ' (baseline building)'} · red {parts.disastersRed ?? 0} · orange {parts.disastersOrange ?? 0} · outages {parts.outages ?? 0} · news {parts.stories ?? 0}
                </p>
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="m-0 px-3 py-2 text-[12px] text-faint">[NO DATA: hotspots appear after the first map job run]</p>
      )}
    </Box>
  )
}

/** Holdings and watchlist near events: factual lines only, never advice words. */
function NearHoldings({ layers }: { layers: Partial<Record<LayerId, Pin[]>> }) {
  const lots = useStore((s) => s.lots)
  const watch = useStore((s) => s.watch)
  const lines = useMemo(() => {
    const names = [...new Set([...lots.map((l) => l.ticker.toUpperCase()), ...watch.filter((w) => w.ticker).map((w) => w.ticker!.toUpperCase())])]
    const country = (t: string) => (t.endsWith('.AX') ? 'AU' : 'US') // listing country (HQ data is not free for every name)
    const byCountry = new Map<string, string[]>()
    for (const t of names) byCountry.set(country(t), [...(byCountry.get(country(t)) ?? []), t])
    const out: string[] = []
    for (const x of [...(layers.natural ?? []), ...(layers.outages ?? []), ...(layers.weather ?? [])]) {
      const p = x.properties
      // only severe things: extreme weather, M6+ / Red-Orange disasters, outage signals
      const severe = p.layer === 'weather' ? p.severity >= 3 : p.severity >= 2
      if (!severe || Date.now() - Date.parse(p.time) > 48 * 3600_000) continue
      const iso = p.iso2 ?? (/(Australia|New South Wales|Queensland|Victoria|Tasmania)/.test(p.place) ? 'AU' : /(, [A-Z]{2}$|United States|Alaska|California|Texas|Hawaii)/.test(p.place) ? 'US' : null)
      if (!iso || !byCountry.has(iso)) continue
      out.push(`${byCountry.get(iso)!.slice(0, 4).join(', ')}${byCountry.get(iso)!.length > 4 ? '…' : ''} (listed in ${iso === 'AU' ? 'Australia' : 'the US'}): ${p.title}, ${p.place}, ${p.source} ${asOfLabel(p.time)}`)
    }
    return out.slice(0, 6)
  }, [lots, watch, layers])
  return (
    <Box>
      <Head title="Near your holdings & watchlist" right="research only, not advice" />
      {lines.length ? (
        <ul className="m-0 space-y-1 px-3 py-2">{lines.map((l) => <li key={l} className="list-none text-[11.5px] leading-snug text-mute">{l}</li>)}</ul>
      ) : (
        <p className="m-0 px-3 py-2 text-[12px] text-faint">No high or severe events in your listing countries in the last 48 hours.</p>
      )}
      <p className="m-0 border-t border-rule px-3 py-1.5 text-[10.5px] text-faint">Matched by listing country (ASX → Australia, US → United States), not head office.</p>
    </Box>
  )
}

function Licences() {
  return (
    <details className="rounded-[10px] border border-rule bg-[#0f1017] px-3 py-2 text-[11.5px] text-faint">
      <summary className="cursor-pointer text-[11px] font-semibold tracking-[0.08em] text-mute uppercase">Data & licences</summary>
      <ul className="m-0 mt-2 grid gap-1 p-0 sm:grid-cols-2">
        {[
          ['Basemap', 'OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors (ODbL)'],
          ['Quakes', 'USGS Earthquake Hazards Program (public domain)'],
          ['Disasters', 'GDACS (European Commission JRC / UN OCHA): cite'],
          ['Natural events', 'NASA EONET (public domain)'],
          ['US weather', 'NOAA National Weather Service (public domain)'],
          ['Outages', 'IODA, Georgia Tech: cite'],
          ['Conflict', 'GDELT Project 2.0: cite; media-reported events, not verified'],
          ['Military aircraft', 'adsb.lol (ODbL)'],
          ['Bases, nuclear', 'Wikidata (CC0)'],
          ['Sanctions', 'US Treasury OFAC SDN list (US sanctions only)'],
          ['Chokepoints', 'IMF PortWatch (licence not stated by the service)'],
          ['Places', 'Natural Earth (public domain)'],
        ].map(([k, v]) => <li key={k} className="list-none"><span className="text-mute">{k}:</span> {v}</li>)}
      </ul>
      <p className="m-0 mt-2">Research only. Not financial advice. Ideas from worldmonitor (AGPL-3.0); none of its code is used.</p>
    </details>
  )
}

export default function MapPage() {
  const prefs = usePrefs()
  const data = useMapData({ live: true })
  const focus = useFocus()
  const pickedPin = usePickedPin()
  const [sel, setSel] = useState<PickedPin | null>(null)
  const [q, setQ] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const now = new Date()
  const counts = useMemo(() => Object.fromEntries(LAYERS.map((l) => [l.id, (data.layers[l.id] ?? []).filter((p) => inWindow(p.properties, prefs.window, now)).length])), [data.layers, prefs.window]) // eslint-disable-line react-hooks/exhaustive-deps
  const matches = q.trim().length >= 2 ? places.filter((p) => [p.n, ...p.a].some((n) => n.toLowerCase().startsWith(q.trim().toLowerCase()))).slice(0, 6) : []

  useEffect(() => {
    // a pick from a list (hotspots, what changed) also opens its detail card
    if (!pickedPin) return setSel(null)
    if (sel?.props.id === pickedPin.id) return
    const pin = Object.values(data.layers).flat().find((p) => p?.properties.id === pickedPin.id)
    if (pin) setSel({ props: pin.properties, lon: pickedPin.lon, lat: pickedPin.lat })
  }, [pickedPin]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return
      if (e.key === '/') { e.preventDefault(); search.current?.focus() }
      if (e.key === 'l') document.getElementById('map-layers')?.focus()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  const onPick = (p: PickedPin | null) => {
    setSel(p)
    pickPin(p ? { id: p.props.id, title: p.props.title, lon: p.lon, lat: p.lat, place: p.props.place, iso2: p.props.iso2 ?? null } : null)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2 rounded-[10px] border border-rule bg-[#0f1017] px-2 py-1.5">
        <div className="flex items-center gap-0.5" role="radiogroup" aria-label="Time range">
          {WINDOWS.map((w) => (
            <button key={w} role="radio" aria-checked={prefs.window === w} onClick={() => setPrefs({ window: w })}
              className={`num rounded-[5px] px-2 py-0.5 text-[11.5px] touch-44 ${prefs.window === w ? 'bg-ember/15 text-ember-hot' : 'text-mute hover:text-ink'}`}>{w.toUpperCase()}</button>
          ))}
        </div>
        <div className="relative min-w-[200px] flex-1 sm:max-w-[320px]">
          <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a country, city or strait" aria-label="Find a place (press /)"
            className="num w-full rounded-md border border-rule bg-transparent px-2 py-1 text-[12.5px] text-ink placeholder:text-faint focus:border-ember/60 focus:outline-none"
            onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) { flyTo(matches[0].lon, matches[0].lat, matches[0].t === 'country' ? 3.5 : 5.5); setQ('') } }} />
          {matches.length > 0 && (
            <ul className="absolute inset-x-0 top-full z-20 m-0 mt-1 overflow-hidden rounded-md border border-rule bg-[#14151e] p-0 shadow-lg">
              {matches.map((m) => (
                <li key={`${m.t}${m.n}`} className="list-none">
                  <button className="flex w-full justify-between px-2 py-1.5 text-left text-[12.5px] hover:bg-white/[0.05]" onClick={() => { flyTo(m.lon, m.lat, m.t === 'country' ? 3.5 : 5.5); setQ('') }}>
                    <span className="text-ink">{m.n}</span><span className="text-faint">{m.t}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button onClick={() => setPrefs({ globe: !prefs.globe })} aria-pressed={prefs.globe} className={`rounded-[5px] px-2 py-0.5 text-[11.5px] touch-44 ${prefs.globe ? 'bg-white/[0.08] text-ink' : 'text-mute hover:text-ink'}`}>Globe</button>
        <span className="ml-auto text-[10.5px] text-faint">
          {data.loading ? 'Loading layers…' : data.error ? `[NO DATA: ${data.error}]` : `Times in Perth (AWST)${data.live.error ? ` · live feed: ${data.live.error}` : ''}`}
        </span>
      </div>

      <div className="grid gap-3 xl:grid-cols-[240px_minmax(0,1fr)_320px]">
        <div className="order-2 xl:order-1"><LayerRail counts={counts} /></div>
        <div className="order-1 h-[62dvh] min-h-[380px] overflow-hidden rounded-[10px] border border-rule bg-[#0b0b10] xl:order-2 xl:h-[calc(100dvh-210px)]">
          <Suspense fallback={<div className="grid h-full place-items-center text-[12px] text-faint">Loading the map…</div>}>
            <MapView layers={data.layers} on={prefs.on} window={prefs.window} onPick={onPick} view={prefs.view} onView={(v) => setPrefs({ view: v })} focus={focus} globe={prefs.globe} selectedId={sel?.props.id ?? null} />
          </Suspense>
        </div>
        <div className="order-3 flex min-w-0 flex-col gap-3 xl:max-h-[calc(100dvh-210px)] xl:overflow-y-auto scroll-quiet">
          {sel && <PinCard pin={sel} />}
          <WhatChanged layers={data.layers} />
          <Hotspots pins={data.layers.hotspots ?? []} />
          <NearHoldings layers={data.layers} />
        </div>
      </div>
      <Licences />
    </div>
  )
}
