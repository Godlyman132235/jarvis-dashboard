import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { plan } from '../tauri/install-app.mjs'

test('the new Mac app replaces the one Sahaj has, under its name, and leaves one app', () => {
  assert.deepEqual(plan(['Dashboard', 'Jarvis']), { target: 'Dashboard', putAway: ['Jarvis'] }) // 23 Dec 2026: the Dock opened the old one
  assert.deepEqual(plan(['Dashboard']), { target: 'Dashboard', putAway: [] })
  assert.deepEqual(plan(['Jarvis']), { target: 'Jarvis', putAway: [] })
  assert.deepEqual(plan([]), { target: 'Jarvis', putAway: [] })
})

test('npm run mac:install goes through it', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../tauri/package.json', import.meta.url), 'utf8'))
  assert.equal(scripts['install-app'], 'npm run build && node install-app.mjs')
})
