// Read-only feed link for the friend's Dashboard (docs/friend-edition.md). It hands over a fixed list
// of shared, non-personal files from Sahaj's jarvis-data, written by plain-code jobs:
//   news/stories.json, news/outlets.json, news/meta.json, map/meta.json, map/layers/<id>.geojson
//   market/insiders/companies.json, market/insiders/politicians.json
// (cleaned by scrub() below)
// The two insider files are market-wide (every US company's insiders, every House member's report) and are
// never filtered by Sahaj's holdings or watchlist, so they say nothing about him; scrub() leaves them as written.
// market/insiders/state.json (the job's own bookkeeping) is NOT shared, nor market/insiders/reasons.json
// (which trades get possible reasons follows his holdings and watchlist).
// and NOTHING else: never to-dos, habits, schedule, holdings, watchlist, asks, alerts, reminders,
// the widget file, or Claude's summaries. Also never research/stocks.json or research/investors.json: they have one entry for each
// stock Sahaj holds or watches, and story `tickers` are tagged from those same lists (his app re-tags
// stories from his own holdings and watchlist). The list below is the safeguard, because a GitHub token
// cannot be limited to folders. The token (FEEDS_TOKEN: fine-grained, Contents read-only, jarvis-data
// only) lives only in the friend's Vercel project's environment variables; it is never sent to the
// browser and never appears in an answer. Sahaj's own project sets no FEEDS_TOKEN, so there it is off.
// The password lock (middleware.js) runs before this, like every /api path.

const EXACT = new Set(['news/stories.json', 'news/outlets.json', 'news/meta.json', 'map/meta.json', 'market/insiders/companies.json', 'market/insiders/politicians.json'])
const LAYER = /^map\/layers\/[a-z0-9-]{1,40}\.geojson$/
const REPO = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/
const DEFAULT_REPO = 'Godlyman132235/jarvis-data'
const TTL = 2 * 60_000 // the jobs write every 2 h at most; a short memory cache spares GitHub
const MAX_BYTES = 20 * 1024 * 1024

/** true only for the shared files listed above (exact names; map layers by a strict pattern). */
export function feedAllowed(path) {
  return typeof path === 'string' && (EXACT.has(path) || LAYER.test(path))
}

const json = (body, status) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })

/**
 * Take Sahaj's traces out of a shared file before it leaves: ticker tags (stories' `tickers`, map
 * pins' "tickers …" detail) come from his holdings and watchlist, and job labels say "Jarvis".
 * Headlines and other text from outlets are left exactly as written.
 */
export function scrub(value, key = '') {
  if (Array.isArray(value)) return key === 'tickers' ? [] : value.map((v) => scrub(v))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, k)]))
  if (typeof value === 'string') {
    if (key === 'detail' && /^tickers /.test(value)) return null
    if (key === 'source' || key === 'avNote') return value.replace(/\bJarvis(?:'s)?\b/g, 'Dashboard')
  }
  return value
}

const cache = new Map()
/** for tests */
export const clearFeedCache = () => cache.clear()

/** GET /api/feeds?path=<one of the shared files> */
export async function handleFeeds(request, env, fetchImpl = fetch) {
  if (request.method !== 'GET') return json({ error: 'GET only' }, 405)
  if (!env.FEEDS_TOKEN) return json({ error: 'the feed link is not turned on for this site (FEEDS_TOKEN)' }, 503)
  const repo = env.FEEDS_REPO || DEFAULT_REPO
  if (!REPO.test(repo)) return json({ error: 'the feed link is set up wrongly (FEEDS_REPO)' }, 500)
  const path = new URL(request.url).searchParams.get('path')
  if (!feedAllowed(path)) return json({ error: 'not a shared file' }, 403)

  const hit = cache.get(path)
  let body = hit && Date.now() - hit.at < TTL ? hit.body : null
  if (body === null) {
    let res
    try {
      res = await fetchImpl(`https://api.github.com/repos/${repo}/contents/${path}`, {
        headers: {
          Authorization: `Bearer ${env.FEEDS_TOKEN}`,
          Accept: 'application/vnd.github.raw+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'dashboard-feeds',
        },
      })
    } catch {
      return json({ error: 'GitHub could not be reached' }, 502)
    }
    if (res.status === 404) return json({ error: 'not written yet' }, 404)
    if (res.status === 401) return json({ error: 'the feed token was refused (it may have expired)' }, 502)
    if (!res.ok) return json({ error: `GitHub answered ${res.status}` }, 502)
    body = await res.text()
    if (body.length > MAX_BYTES) return json({ error: 'file too large' }, 502)
    let data
    try {
      data = JSON.parse(body)
    } catch {
      return json({ error: 'not a JSON file' }, 502)
    }
    if (path === 'news/stories.json' && !Array.isArray(data)) return json({ error: 'stories file has an unexpected shape' }, 502)
    body = JSON.stringify(scrub(data))
    cache.set(path, { at: Date.now(), body })
  }
  // private: the browser may keep it briefly; Vercel's shared cache never stores it
  return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=60' } })
}
