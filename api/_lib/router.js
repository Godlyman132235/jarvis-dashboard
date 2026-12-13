// One entry point for every /api/* request outside Vercel (the Mac helper and the dev server):
// the House PTR reader first (it needs a PDF library), everything else to the price proxy.
// On Vercel each has its own function (api/house/ptr.js, api/price.js), so proxy.js stays light.
import { handle } from './proxy.js'
import { handlePtr } from './ptr.js'
import { handleFeeds } from './feeds.js'

export function handleApi(request) {
  const path = new URL(request.url).pathname
  if (path === '/api/house/ptr') return handlePtr(request)
  // the friend's feed link: off unless FEEDS_TOKEN is set (api/_lib/feeds.js)
  if (path === '/api/feeds') return handleFeeds(request, globalThis.process?.env ?? {})
  return handle(request)
}
