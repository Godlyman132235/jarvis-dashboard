import { useEffect } from 'react'

/**
 * Shared "a popup is open" flag. Every popup (New task, the block editor, a story, the requests list,
 * a stock page) registers while it is open, so the app-level Esc (blur a field, close the page)
 * stays out of the way and Esc closes only the popup.
 */
let count = 0

export const popupOpen = (): boolean => count > 0

/** Register one open popup; call the returned function to release it. */
export function registerPopup(): () => void {
  count++
  let done = false
  return () => {
    if (done) return
    done = true
    count--
  }
}

/** Put this in a popup: it counts as open while `open` is true. */
export function usePopupOpen(open: boolean): void {
  useEffect(() => (open ? registerPopup() : undefined), [open])
}

type EscEvent = { key: string; preventDefault(): void; stopPropagation(): void; stopImmediatePropagation?(): void }

/** Esc handler for a popup: closes only that popup and keeps the event from reaching anything else. Returns true when it handled Esc. */
export function closeOnEsc(e: EscEvent, close: () => void): boolean {
  if (e.key !== 'Escape') return false
  e.preventDefault()
  e.stopPropagation()
  e.stopImmediatePropagation?.()
  close()
  return true
}

/** What the app-level Esc should do: nothing while a popup is open, else blur a field, else close the page. */
export function appEscAction(o: { typing: boolean; page: string | null; popup: boolean }): 'ignore' | 'blur' | 'close-page' {
  if (o.popup) return 'ignore'
  if (o.typing) return 'blur'
  // the Glance window has nothing to close back to
  return o.page && o.page !== 'glance' ? 'close-page' : 'ignore'
}
