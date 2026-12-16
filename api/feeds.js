// Vercel function: GET /api/feeds?path=...  (see api/_lib/feeds.js). Only the friend's Dashboard
// project turns it on (FEEDS_TOKEN). vercel.json sends exactly this path here before the catch-all
// /api/* → api/price rewrite.
import { handleFeeds } from './_lib/feeds.js'

export default {
  async fetch(request) {
    return handleFeeds(request, process.env)
  },
}
