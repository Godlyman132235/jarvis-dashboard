import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { installMacLinks } from './lib/maclinks'
import './index.css'

// Mac app: plain clicks on outside links open the browser (see lib/maclinks.ts)
installMacLinks()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary label="Jarvis">
      <App />
    </ErrorBoundary>
  </StrictMode>,
)

// Offline cache (PWA). Only in the built app, so dev reloads stay fresh; not inside the Mac app
// (its window identifies itself as "JarvisMac"), where a stale cached shell would hide updates.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !/JarvisMac/.test(navigator.userAgent)) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => {
    /* no offline cache this time; the app still works online */
  }))
}
