// The Mac app's first page: check that the live site answers, then open it. Offline → Retry.
// A "no-cors" request succeeds for any answer from the site (even the password page) and fails
// only when the site can't be reached at all.
// PLACEHOLDER until the Vercel address is known (same value as SITE in src-tauri/src/summary.rs)
const SITE = 'https://jarvis-site.invalid/'
const title = document.getElementById('title')
const why = document.getElementById('why')
const retry = document.getElementById('retry')

async function go() {
  title.textContent = 'Opening Jarvis…'
  why.textContent = 'Checking the connection.'
  retry.hidden = true
  try {
    const ctrl = new AbortController()
    const t = setTimeout(() => ctrl.abort(), 8000)
    await fetch(SITE + 'manifest.webmanifest', { mode: 'no-cors', cache: 'no-store', signal: ctrl.signal })
    clearTimeout(t)
    location.replace(SITE + (location.hash || ''))
  } catch {
    title.textContent = "Can't reach Jarvis"
    why.textContent = 'Check the Wi-Fi, then press Retry. Jarvis opens the live site, so it needs the internet.'
    retry.hidden = false
    retry.focus()
  }
}
retry.addEventListener('click', go)
window.addEventListener('online', go)
go()
