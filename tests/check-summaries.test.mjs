import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkDay } from '../jobs/check-summaries.mjs'

const W = '2026-11-29T09:16:46.919Z'
const stories = [{ id: 's1abc', articles: [{ outlet: 'afr', url: 'https://www.afr.com/a' }, { outlet: 'abc', url: 'https://www.abc.net.au/b' }] }]
const good = { short: 'A fact, according to AFR.', long: null, framing: null, sentiment: 0.1, sentimentReason: 'Reported deal.', sources: [{ outlet: 'AFR', url: 'https://www.afr.com/a' }], written: W }
const day = (item) => ({ written: W, items: { s1abc: item } })

test('a correct day file passes', () => {
  assert.deepEqual(checkDay(day(good), stories), [])
  assert.deepEqual(checkDay(day({ short: 'x', sources: good.sources, written: W })), [])
})

test('the 29 Nov shifted item is caught (sentiment in framing, reason in sentiment, indices in reason, no sources)', () => {
  const shifted = { ...good, framing: 0.1, sentiment: 'AFR reports a deal.', sentimentReason: [1], sources: [] }
  const p = checkDay(day(shifted), stories).join('\n')
  assert.match(p, /"framing" must be/)
  assert.match(p, /"sentiment" must be a number/)
  assert.match(p, /"sentimentReason" must be text/)
  assert.match(p, /"sources" must list at least one/)
})

test('a source that is not one of the story\'s own articles is caught', () => {
  const p = checkDay(day({ ...good, sources: [{ outlet: 'X', url: 'https://elsewhere.example/z' }] }), stories)
  assert.equal(p.length, 1)
  assert.match(p[0], /not one of this story's articles/)
})

test('limits and keys: short over 400, sentiment out of range, unknown key, bad id', () => {
  const p = checkDay({ written: W, items: { BAD: { ...good, short: 'x'.repeat(401), sentiment: 1.5, extra: 1 } } }).join('\n')
  assert.match(p, /story id/)
  assert.match(p, /"short" must be text, 1-400/)
  assert.match(p, /-1 to 1/)
  assert.match(p, /unexpected key "extra"/)
})
