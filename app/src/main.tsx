import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { installMacLinks } from './lib/maclinks'
import './index.css'
import { APP_NAME } from './edition'

// Mac app: plain clicks on outside links open the browser (see lib/maclinks.ts)
installMacLinks()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary label={APP_NAME}>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

// Offline cache (PWA). Only in the built app, so dev reloads stay fresh; not inside the Mac app
// (its window identifies itself as "JarvisMac"), where a stale cached shell would hide updates.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !/JarvisMac/.test(navigator.userAgent)) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {
    /* no offline cache this time; the app still works online */
  }))
}

// New version check. The iPhone Home Screen app is rarely reloaded: iOS just wakes the old page, so
// it can keep showing an old build for days. Each time the app comes back to the screen (at most once
// a minute), compare the live page's script with ours and reload once if a new version is out.
if (import.meta.env.PROD) {
  const mine = (document.querySelector('script[type="module"][src*="/assets/"]') as HTMLScriptElement | null)?.getAttribute('src')
  let last = 0
  const check = async () => {
    if (!mine || document.visibilityState !== 'visible' || Date.now() - last < 60_000) return
    last = Date.now()
    try {
      void navigator.serviceWorker?.getRegistration().then((r) => r?.update())
      const res = await fetch('/', { cache: 'no-store', credentials: 'same-origin' })
      if (!res.ok || res.redirected) return // offline, or the password page: keep what we have
      const live = /<script[^>]+type="module"[^>]+src="(\/assets\/[^"]+)"/.exec(await res.text())?.[1]
      if (live && live !== mine) location.reload()
    } catch {
      /* offline: try again next time */
    }
  }
  document.addEventListener('visibilitychange', () => void check())
  window.addEventListener('pageshow', () => void check())
}
