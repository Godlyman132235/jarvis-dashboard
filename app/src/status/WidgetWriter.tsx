// The app's widget.json writer (Phase 8): after you change a to-do, a block or a holding, it
// writes widget.json within about a minute, only if a widget field changed. Price moves alone are
// written at most every 15 minutes (fewer commits in jarvis-data). At save time it rebuilds the
// schedule part for the current time and re-checks the Status board, so it never copies an old
// "everything ok" forward. A failed write tries again in 5 minutes or when back online.
import { useEffect, useMemo, useRef } from 'react'
import { buildWidget, fit, lotsKey, mergeWidget, portfolioFrom, sameWidget, type PortfolioOffer, type Widget } from '../../../jobs/widget'
import { useHoldings } from '../finance/data'
import { addDays, todayPerth } from '../lib/dates'
import { gatherHealth, healthOf, type Health } from '../lib/health'
import { useApi } from '../lib/live'
import type { Fx } from '../lib/market'
import { routineBlocks, type Block } from '../lib/schedule'
import { useStore } from '../lib/store'
import { getToken, useSyncStatus, writeWhole } from '../lib/sync'
import type { Todo } from '../lib/todo'
import { reader } from './useHealth'

const FIRST_WAIT = 60_000
const PRICE_EVERY = 15 * 60_000
const RETRY = 5 * 60_000

// one writer per page (only one WidgetWriter is ever mounted)
let timer: number | undefined
let timerAt = 0
let lastKey = ''
let lastPKey = ''
let lastWrite = 0
// a device that has not synced yet holds no (or old) to-dos and holdings: never write from it
let synced = false

function draftOf(todos: Todo[], saved: Block[], now: Date): Widget {
  const today = todayPerth(now)
  const ids = new Set(saved.map((b) => b.id))
  const blocks = [...saved, ...routineBlocks(addDays(today, -1), 3).filter((b) => !ids.has(b.id))]
  return buildWidget({ todos, blocks, portfolio: undefined, health: null }, now)
}

export default function WidgetWriter() {
  const h = useHoldings()
  const usd = useApi<Fx>(h.lots.length ? '/api/fx?base=USD&to=AUD&date=latest' : null, 3600_000)
  const todos = useStore((s) => s.todos)
  const saved = useStore((s) => s.blocks)
  const sync = useSyncStatus()
  if (sync.kind === 'synced') synced = true
  const rate = usd.data?.rate ?? null
  const complete = h.rows.length > 0 && h.totals.excluded.length === 0

  // what the app knows about the portfolio: no holdings → 'none'; a price missing → can't tell
  const offer: PortfolioOffer = !h.lots.length
    ? 'none'
    : complete
      ? (portfolioFrom(h.totals, rate, h.fresh.oldest, h.fresh.stale, lotsKey(h.lots)) ?? undefined)
      : undefined
  const pkey = JSON.stringify(offer ?? null)

  // change detection only: what the widget would show (minutes, not seconds) after an edit
  const key = useMemo(() => {
    const d = draftOf(todos, saved, new Date())
    return JSON.stringify({ ...d, written: undefined, blocks: d.blocks.map((b) => b.title + b.start) })
  }, [todos, saved])

  // the timer reads the latest values when it fires, so re-renders never restart it
  const latest = useRef<Latest['current']>({ todos, saved, offer, key, pkey })
  latest.current = { todos, saved, offer, key, pkey }

  useEffect(() => {
    if (!synced || !getToken()) return
    const fieldsChanged = key !== lastKey
    const pricesChanged = pkey !== lastPKey
    if (!fieldsChanged && !pricesChanged) return
    if (timer !== undefined) {
      // an edit must not wait behind a price write planned up to 15 minutes away
      if (!fieldsChanged || timerAt - Date.now() <= FIRST_WAIT) return
      window.clearTimeout(timer)
      timer = undefined
    }
    const wait = fieldsChanged ? FIRST_WAIT : Math.max(FIRST_WAIT, lastWrite + PRICE_EVERY - Date.now())
    schedule(wait, latest)
  }, [key, pkey, sync.kind])

  useEffect(() => {
    const online = () => {
      if (timer === undefined && (latest.current.key !== lastKey || latest.current.pkey !== lastPKey)) schedule(FIRST_WAIT, latest)
    }
    window.addEventListener('online', online)
    return () => window.removeEventListener('online', online)
  }, [])

  return null
}

type Latest = { current: { todos: Todo[]; saved: Block[]; offer: PortfolioOffer; key: string; pkey: string } }

async function freshHealth(now: Date): Promise<Health | null> {
  try {
    return healthOf(await gatherHealth(reader), now)
  } catch {
    return null // couldn't check: keep the stored board rather than guess
  }
}

function schedule(wait: number, latest: Latest) {
  timerAt = Date.now() + wait
  timer = window.setTimeout(async () => {
    const { todos, saved, offer, key, pkey } = latest.current
    try {
      const now = new Date()
      const health = await freshHealth(now)
      const draft = { ...draftOf(todos, saved, now), health }
      await writeWhole<Widget>('widget.json', (cur) => {
        const next = fit(mergeWidget(cur, draft, offer))
        return sameWidget(cur, next) ? null : next
      })
      lastKey = key
      lastPKey = pkey
      lastWrite = Date.now()
      timer = undefined
      // something changed while writing: go again (the effect only runs on a new change)
      if (latest.current.key !== lastKey) schedule(FIRST_WAIT, latest)
      else if (latest.current.pkey !== lastPKey) schedule(PRICE_EVERY, latest)
    } catch {
      // offline, rate-limited or a write clash: try again later
      timer = undefined
      schedule(RETRY, latest)
    }
  }, wait)
}
