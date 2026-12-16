// The iPhone widget's logic (widgets/jarvis.js), run on the Mac without Scriptable:
// rows that fit, "private" hides amounts, old data is never shown as fresh, hostile text.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const src = readFileSync(new URL('../widgets/jarvis.js', import.meta.url), 'utf8')
// everything above the run line (top-level await is Scriptable-only)
const code = src.slice(0, src.indexOf('// RUN'))
const ctx = { module: { exports: {} } }
vm.runInNewContext(code, ctx)
const W = ctx.module.exports

const NOW = Date.parse('2026-11-26T14:00:00+08:00')
const base = {
  v: 1,
  written: '2026-11-26T13:30:00+08:00',
  portfolio: { aud: 1512.4, usd: 993.63, pctToday: 0.43, asOf: '2026-11-26T05:00:00Z', stale: false },
  blocks: [
    { title: 'Study', start: '2026-11-26T13:30:00+08:00', end: '2026-11-26T15:00:00+08:00', category: 'Study', routine: false },
    { title: 'Sleep', start: '2026-11-26T22:00:00+08:00', end: '2026-11-27T07:45:00+08:00', category: 'Rest', routine: true },
    { title: 'Gym', start: '2026-11-27T08:00:00+08:00', end: '2026-11-27T09:00:00+08:00', category: 'Health', routine: false },
  ],
  todos: Array.from({ length: 8 }, (_, i) => ({ title: `Task ${i}`, due: '2026-11-26', p: 1 })),
  headline: { title: '<b>Big</b>\nnews', outlet: 'BBC News', section: 'world' },
  health: { news: { status: 'ok', label: 'x' }, map: { status: 'warn', label: 'y' } },
}

test('large: portfolio, now/next from blocks, rows that fit, clean headline, dots', () => {
  const p = W.plan(base, { family: 'large', now: NOW, screenHeight: 932 })
  assert.equal(p.portfolio.aud, 'A$1,512')
  assert.equal(p.portfolio.usd, 'US$994')
  assert.equal(p.portfolio.pct, '▲0.4%')
  // every number comes with its price time (13:00 Perth on the same day)
  assert.equal(p.portfolio.asOf, 'prices 1pm')
  assert.equal(W.pricesAt('2026-11-20T08:00:00Z', NOW), 'prices Fri 4pm')
  assert.equal(W.pricesAt(undefined, NOW), null)
  assert.equal(p.tone, 'fresh')
  assert.deepEqual({ ...p.now }, { title: 'Study', until: '3pm' })
  assert.deepEqual({ ...p.next }, { title: 'Gym', at: 'tmrw 8am' })
  assert.equal(p.todos.length, 5)
  assert.equal(p.moreTodos, 3)
  assert.equal(p.headline.title, 'Big news')
  assert.equal(p.dots.length, 8)
  assert.equal(p.dots[1].status, 'warn')
  assert.equal(p.dots[3].status, 'off')
  // a smaller phone fits fewer rows
  assert.equal(W.plan(base, { family: 'large', now: NOW, screenHeight: 667 }).todos.length, 4)
})

test('small and medium show less; lock screen is one line', () => {
  assert.equal(W.plan(base, { family: 'small', now: NOW }).todos.length, 0)
  assert.equal(W.plan(base, { family: 'medium', now: NOW }).todos.length, 2)
  assert.equal(W.plan(base, { family: 'medium', now: NOW }).headline, null)
  const lock = W.lockLine(W.plan(base, { family: 'accessoryRectangular', now: NOW }))
  assert.equal(lock, 'A$1,512 ▲0.4%')
  assert.doesNotMatch(lock, /\n/)
})

test('"private" hides every amount', () => {
  const p = W.plan(base, { family: 'large', now: NOW, private: true })
  const all = JSON.stringify(p) + W.lockLine(p)
  assert.doesNotMatch(all, /1,512|994|1512/)
  assert.equal(p.portfolio.aud, 'A$•••')
  assert.equal(p.portfolio.usd, null)
})

test('old data is never shown as fresh', () => {
  assert.equal(W.ageTone('2026-11-26T12:00:00+08:00', NOW), 'amber') // 2 h
  assert.equal(W.ageTone('2026-11-26T07:00:00+08:00', NOW), 'red') // 7 h
  assert.equal(W.ageTone(undefined, NOW), 'red')
  const red = W.plan({ ...base, written: '2026-11-26T07:00:00+08:00' }, { family: 'large', now: NOW })
  assert.equal(red.tone, 'red')
  assert.equal(red.portfolio.old, true)
  const stale = W.plan({ ...base, portfolio: { ...base.portfolio, stale: true } }, { family: 'large', now: NOW })
  assert.equal(stale.portfolio.old, true)
  assert.match(W.lockLine(stale), /old$/)
})

test('missing data says so (never invented)', () => {
  const p = W.plan({ v: 1, written: base.written, portfolio: { ...base.portfolio, usd: null }, blocks: [], todos: [], headline: null, health: null }, { family: 'large', now: NOW })
  assert.equal(p.portfolio.usd, '[NO DATA: no USD rate]')
  assert.equal(p.now, null)
  assert.equal(p.next, null)
  assert.equal(W.plan({}, { family: 'large', now: NOW }).portfolio, null)
  assert.equal(W.plan(null, { family: 'large', now: NOW }).updated, 'not updated yet')
})

test('token expiry warning in the last 14 days', () => {
  assert.deepEqual([...W.plan(base, { family: 'large', now: NOW, expiry: '2026-12-01' }).notes], ['Widget token ends in 5 d'])
  assert.deepEqual([...W.plan(base, { family: 'large', now: NOW, expiry: '2027-06-01' }).notes], [])
  assert.match(W.plan(base, { family: 'large', now: NOW, expiry: '2026-11-01' }).notes[0], /expired/)
})
