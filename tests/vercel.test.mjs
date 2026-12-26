// Hosting config (Vercel Hobby): the lock runs first, /api goes to the price function, the app's
// security headers are kept, and no Cloudflare config is left behind.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

const cfg = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))

test('builds app/ into app/dist', () => {
  assert.equal(cfg.outputDirectory, 'app/dist')
  assert.match(cfg.buildCommand, /^cd app && npm run build$/)
  assert.match(cfg.installCommand, /&& cd app && npm ci/)
})

test('/api/* goes to api/price before the single-page fallback', () => {
  assert.deepEqual(cfg.rewrites.find((r) => r.source === '/api/:path*'), { source: '/api/:path*', destination: '/api/price?route=:path*' })
  assert.deepEqual(cfg.rewrites.at(-1), { source: '/:path*', destination: '/index.html' })
})

test('/api/house/ptr has its own function, listed before the /api/* catch-all', () => {
  const i = cfg.rewrites.findIndex((r) => r.source === '/api/house/ptr')
  const all = cfg.rewrites.findIndex((r) => r.source === '/api/:path*')
  assert.ok(i >= 0 && i < all, 'the PDF reader rewrite comes first')
  assert.deepEqual(cfg.rewrites[i], { source: '/api/house/ptr', destination: '/api/house/ptr' })
  assert.ok(existsSync(new URL('../api/house/ptr.js', import.meta.url)))
  assert.ok(cfg.functions['api/house/ptr.js'].maxDuration >= 15)
})

test('/api/chat has its own function that may stream for 300 s, listed before the /api/* catch-all', () => {
  const i = cfg.rewrites.findIndex((r) => r.source === '/api/chat')
  assert.ok(i >= 0 && i < cfg.rewrites.findIndex((r) => r.source === '/api/:path*'))
  assert.equal(cfg.rewrites[i].destination, '/api/chat')
  assert.ok(existsSync(new URL('../api/chat.js', import.meta.url)))
  assert.equal(cfg.functions['api/chat.js'].maxDuration, 300)
})

test('the root install brings pdfjs-dist (the function resolves it from the repo root)', () => {
  assert.match(cfg.installCommand, /^npm ci --omit=dev[^&]*&& cd app && npm ci/)
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.match(pkg.dependencies['pdfjs-dist'], /^\d+\.\d+\.\d+$/) // exact version, runtime dependency
})

test('security headers moved from Cloudflare _headers', () => {
  const h = Object.fromEntries(cfg.headers[0].headers.map((x) => [x.key, x.value]))
  assert.equal(cfg.headers[0].source, '/(.*)')
  for (const part of ["default-src 'self'", "script-src 'self'", 'connect-src \'self\' https://api.github.com', 'https://photon.komoot.io', "frame-ancestors 'none'", "object-src 'none'"]) assert.ok(h['Content-Security-Policy'].includes(part), part)
  assert.equal(h['X-Frame-Options'], 'DENY')
  assert.equal(h['X-Content-Type-Options'], 'nosniff')
})

test('the lock is the root middleware.js; no Cloudflare config left', () => {
  assert.match(readFileSync(new URL('../middleware.js', import.meta.url), 'utf8'), /from '\.\/api\/_lib\/lock\.js'/)
  for (const gone of ['../wrangler.toml', '../functions', '../worker', '../app/public/_headers']) assert.equal(existsSync(new URL(gone, import.meta.url)), false, gone)
})
