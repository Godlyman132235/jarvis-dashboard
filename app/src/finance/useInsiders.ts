// The app's copy of market/insiders/*.json (written 3 times a day by jobs/insiders.ts). Fetched the first
// time a list is on screen, then at most every 30 minutes. Kept in memory only: together the files are
// over 1 MB, too much for the phone's small saved store.
import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { feedMissing, feedsReady, readFeed } from '../lib/feeds'
import { IS_JARVIS } from '../edition'
import { useStore } from '../lib/store'
import { cleanTicker, companyRows, newestFirst, politicianRows, type CompanyFile, type PoliticianFile, type Row } from './insiders'
import { REASONS, type ReasonsFile } from './reasons'

interface Part<F> { file: F | null; rows: Row[]; error: string | null }
interface State { company: Part<CompanyFile>; politicians: Part<PoliticianFile>; reasons: ReasonsFile | null; reasonsError: string | null; loading: boolean }

const none = { file: null, rows: [], error: null }
let state: State = { company: none, politicians: none, reasons: null, reasonsError: null, loading: false }
let last = 0
let pending: Promise<void> | null = null
const listeners = new Set<() => void>()
const set = (p: Partial<State>) => {
  state = { ...state, ...p }
  listeners.forEach((l) => l())
}

async function part<F>(path: string, old: Part<F>, rowsOf: (f: F) => Row[]): Promise<Part<F>> {
  try {
    const { data } = await readFeed<F>(path)
    if (!data) return { ...old, error: feedMissing('insider trades') }
    return { file: data, rows: rowsOf(data), error: null }
  } catch (e) {
    return { ...old, error: (e as Error).message } // the last good list stays, with its own date
  }
}

// possible reasons: his own copy only (not a shared feed). Missing until the job has written it.
async function loadReasons() {
  if (!IS_JARVIS) return
  try {
    const { data } = await readFeed<ReasonsFile>(REASONS)
    set({ reasons: data, reasonsError: null })
  } catch (e) {
    set({ reasonsError: (e as Error).message })
  }
}

export function loadInsiders(force = false): Promise<void> {
  if (pending) return pending
  if (!force && Date.now() - last < 30 * 60_000 && state.company.file && state.politicians.file) return Promise.resolve()
  if (!feedsReady()) {
    const error = feedMissing('insider trades')
    set({ company: { ...state.company, error }, politicians: { ...state.politicians, error } })
    return Promise.resolve()
  }
  last = Date.now()
  set({ loading: true })
  pending = Promise.all([
    part<CompanyFile>('market/insiders/companies.json', state.company, companyRows),
    part<PoliticianFile>('market/insiders/politicians.json', state.politicians, politicianRows),
  ])
    .then(async ([company, politicians]) => {
      set({ company, politicians })
      await loadReasons()
    })
    .finally(() => {
      pending = null
      set({ loading: false })
    })
  return pending
}

const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => listeners.delete(l)
}

/** The possible reasons file, loaded along with the trade lists (by useInsiders). */
export const useReasons = () => useSyncExternalStore(subscribe, () => state.reasons)

export function useInsiders(): State & { all: Row[] } {
  useEffect(() => {
    void loadInsiders()
  }, [])
  const s = useSyncExternalStore(subscribe, () => state)
  const { company, politicians } = s
  const all = useMemo(() => [...company.rows, ...politicians.rows].sort(newestFirst), [company.rows, politicians.rows])
  return useMemo(() => ({ ...s, all }), [s, all])
}

/** Tickers held or watched, spelled the way the insider lists spell them. Worked out on this device only. */
export function useMyTickers(): Set<string> {
  const lots = useStore((s) => s.lots)
  const watch = useStore((s) => s.watch)
  return useMemo(() => new Set([...lots.map((l) => l.ticker), ...watch.map((w) => w.ticker)].flatMap((t) => (t && !/\.AX$/i.test(t) ? cleanTicker(t) ?? [] : []))), [lots, watch])
}
