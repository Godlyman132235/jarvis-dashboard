import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkDay } from '../jobs/check-summaries.mjs'

const W = '2026-11-29T09:16:46.919Z'
const stories = [{ id: 's1abc', articles: [{ outlet: 'sbs', url: 'https://www.sbs.com.au/a' }, { outlet: 'abc', url: 'https://www.abc.net.au/b' }] }]
const LONG = Array.from({ length: 200 }, (_, i) => (i % 25 === 24 ? 'reported.' : 'word')).join(' ')
const good = { short: 'A fact, according to SBS.', long: LONG, framing: null, sentiment: null, sentimentReason: null, sources: [{ outlet: 'SBS News', url: 'https://www.sbs.com.au/a' }], written: W }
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

const words = (n) => Array.from({ length: n }, () => 'word').join(' ')

test('long is BRIEF (50-120 words) or FULL (180-310 words), nothing in between', () => {
  assert.deepEqual(checkDay(day({ ...good, long: words(80) }), stories), [])
  assert.deepEqual(checkDay(day({ ...good, long: words(290) }), stories), [])
  assert.match(checkDay(day({ ...good, long: null })).join('\n'), /"long" must be text/)
  assert.match(checkDay(day({ ...good, long: 'Two sentences only. That is all.' })).join('\n'), /6 words; a BRIEF summary is 50-120 words, a FULL one 180-310/)
  assert.match(checkDay(day({ ...good, long: words(150) })).join('\n'), /150 words/)
  assert.match(checkDay(day({ ...good, long: words(400) })).join('\n'), /400 words/)
})

const A = 'https://www.sbs.com.au/a'
const B = 'https://www.abc.net.au/b'
const per = [{ url: A, outlet: 'SBS News', sentiment: -0.4 }, { url: B, outlet: 'ABC News', sentiment: 0.1 }]
const finGood = { ...good, sentiment: -0.4, sentimentReason: 'Profit fell 12%, the company said.', perSource: per }
const fin = [{ ...stories[0], section: 'finance' }]
// scored by Alpha Vantage already: Claude leaves sentiment and perSource null
const av = [{ ...fin[0], articles: [{ ...fin[0].articles[0], sentiment: 0.2, sentimentBy: 'alphavantage' }, fin[0].articles[1]] }]
// a finance story with n distinct articles
const manyArticles = (n) => [{ id: 's1abc', section: 'finance', articles: Array.from({ length: n }, (_, i) => ({ outlet: `o${i}`, url: `https://news.example/${i}` })) }]
const perFor = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ url: `https://news.example/${from + i}`, outlet: `o${from + i}`, sentiment: 0 }))
const manySources = [{ outlet: 'o1', url: 'https://news.example/1' }]

test('finance stories with no Alpha Vantage score need Claude\'s bearish-bullish read', () => {
  const p = checkDay(day(good), fin).join('\n')
  assert.match(p, /"sentiment" \(-1 bearish .. 1 bullish\) is required/)
  assert.match(p, /"sentimentReason" is required/)
  assert.doesNotMatch(p, /perSource/) // the per-source list is optional now (scores moved to news/scores)
  assert.deepEqual(checkDay(day(finGood), fin), [])
  // sentiment + reason alone are enough: perSource is accepted when it is missing
  assert.deepEqual(checkDay(day({ ...good, sentiment: -0.4, sentimentReason: 'Profit fell 12%, the company said.' }), fin), [])
  // and perSource alone does not replace the story-level read
  const alone = checkDay(day({ ...good, perSource: per }), fin).join('\n')
  assert.match(alone, /"sentiment" \(-1 bearish .. 1 bullish\) is required/)
  assert.match(alone, /"sentimentReason" is required/)
  // scored by Alpha Vantage already: Claude leaves it null
  assert.deepEqual(checkDay(day(good), av), [])
  assert.match(checkDay(day({ ...good, sentiment: 0.3, sentimentReason: 'x' }), av).join('\n'), /use null/)
  // world stories never carry a market score
  assert.match(checkDay(day({ ...good, sentiment: 0.3, sentimentReason: 'x' }), stories).join('\n'), /use null/)
  // an Alpha Vantage article with no usable number does not count as scored
  const avNull = [{ ...fin[0], articles: [{ ...fin[0].articles[0], sentiment: null, sentimentBy: 'alphavantage' }, fin[0].articles[1]] }]
  const notScored = checkDay(day(good), avNull).join('\n')
  assert.match(notScored, /"sentiment" \(-1 bearish .. 1 bullish\) is required/)
  assert.doesNotMatch(notScored, /perSource/) // perSource missing is accepted
  assert.deepEqual(checkDay(day(finGood), avNull), [])
})

test('perSource: optional for a finance story with no Alpha Vantage score (missing or null is accepted); a given list must still be sound', () => {
  const { perSource: _drop, ...noPer } = finGood
  assert.deepEqual(checkDay(day(noPer), fin), []) // missing is accepted
  assert.deepEqual(checkDay(day({ ...finGood, perSource: null }), fin), []) // null is accepted
  // but a list that is given has to cover the story's articles: an empty list does not
  assert.match(checkDay(day({ ...finGood, perSource: [] }), fin).join('\n'), /"perSource" is missing 2 of the story's articles/)
  for (const bad of ['SBS: -0.4', { url: A, outlet: 'SBS News', sentiment: 0 }, 7]) {
    assert.match(checkDay(day({ ...finGood, perSource: bad }), fin).join('\n'), /"perSource" must be a list of up to 30/)
  }
})

test('perSource: every article of the story needs a dot, and the problem names the missing URL', () => {
  const p = checkDay(day({ ...finGood, perSource: [per[0]] }), fin)
  assert.equal(p.length, 1)
  assert.match(p[0], /"perSource" is missing 1 of the story's articles, e\.g\. https:\/\/www\.abc\.net\.au\/b/)
  const p2 = checkDay(day({ ...finGood, perSource: [per[1]] }), fin)
  assert.equal(p2.length, 1)
  assert.match(p2[0], /e\.g\. https:\/\/www\.sbs\.com\.au\/a/)
  // order of entries does not matter
  assert.deepEqual(checkDay(day({ ...finGood, perSource: [per[1], per[0]] }), fin), [])
})

test('perSource: a url that is not one of the story\'s articles is refused', () => {
  const stray = { url: 'https://elsewhere.example/z', outlet: 'Elsewhere', sentiment: 0.2 }
  const extra = checkDay(day({ ...finGood, perSource: [...per, stray] }), fin)
  assert.equal(extra.length, 1)
  assert.match(extra[0], /"perSource" url https:\/\/elsewhere\.example\/z is not one of this story's articles/)
  // swapping a real article for a stray one: both problems are reported
  const swapped = checkDay(day({ ...finGood, perSource: [per[0], stray] }), fin).join('\n')
  assert.match(swapped, /is missing 1 of the story's articles, e\.g\. https:\/\/www\.abc\.net\.au\/b/)
  assert.match(swapped, /elsewhere\.example\/z is not one of this story's articles/)
  // an article of a different story is just as foreign
  assert.match(checkDay(day({ ...finGood, perSource: [...per, { ...stray, url: 'https://www.sbs.com.au/other-story' }] }), fin).join('\n'), /other-story is not one of this story's articles/)
})

test('perSource: sentiment must be a number from -1 to 1, outlet must be text', () => {
  const withEntry = (e) => checkDay(day({ ...finGood, perSource: [per[0], { ...per[1], ...e }] }), fin)
  for (const sentiment of [1.5, -1.01, 2, '0.2', null, true]) {
    const p = withEntry({ sentiment })
    assert.equal(p.length, 1, `sentiment ${JSON.stringify(sentiment)} should be refused`)
    assert.match(p[0], /each "perSource" entry is exactly/)
  }
  assert.match(withEntry({ sentiment: undefined }).join('\n'), /each "perSource" entry is exactly/)
  for (const outlet of ['', null, 7, undefined]) assert.match(withEntry({ outlet }).join('\n'), /each "perSource" entry is exactly/)
  // the edges and zero are fine
  for (const sentiment of [-1, 1, 0, 0.35]) assert.deepEqual(withEntry({ sentiment }), [])
})

test('perSource: each entry is exactly {url, outlet, sentiment}', () => {
  const p = checkDay(day({ ...finGood, perSource: [per[0], { ...per[1], reason: 'Beat estimates' }] }), fin)
  assert.equal(p.length, 1)
  assert.match(p[0], /each "perSource" entry is exactly/)
  for (const junk of [null, 'x', 5]) assert.match(checkDay(day({ ...finGood, perSource: [...per, junk] }), fin).join('\n'), /each "perSource" entry is exactly/)
})

test('perSource: only for finance stories with no Alpha Vantage score (everyone else leaves it null or out)', () => {
  // world story
  assert.match(checkDay(day({ ...good, perSource: per }), stories).join('\n'), /"perSource" is only for finance stories with no Alpha Vantage score; use null/)
  assert.match(checkDay(day({ ...good, perSource: [] }), stories).join('\n'), /use null/)
  assert.deepEqual(checkDay(day({ ...good, perSource: null }), stories), [])
  assert.deepEqual(checkDay(day(good), stories), []) // absent
  // finance story already scored by Alpha Vantage
  assert.match(checkDay(day({ ...good, perSource: per }), av).join('\n'), /"perSource" is only for finance stories with no Alpha Vantage score; use null/)
  assert.deepEqual(checkDay(day({ ...good, perSource: null }), av), [])
  assert.deepEqual(checkDay(day(good), av), [])
})

test('perSource: repeated article URLs in the story need only one entry', () => {
  const dup = [{ ...fin[0], articles: [fin[0].articles[0], { ...fin[0].articles[1] }, { ...fin[0].articles[0], outlet: 'sbs (updated)' }] }]
  assert.deepEqual(checkDay(day(finGood), dup), [])
  // still every distinct URL, though
  assert.match(checkDay(day({ ...finGood, perSource: [per[0]] }), dup).join('\n'), /is missing 1 of the story's articles, e\.g\. https:\/\/www\.abc\.net\.au\/b/)
  // a repeated URL that is missing counts once, not once per repeat
  const twice = [{ ...fin[0], articles: [fin[0].articles[0], fin[0].articles[1], fin[0].articles[1]] }]
  assert.match(checkDay(day({ ...finGood, perSource: [per[0]] }), twice).join('\n'), /is missing 1 of the story's articles/)
  // repeats are not counted against the 30: 31 articles but 30 distinct URLs means all 30 are asked for
  const arts = manyArticles(30)[0].articles
  const repeated = [{ id: 's1abc', section: 'finance', articles: [arts[0], arts[1], ...arts.slice(1)] }]
  assert.equal(repeated[0].articles.length, 31)
  assert.deepEqual(checkDay(day({ ...finGood, sources: manySources, perSource: perFor(30) }), repeated), [])
  assert.match(checkDay(day({ ...finGood, sources: manySources, perSource: perFor(29, 1) }), repeated).join('\n'), /missing 1 of the story's articles, e\.g\. https:\/\/news\.example\/0$/m)
})

test('perSource: at most 30 entries; a story with more than 30 articles needs the last 30', () => {
  // 30 articles, 30 entries: fine
  assert.deepEqual(checkDay(day({ ...finGood, sources: manySources, perSource: perFor(30) }), manyArticles(30)), [])
  // 31 entries is a list that is too long, whatever the story looks like
  const over = checkDay(day({ ...finGood, sources: manySources, perSource: perFor(31) }), manyArticles(31))
  assert.ok(over.some((m) => /"perSource" must be a list of up to 30/.test(m)), over.join('\n'))
  assert.match(checkDay(day({ ...good, perSource: perFor(31) })).join('\n'), /"perSource" must be a list of up to 30/) // no stories file at all
  // 31 articles: the oldest one is not asked for, the last 30 are
  assert.deepEqual(checkDay(day({ ...finGood, sources: manySources, perSource: perFor(30, 1) }), manyArticles(31)), [])
  const short = checkDay(day({ ...finGood, sources: manySources, perSource: perFor(29, 2) }), manyArticles(31)).join('\n')
  assert.match(short, /missing 1 of the story's articles, e\.g\. https:\/\/news\.example\/1$/m)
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

test('perSource: entry shape is checked even without stories.json, and one score per article', () => {
  const T = '2026-12-11T00:00:00Z'
  const base = { short: 'x', long: Array(60).fill('w').join(' '), framing: null, sentiment: 0.1, sentimentReason: 'r', sources: [{ outlet: 'A', url: 'https://a.example/1' }], written: T }
  const bad = checkDay({ written: T, items: { s1abc: { ...base, perSource: [{ url: 'zzz', outlet: '', sentiment: 9, extra: 1 }] } } })
  assert.match(bad.join('\n'), /each "perSource" entry is exactly/)
  const dup = checkDay({ written: T, items: { s1abc: { ...base, perSource: [{ url: 'https://a.example/1', outlet: 'A', sentiment: 0.1 }, { url: 'https://a.example/1', outlet: 'A', sentiment: -0.9 }] } } })
  assert.match(dup.join('\n'), /scores https:\/\/a\.example\/1 twice/)
})
