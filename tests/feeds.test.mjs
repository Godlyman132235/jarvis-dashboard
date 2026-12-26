// The friend's read-only feed link (api/_lib/feeds.js): shared job files only, never Sahaj's own data.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { feedAllowed, handleFeeds, clearFeedCache, scrub } from '../api/_lib/feeds.js'

const TOKEN = 'github_pat_FEEDS_SECRET_123'
const env = { FEEDS_TOKEN: TOKEN }
const req = (path, method = 'GET') => new Request(`https://dash.example/api/feeds${path === null ? '' : `?path=${encodeURIComponent(path)}`}`, { method })
const rawReq = (query) => new Request(`https://dash.example/api/feeds?${query}`)

function fakeGitHub(answer = () => new Response('{"ok":true}', { status: 200 })) {
  const calls = []
  const f = async (url, init) => {
    calls.push({ url, init })
    return answer(url, init)
  }
  return { f, calls }
}

beforeEach(() => clearFeedCache())

test('serves each shared file from jarvis-data with the token, raw', async () => {
  for (const path of ['news/outlets.json', 'news/meta.json', 'map/meta.json', 'map/layers/natural.geojson', 'map/layers/war-zones.geojson', 'market/insiders/companies.json', 'market/insiders/politicians.json']) {
    clearFeedCache()
    const gh = fakeGitHub()
    const res = await handleFeeds(req(path), env, gh.f)
    assert.equal(res.status, 200, path)
    assert.deepEqual(await res.json(), { ok: true })
    assert.equal(gh.calls.length, 1)
    assert.equal(gh.calls[0].url, `https://api.github.com/repos/Godlyman132235/jarvis-data/contents/${path}`)
    assert.equal(gh.calls[0].init.headers.Authorization, `Bearer ${TOKEN}`)
    assert.equal(gh.calls[0].init.headers.Accept, 'application/vnd.github.raw+json')
    assert.match(res.headers.get('Cache-Control'), /^private/)
  }
})

// every file the app syncs (lib/sync.ts) is Sahaj's own: read the list from the code so new ones are covered
const syncCode = readFileSync(new URL('../app/src/lib/sync.ts', import.meta.url), 'utf8')
const synced = [...syncCode.matchAll(/syncFile<[^>]*>\('([^']+)'/g)].map((m) => m[1])

test('refuses every personal file, without asking GitHub', async () => {
  assert.ok(synced.length >= 14, `found ${synced.length} synced files`)
  const personal = [
    ...synced,
    'requests/r1abc.json', 'chats/projects.json', 'chats/portfolio/cmabc123.json', 'alerts/state.json', 'alerts/settings.json', 'widget.json', 'reminders/plan.json',
    'news/summaries/2026-12-13.json', 'jarvis/index.json', 'cards/c1.json', 'README.md',
    // built from Sahaj's holdings and watchlist
    'research/stocks.json',
    'research/investors.json',
    'portfolio/limits.json',
    // quotes and lots are his own; the insiders job's bookkeeping is not for sharing (only companies.json and politicians.json are)
    'market/quotes.json', 'holdings/lots.json', 'market/insiders/state.json', 'market/insiders/reasons.json',
  ]
  for (const path of personal) {
    const gh = fakeGitHub()
    const res = await handleFeeds(req(path), env, gh.f)
    assert.equal(res.status, 403, path)
    assert.equal(gh.calls.length, 0, path)
  }
})

test('refuses tricks: climbing out, odd spelling, extra parts', async () => {
  const tricks = [
    '', '/news/stories.json', 'NEWS/stories.json', 'news/stories.json/', 'news/stories.json?ref=other', 'news/stories.json#x',
    '../todos/items.json', 'news/../todos/items.json', 'map/layers/../../todos/items.json', 'map/layers/..%2f..%2ftodos.geojson',
    'map/layers/.geojson', 'map/layers/Natural.geojson', 'map/layers/a/b.geojson', 'map/layers/x.json', 'map/layers/x.geojson.json',
    'map/layers/' + 'a'.repeat(41) + '.geojson', 'news/stories.json ', ' news/stories.json', 'news\\stories.json', 'research/stocks.json\n',
  ]
  for (const path of tricks) {
    const gh = fakeGitHub()
    const res = await handleFeeds(req(path), env, gh.f)
    assert.equal(res.status, 403, JSON.stringify(path))
    assert.equal(gh.calls.length, 0, JSON.stringify(path))
  }
  for (const q of ['', 'path', 'p=news/stories.json', 'path=%2e%2e%2ftodos%2fitems.json', 'path=news%2fstories.json%00']) {
    const gh = fakeGitHub()
    const res = await handleFeeds(rawReq(q), env, gh.f)
    assert.equal(res.status, 403, q)
    assert.equal(gh.calls.length, 0, q)
  }
  assert.equal(feedAllowed(undefined), false)
  assert.equal(feedAllowed(['news/stories.json']), false)
})

test('stories lose their ticker tags (they come from Sahaj’s holdings and watchlist); nothing else changes', async () => {
  const stories = [
    { id: 's1', title: 'Nvidia beats', section: 'finance', tickers: ['NVDA', 'CBA.AX'], articles: [{ outlet: 'abc', url: 'https://x/1', headline: 'Nvidia beats' }], score: 9 },
    { id: 's2', title: 'Rain', section: 'world', tickers: [], articles: [], score: 1 },
  ]
  const gh = fakeGitHub(() => new Response(JSON.stringify(stories)))
  const res = await handleFeeds(req('news/stories.json'), env, gh.f)
  assert.equal(res.status, 200)
  const out = await res.json()
  assert.deepEqual(out.map((s) => s.tickers), [[], []])
  assert.deepEqual(out.map(({ tickers: _t, ...s }) => s), stories.map(({ tickers: _t, ...s }) => s))
  assert.ok(!JSON.stringify(out).includes('CBA.AX'))
  // and from the memory copy too
  assert.deepEqual((await (await handleFeeds(req('news/stories.json'), env, gh.f)).json()).map((s) => s.tickers), [[], []])
  clearFeedCache()
  assert.equal((await handleFeeds(req('news/stories.json'), env, fakeGitHub(() => new Response('{"not":"a list"}')).f)).status, 502)
})

test('map pins lose "tickers …" details and labels lose "Jarvis"; outlet text is untouched', async () => {
  const layer = { type: 'FeatureCollection', features: [
    { type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2] }, properties: { layer: 'economic', title: 'Jarvis film tops box office', detail: 'tickers NVDA BHP.AX', source: 'Jarvis news', sourceUrl: 'https://x' } },
    { type: 'Feature', geometry: { type: 'Point', coordinates: [3, 4] }, properties: { layer: 'natural', title: 'M5 quake', detail: 'depth 10 km', source: 'USGS' } },
  ] }
  const gh = fakeGitHub(() => new Response(JSON.stringify(layer)))
  const out = await (await handleFeeds(req('map/layers/economic.geojson'), env, gh.f)).json()
  assert.equal(out.features[0].properties.detail, null)
  assert.equal(out.features[0].properties.source, 'Dashboard news')
  assert.equal(out.features[0].properties.title, 'Jarvis film tops box office')
  assert.deepEqual(out.features[1], layer.features[1])
  assert.ok(!JSON.stringify(out).includes('NVDA'))
  const meta = scrub({ layers: { economic: { source: 'Jarvis news (Phase 5)' }, hotspots: { source: "Jarvis's score" } }, avNote: 'no articles matched Jarvis news' })
  assert.deepEqual(meta, { layers: { economic: { source: 'Dashboard news (Phase 5)' }, hotspots: { source: 'Dashboard score' } }, avNote: 'no articles matched Dashboard news' })
})

test('the insider files are market-wide: scrub() hands them over exactly as written', async () => {
  const companies = { built: '2026-12-18T01:00:00Z', source: 'SEC EDGAR Form 4', from: '2026-12-01', unread: 0, note: null, trades: [
    { acc: '0001696841-26-000022', cik: 1696841, ticker: 'ACME', company: 'Jarvis Holdings', who: 'Jarvis Smith', role: 'Director', group: 'director', side: 'buy', date: '2026-12-16', filed: '2026-12-18', shares: 1000, price: 12.5, value: 12500 },
  ] }
  const politicians = { built: '2026-12-18T01:00:00Z', source: 'US House Clerk periodic transaction reports', from: '2026-12-01', unread: 1, note: 'one report unreadable', reports: [
    { doc: '20034567', year: 2026, filed: '2026-12-15', name: 'Hon. Jane Doe', district: 'CA12', scanned: false, trades: [
      { ticker: 'NVDA', cik: 1045810, asset: 'NVIDIA Corporation', kind: 'ST', type: 'buy', date: '2026-12-10', min: 1001, max: 15000, owner: 'self', note: null },
      { ticker: null, cik: null, asset: 'Private fund', kind: null, type: null, date: null, min: null, max: null, owner: null, note: 'tickers NVDA' },
    ] },
  ] }
  assert.deepEqual(scrub(companies), companies)
  assert.deepEqual(scrub(politicians), politicians)
  for (const [path, data] of [['market/insiders/companies.json', companies], ['market/insiders/politicians.json', politicians]]) {
    const res = await handleFeeds(req(path), env, fakeGitHub(() => new Response(JSON.stringify(data))).f)
    assert.equal(res.status, 200, path)
    assert.deepEqual(await res.json(), data, path)
  }
})

test('is off without FEEDS_TOKEN (Sahaj’s own site)', async () => {
  const gh = fakeGitHub()
  const res = await handleFeeds(req('news/stories.json'), {}, gh.f)
  assert.equal(res.status, 503)
  assert.match((await res.json()).error, /not turned on/)
  assert.equal(gh.calls.length, 0)
})

test('only GET; a bad FEEDS_REPO is refused', async () => {
  const gh = fakeGitHub()
  assert.equal((await handleFeeds(req('news/outlets.json', 'POST'), env, gh.f)).status, 405)
  assert.equal((await handleFeeds(req('news/outlets.json'), { ...env, FEEDS_REPO: 'x/../y' }, gh.f)).status, 500)
  assert.equal((await handleFeeds(req('news/outlets.json'), { ...env, FEEDS_REPO: 'someone' }, gh.f)).status, 500)
  assert.equal(gh.calls.length, 0)
  const ok = await handleFeeds(req('news/outlets.json'), { ...env, FEEDS_REPO: 'other-owner/feeds' }, gh.f)
  assert.equal(ok.status, 200)
  assert.equal(gh.calls[0].url, 'https://api.github.com/repos/other-owner/feeds/contents/news/outlets.json')
})

test('GitHub problems: never echo the token, never pass on a non-JSON file', async () => {
  const cases = [
    [() => new Response('nope', { status: 404 }), 404],
    [() => new Response(`bad credentials ${TOKEN}`, { status: 401 }), 502],
    [() => new Response(`forbidden ${TOKEN}`, { status: 403 }), 502],
    [() => new Response('<html>oops</html>', { status: 200 }), 502],
    [() => { throw new Error(`network ${TOKEN}`) }, 502],
  ]
  for (const [answer, status] of cases) {
    clearFeedCache()
    const res = await handleFeeds(req('news/meta.json'), env, fakeGitHub(answer).f)
    assert.equal(res.status, status)
    const text = await res.text()
    assert.ok(!text.includes(TOKEN), text)
    assert.ok(!text.includes('<html>'), text)
  }
})

test('keeps a short memory copy so GitHub is asked at most once in two minutes per file', async () => {
  const gh = fakeGitHub()
  await handleFeeds(req('news/outlets.json'), env, gh.f)
  await handleFeeds(req('news/outlets.json'), env, gh.f)
  await handleFeeds(req('news/meta.json'), env, gh.f)
  assert.equal(gh.calls.length, 2)
})

test('vercel.json gives /api/feeds its own function before the /api/* catch-all', () => {
  const cfg = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
  const i = cfg.rewrites.findIndex((r) => r.source === '/api/feeds')
  const all = cfg.rewrites.findIndex((r) => r.source === '/api/:path*')
  assert.ok(i >= 0 && i < all)
  assert.deepEqual(cfg.rewrites[i], { source: '/api/feeds', destination: '/api/feeds' })
  assert.ok(existsSync(new URL('../api/feeds.js', import.meta.url)))
})
