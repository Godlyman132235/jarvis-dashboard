// Mac app only: a plain click on a link that opens in a new tab (target="_blank") did nothing,
// because the app window never got WebKit's "new window" request for it (only right-click → Open
// Link worked). So we turn that click into a normal navigation instead: the Mac app's navigation
// guard (tauri/src-tauri/src/lib.rs) cancels it and opens the page in the default browser.

export const isMacApp = (ua: string = navigator.userAgent) => /JarvisMac/.test(ua)

interface ClickLike {
  button: number
  defaultPrevented: boolean
  metaKey?: boolean
  ctrlKey?: boolean
  shiftKey?: boolean
  altKey?: boolean
}

/** The web address a click should open in the browser, or null to leave the click alone. */
export function externalLink(a: { href: string; target: string } | null, e: ClickLike, origin: string): string | null {
  if (!a || e.defaultPrevented || e.button !== 0) return null
  if (a.target !== '_blank') return null
  let url: URL
  try {
    url = new URL(a.href) // the browser already made it absolute
  } catch {
    return null
  }
  if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) return null
  if (url.origin === origin) return null // the app's own pages (e.g. Glance "Open Jarvis")
  return url.href
}

/** Installs the click fix once, in the Mac app only. */
export function installMacLinks(doc: Document = document, ua?: string) {
  if (!isMacApp(ua)) return
  doc.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    const href = externalLink(a, e, doc.location.origin)
    if (!href) return
    e.preventDefault()
    doc.location.assign(href)
  })
}
