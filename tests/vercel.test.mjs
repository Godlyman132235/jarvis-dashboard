// Hosting config (Vercel Hobby): the lock runs first, /api goes to the price function, the app's
// security headers are kept, and no Cloudflare config is left behind.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

const cfg = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))

test('builds app/ into app/dist', () => {
  assert.equal(cfg.outputDirectory, 'app/dist')
  assert.match(cfg.buildCommand, /--prefix app/)
  assert.match(cfg.installCommand, /--prefix app/)
})

test('/api/* goes to api/price before the single-page fallback', () => {
  assert.deepEqual(cfg.rewrites[0], { source: '/api/:path*', destination: '/api/price?route=:path*' })
  assert.deepEqual(cfg.rewrites.at(-1), { source: '/:path*', destination: '/index.html' })
})

test('security headers moved from Cloudflare _headers', () => {
  const h = Object.fromEntries(cfg.headers[0].headers.map((x) => [x.key, x.value]))
  assert.equal(cfg.headers[0].source, '/(.*)')
  for (const part of ["default-src 'self'", "script-src 'self'", 'connect-src \'self\' https://api.github.com', "frame-ancestors 'none'", "object-src 'none'"]) assert.ok(h['Content-Security-Policy'].includes(part), part)
  assert.equal(h['X-Frame-Options'], 'DENY')
  assert.equal(h['X-Content-Type-Options'], 'nosniff')
})

test('the lock is the root middleware.js; no Cloudflare config left', () => {
  assert.match(readFileSync(new URL('../middleware.js', import.meta.url), 'utf8'), /from '\.\/api\/_lib\/lock\.js'/)
  for (const gone of ['../wrangler.toml', '../functions', '../worker', '../app/public/_headers']) assert.equal(existsSync(new URL(gone, import.meta.url)), false, gone)
})
