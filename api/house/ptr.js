// Vercel function: GET /api/house/ptr?year=YYYY&doc=NNNNNNNN  (see api/_lib/ptr.js).
// vercel.json sends exactly this path here before the catch-all /api/* → api/price rewrite.
import { handlePtr } from '../_lib/ptr.js'

export default {
  async fetch(request) {
    return handlePtr(request)
  },
}
