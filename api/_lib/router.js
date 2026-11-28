// One entry point for every /api/* request outside Vercel (the Mac helper and the dev server):
// the House PTR reader first (it needs a PDF library), everything else to the price proxy.
// On Vercel each has its own function (api/house/ptr.js, api/price.js), so proxy.js stays light.
import { handle } from './proxy.js'
import { handlePtr } from './ptr.js'

export function handleApi(request) {
  return new URL(request.url).pathname === '/api/house/ptr' ? handlePtr(request) : handle(request)
}
