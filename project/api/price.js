// The price and filings service behind the password lock: every /api/* path is sent here by
// vercel.json (e.g. /api/fx → /api/price?route=fx) and answered by the same plain code the
// Mac dev server and Jarvis use (api/_lib/proxy.js). Market-data rules live there: source and
// time on every price, gaps stay gaps, >60% moves flagged suspect, no made-up numbers.
import { handle } from './_lib/proxy.js'

/** Rebuild the original /api/... path from the rewrite's `route` parameter. */
export function originalRequest(request) {
  const url = new URL(request.url)
  const route = url.searchParams.get('route')
  if (route !== null) {
    url.pathname = `/api/${route.replace(/^\/+/, '')}`
    url.searchParams.delete('route')
  }
  return new Request(url, { method: request.method, headers: request.headers })
}

export default {
  async fetch(request) {
    const res = await handle(originalRequest(request))
    // share good answers between devices for the same time the browser may keep them
    // (Vercel's CDN; the lock runs before the cache, so nothing is served unlocked)
    const max = /max-age=(\d+)/.exec(res.headers.get('Cache-Control') || '')
    if (res.status === 200 && max) {
      const out = new Response(res.body, res)
      out.headers.set('Vercel-CDN-Cache-Control', `max-age=${max[1]}`)
      return out
    }
    return res
  },
}
