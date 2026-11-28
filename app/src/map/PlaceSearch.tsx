// Map search box: built-in places first (instant, offline), Photon when nothing matches.
// Everything from Photon is shown as plain text (React escapes it); see search.ts for the checks.
import { useEffect, useMemo, useRef, useState } from 'react'
import { flyTo } from './data'
import { createPlaceSearch, searchLocal, zoomFor, type SearchHit, type SearchPlace, type SearchResult } from './search'
import smallGazetteer from '../../../jobs/gazetteer.json'

let bigPlaces: Promise<SearchPlace[]> | null = null
/** the 1:10m list is its own chunk, fetched on first use */
const loadPlaces = () =>
  (bigPlaces ??= import('../../../jobs/gazetteer-search.json').then((m) => m.default.places as SearchPlace[]).catch(() => smallGazetteer.places as SearchPlace[]))

export function PlaceSearch({ inputRef }: { inputRef: React.RefObject<HTMLInputElement | null> }) {
  const [q, setQ] = useState('')
  const [res, setRes] = useState<SearchResult | null>(null)
  const [busy, setBusy] = useState(false)
  const places = useRef<SearchPlace[]>([])
  const searcher = useMemo(() => createPlaceSearch({ local: (text) => searchLocal(text, places.current) }), [])
  useEffect(() => () => searcher.cancel(), [searcher])

  useEffect(() => {
    if (q.trim().length < 2) {
      searcher.cancel()
      setRes(null)
      setBusy(false)
      return
    }
    let alive = true
    setBusy(true)
    loadPlaces().then((p) => {
      places.current = p
      return searcher.search(q)
    }).then((r) => {
      if (!alive || !r) return
      setRes(r)
      setBusy(false)
    })
    return () => { alive = false }
  }, [q, searcher])

  const go = (h: SearchHit) => {
    flyTo(h.lon, h.lat, zoomFor(h.kind), h.bbox)
    searcher.cancel()
    setQ('')
  }
  const hits = res?.hits ?? []
  return (
    <div className="relative min-w-[200px] flex-1 max-sm:order-last max-sm:basis-full sm:max-w-[320px]">
      <input ref={inputRef} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a country, city or town" aria-label="Find a place (press /)"
        className="num w-full rounded-md border border-rule bg-transparent px-2 py-1 text-[12.5px] text-ink placeholder:text-faint focus:border-ember/60 focus:outline-none"
        onKeyDown={(e) => { if (e.key === 'Enter' && hits[0]) go(hits[0]); if (e.key === 'Escape') setQ('') }} />
      {q.trim().length >= 2 && (hits.length > 0 || res?.offline || (res && !busy)) && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-md border border-rule bg-[#14151e] shadow-lg">
          {hits.length > 0 && (
            <ul className="m-0 p-0">
              {hits.map((h) => (
                <li key={h.id} className="list-none">
                  <button className="flex w-full items-baseline justify-between gap-2 px-2 py-1.5 text-left text-[12.5px] hover:bg-white/[0.05]" onClick={() => go(h)}>
                    <span className="min-w-0 truncate text-ink">{h.name}{h.detail && <span className="text-faint">, {h.detail}</span>}</span>
                    <span className="shrink-0 text-[10.5px] text-faint">{h.kind}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="m-0 px-2 py-1 text-[10.5px] text-faint" role="status">
            {res?.offline ? 'Search offline — showing built-in places only' : !hits.length ? 'No place found' : res?.source === 'photon' ? 'More places: Photon / OpenStreetMap' : ''}
          </p>
        </div>
      )}
    </div>
  )
}
