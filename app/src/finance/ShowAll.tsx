// Long lists show a short first page plus a "Show all N" button, so only the page scrolls
// (no small scroll box inside a scrolling page for the cursor or finger to get stuck in).
import { useState } from 'react'

/** Hiding only 1 or 2 rows isn't worth a button: a list that barely overflows shows everything. */
const SLACK = 2

/** What to render: the first `first` rows while collapsed, all of them once open. */
export function sliceShowAll<T>(items: T[], first: number, open: boolean): { shown: T[]; hidden: number; collapsible: boolean } {
  const extra = items.length - first
  if (extra <= SLACK) return { shown: items, hidden: 0, collapsible: false }
  return open ? { shown: items, hidden: 0, collapsible: true } : { shown: items.slice(0, first), hidden: extra, collapsible: true }
}

export interface ShowAll<T> {
  shown: T[]
  /** rows left out while collapsed (0 when open or when everything fits) */
  hidden: number
  open: boolean
  total: number
  toggle: () => void
}

/** `resetKey` (filter, tab, symbol) collapses the list again when it changes. */
export function useShowAll<T>(items: T[], first = 8, resetKey?: string): ShowAll<T> {
  const [s, setS] = useState({ open: false, key: resetKey })
  let want = s.open
  if (s.key !== resetKey) {
    setS({ open: false, key: resetKey })
    want = false
  }
  const { shown, hidden, collapsible } = sliceShowAll(items, first, want)
  return { shown, hidden, open: want && collapsible, total: items.length, toggle: () => setS((p) => ({ ...p, open: !p.open })) }
}

/** Renders nothing when everything fits. */
export function ShowAllButton({ list }: { list: Pick<ShowAll<unknown>, 'hidden' | 'open' | 'total' | 'toggle'> }) {
  if (!list.hidden && !list.open) return null
  return (
    <button type="button" aria-expanded={list.open} onClick={list.toggle}
      className="min-h-9 w-full border-t border-rule text-[12px] text-mute hover:text-arc-hot pointer-coarse:min-h-11">
      {list.open ? 'Show fewer' : `Show all ${list.total.toLocaleString('en-US')}`}
    </button>
  )
}
