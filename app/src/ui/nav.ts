import { useEffect, useState } from 'react'

export type PageId = 'todo' | 'portfolio' | 'finance' | 'map' | 'world' | 'schedule' | 'settings' | 'glance'
const PAGES: PageId[] = ['todo', 'portfolio', 'finance', 'map', 'world', 'schedule', 'settings', 'glance']

function fromHash(): PageId | null {
  const h = location.hash.replace(/^#\/?/, '').split('/')[0] as PageId
  return PAGES.includes(h) ? h : null
}

/** Section → full page lives in the URL hash, so the browser Back button (and iPhone back swipe) closes it. */
export function usePage(): [PageId | null, (p: PageId | null) => void] {
  const [page, setPage] = useState<PageId | null>(fromHash)
  useEffect(() => {
    const on = () => setPage(fromHash())
    window.addEventListener('popstate', on)
    window.addEventListener('hashchange', on)
    return () => {
      window.removeEventListener('popstate', on)
      window.removeEventListener('hashchange', on)
    }
  }, [])
  const go = (p: PageId | null) => {
    if (p) {
      if (fromHash()) history.replaceState({ jarvis: true }, '', `#/${p}`)
      else history.pushState({ jarvis: true }, '', `#/${p}`)
      setPage(p)
    } else if (history.state?.jarvis) {
      history.back()
    } else {
      history.replaceState(null, '', location.pathname + location.search)
      setPage(null)
    }
  }
  return [page, go]
}
