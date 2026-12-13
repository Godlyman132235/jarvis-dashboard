// The friend's read-only feed link (api/_lib/feeds.js): shared job files only, never Sahaj's own data.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { feedAllowed, handleFeeds, clearFeedCache } from '../api/_lib/feeds.js'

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
  for (const path of ['news/stories.json', 'news/outlets.json', 'news/meta.json', 'map/meta.json', 'map/layers/natural.geojson', 'map/layers/war-zones.geojson', 'research/stocks.json']) {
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
    'requests/r1abc.json', 'alerts/state.json', 'alerts/settings.json', 'widget.json', 'reminders/plan.json',
    'news/summaries/2026-12-13.json', 'jarvis/index.json', 'cards/c1.json', 'README.md',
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

test('is off without FEEDS_TOKEN (Sahaj’s own site)', async () => {
  const gh = fakeGitHub()
  const res = await handleFeeds(req('news/stories.json'), {}, gh.f)
  assert.equal(res.status, 503)
  assert.match((await res.json()).error, /not turned on/)
  assert.equal(gh.calls.length, 0)
})

test('only GET; a bad FEEDS_REPO is refused', async () => {
  const gh = fakeGitHub()
  assert.equal((await handleFeeds(req('news/stories.json', 'POST'), env, gh.f)).status, 405)
  assert.equal((await handleFeeds(req('news/stories.json'), { ...env, FEEDS_REPO: 'x/../y' }, gh.f)).status, 500)
  assert.equal((await handleFeeds(req('news/stories.json'), { ...env, FEEDS_REPO: 'someone' }, gh.f)).status, 500)
  assert.equal(gh.calls.length, 0)
  const ok = await handleFeeds(req('news/stories.json'), { ...env, FEEDS_REPO: 'other-owner/feeds' }, gh.f)
  assert.equal(ok.status, 200)
  assert.equal(gh.calls[0].url, 'https://api.github.com/repos/other-owner/feeds/contents/news/stories.json')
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
  await handleFeeds(req('news/stories.json'), env, gh.f)
  await handleFeeds(req('news/stories.json'), env, gh.f)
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
