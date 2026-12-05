import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkDay } from '../jobs/check-summaries.mjs'

const W = '2026-11-29T09:16:46.919Z'
const stories = [{ id: 's1abc', articles: [{ outlet: 'sbs', url: 'https://www.sbs.com.au/a' }, { outlet: 'abc', url: 'https://www.abc.net.au/b' }] }]
const LONG = Array.from({ length: 200 }, (_, i) => (i % 25 === 24 ? 'reported.' : 'word')).join(' ')
const good = { short: 'A fact, according to SBS.', long: LONG, framing: null, sentiment: 0.1, sentimentReason: 'Reported deal.', sources: [{ outlet: 'SBS News', url: 'https://www.sbs.com.au/a' }], written: W }
const day = (item) => ({ written: W, items: { s1abc: item } })

test('a correct day file passes', () => {
  assert.deepEqual(checkDay(day(good), stories), [])
  assert.deepEqual(checkDay(day({ short: 'x', long: LONG, sources: good.sources, written: W })), [])
  const web = [...good.sources, { outlet: 'Associated Press', url: 'https://apnews.com/article/x' }]
  assert.deepEqual(checkDay(day({ ...good, sources: web }), stories), [])
})

test('the 29 Nov shifted item is caught (sentiment in framing, reason in sentiment, indices in reason, no sources)', () => {
  const shifted = { ...good, framing: 0.1, sentiment: 'SBS reports a deal.', sentimentReason: [1], sources: [] }
  const p = checkDay(day(shifted), stories).join('\n')
  assert.match(p, /"framing" must be/)
  assert.match(p, /"sentiment" must be a number/)
  assert.match(p, /"sentimentReason" must be text/)
  assert.match(p, /"sources" must list 1-12/)
})

test('sources need one of the story\'s own articles; extra web pages must be https', () => {
  let p = checkDay(day({ ...good, sources: [{ outlet: 'X', url: 'https://elsewhere.example/z' }] }), stories)
  assert.equal(p.length, 1)
  assert.match(p[0], /own articles/)
  p = checkDay(day({ ...good, sources: [...good.sources, { outlet: 'X', url: 'http://plain.example/z' }] }), stories)
  assert.equal(p.length, 1)
  assert.match(p[0], /https web page/)
})

test('every story needs a ~200-word long summary (150-260 words)', () => {
  assert.match(checkDay(day({ ...good, long: null })).join('\n'), /"long" must be text/)
  assert.match(checkDay(day({ ...good, long: 'Two sentences only. That is all.' })).join('\n'), /6 words; it must be 150-260/)
  assert.match(checkDay(day({ ...good, long: `${LONG} ${LONG}` })).join('\n'), /400 words/)
})

test('limits and keys: short over 400, sentiment out of range, unknown key, bad id', () => {
  const p = checkDay({ written: W, items: { BAD: { ...good, short: 'x'.repeat(401), sentiment: 1.5, extra: 1 } } }).join('\n')
  assert.match(p, /story id/)
  assert.match(p, /"short" must be text, 1-400/)
  assert.match(p, /-1 to 1/)
  assert.match(p, /unexpected key "extra"/)
})

test('paywalled sources are refused (Sahaj reads free news only)', () => {
  const paid = [...good.sources, { outlet: 'AFR', url: 'https://www.afr.com/markets/x' }]
  const p = checkDay(day({ ...good, sources: paid }), stories)
  assert.equal(p.length, 1)
  assert.match(p[0], /behind a paywall/)
  const premium = [...good.sources, { outlet: 'Washington Examiner', url: 'https://www.washingtonexaminer.com/premium/1/x/' }]
  assert.match(checkDay(day({ ...good, sources: premium }), stories).join('\n'), /behind a paywall/)
})
