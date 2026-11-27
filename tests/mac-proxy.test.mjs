// The Mac app's local price helper (tauri/proxy/server.mjs): only the Jarvis window may use it,
// it passes the proxy's answers through byte for byte, and its port matches the app and the CSP.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { readFileSync } from 'node:fs'
import { APP_ORIGIN, HOST, PORT, refuse, serve } from '../tauri/proxy/server.mjs'

const ok = { method: 'GET', host: `${HOST}:${PORT}`, origin: APP_ORIGIN, url: '/api/quotes?s=AAPL' }

test('the Jarvis window may read /api/*', () => {
  assert.equal(refuse(ok), null)
  assert.equal(refuse({ ...ok, method: 'HEAD' }), null)
  assert.equal(refuse({ ...ok, method: 'OPTIONS' }), null)
})

test('other pages, look-alike addresses, writes and other paths are refused', () => {
  assert.equal(refuse({ ...ok, origin: 'https://evil.example' }).status, 403)
  assert.equal(refuse({ ...ok, origin: undefined }).status, 403) // e.g. <img src> from a website
  assert.equal(refuse({ ...ok, origin: 'null' }).status, 403)
  assert.equal(refuse({ ...ok, origin: 'tauri://localhost.evil.com' }).status, 403)
  assert.equal(refuse({ ...ok, host: 'evil.example:47321' }).status, 403) // DNS rebinding
  assert.equal(refuse({ ...ok, host: 'localhost:47321' }).status, 403)
  assert.equal(refuse({ ...ok, host: undefined }).status, 403)
  assert.equal(refuse({ ...ok, method: 'POST' }).status, 405)
  assert.equal(refuse({ ...ok, method: 'DELETE' }).status, 405)
  assert.equal(refuse({ ...ok, url: '/etc/passwd' }).status, 404)
  assert.equal(refuse({ ...ok, url: '/apix' }).status, 404)
})

/** A real local server around serve() with a stand-in proxy (no network). */
async function withServer(proxy, fn) {
  const server = http.createServer((q, r) => void serve(q, r, proxy))
  await new Promise((res) => server.listen(0, '127.0.0.1', res))
  const port = server.address().port
  const get = (path, headers = {}, method = 'GET') =>
    new Promise((res, rej) => {
      const req = http.request({ host: '127.0.0.1', port, path, method, headers: { Host: `${HOST}:${PORT}`, Origin: APP_ORIGIN, ...headers } }, (r) => {
        const chunks = []
        r.on('data', (c) => chunks.push(c))
        r.on('end', () => res({ status: r.statusCode, headers: r.headers, body: Buffer.concat(chunks) }))
      })
      req.on('error', rej)
      req.end()
    })
  try {
    await fn(get)
  } finally {
    server.close()
  }
}

test('answers pass through with the CORS header for the app only', async () => {
  const seen = []
  const zip = new Uint8Array([0x50, 0x4b, 3, 4, 0, 255])
  const proxy = async (request) => {
    seen.push(new URL(request.url).pathname + new URL(request.url).search)
    if (request.url.includes('/house/')) return new Response(zip, { headers: { 'Content-Type': 'application/zip' } })
    return new Response(JSON.stringify({ AAPL: { price: 1 } }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=30' } })
  }
  await withServer(proxy, async (get) => {
    const r = await get('/api/quotes?s=AAPL')
    assert.equal(r.status, 200)
    assert.equal(r.headers['access-control-allow-origin'], 'tauri://localhost')
    assert.equal(r.headers['cache-control'], 'max-age=30')
    assert.deepEqual(JSON.parse(r.body), { AAPL: { price: 1 } })
    const z = await get('/api/house/fd?year=2026')
    assert.deepEqual([...z.body], [...zip]) // bytes intact
    assert.deepEqual(seen, ['/api/quotes?s=AAPL', '/api/house/fd?year=2026'])

    const pre = await get('/api/quotes?s=AAPL', {}, 'OPTIONS')
    assert.equal(pre.status, 204)

    const evil = await get('/api/quotes?s=AAPL', { Origin: 'https://evil.example' })
    assert.equal(evil.status, 403)
    assert.equal(evil.headers['access-control-allow-origin'], undefined)
    const rebind = await get('/api/quotes?s=AAPL', { Host: 'attacker.example:47321' })
    assert.equal(rebind.status, 403)
    assert.equal(seen.length, 2) // refused requests never reach the proxy
  })
})

test('a proxy failure is a 502 with a reason, never a made-up answer', async () => {
  await withServer(async () => { throw new Error('upstream 500') }, async (get) => {
    const r = await get('/api/chart?s=AAPL&range=1d')
    assert.equal(r.status, 502)
    assert.equal(JSON.parse(r.body).error, 'upstream 500')
  })
})

test('by default the helper answers the House PDF route itself (checked input) and passes the rest to the price proxy', async () => {
  await withServer(undefined, async (get) => {
    const bad = await get('/api/house/ptr?year=2025&doc=..%2F..%2Fetc')
    assert.equal(bad.status, 400)
    assert.equal(JSON.parse(bad.body).error, 'bad doc id')
    assert.equal(bad.headers['access-control-allow-origin'], 'tauri://localhost')
    const other = await get('/api/nope')
    assert.equal(other.status, 404)
    assert.equal(JSON.parse(other.body).error, 'unknown route')
  })
})

test('the helper port is the same in the app, the CSP and the helper', () => {
  const api = readFileSync(new URL('../app/src/lib/api.ts', import.meta.url), 'utf8')
  assert.match(api, new RegExp(`LOCAL_API = 'http://${HOST}:${PORT}'`))
  const conf = JSON.parse(readFileSync(new URL('../tauri/src-tauri/tauri.conf.json', import.meta.url), 'utf8'))
  assert.match(conf.app.security.csp['connect-src'], new RegExp(`(^| )http://${HOST.replace(/\./g, '\\.')}:${PORT}( |$)`))
  assert.equal(conf.build.frontendDist, '../../app/dist')
  assert.equal(conf.bundle.resources['resources/jarvis-proxy.mjs'], 'proxy/jarvis-proxy.mjs')
  // the page gets no app powers
  const cap = JSON.parse(readFileSync(new URL('../tauri/src-tauri/capabilities/default.json', import.meta.url), 'utf8'))
  assert.deepEqual(cap.permissions, [])
  assert.equal(cap.remote, undefined)
})
