import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hideOutlet, keyOf, articlesOf, listUnscored, readProblems, batchItems, lazyProblems, bunchedProblems, checkScores, run, perthDate, whereProblem } from '../jobs/scores.mjs'
import { buildAjv } from './validate.mjs'

// 03:00 UTC is 11:00 in Perth (UTC+8, no daylight saving): the Perth day is 2026-12-16
const NOW = new Date('2026-12-16T03:00:00Z')
const NOW_ISO = NOW.toISOString()

// ---------- fixtures ----------
const U = {
  flood1: 'https://news-one.test/flood',
  flood2: 'https://news-two.test/flood',
  rates1: 'https://news-one.test/rates',
  rates2: 'https://www.afr.com/markets/rates', // paywalled
}
const stories = () => [
  { id: 's1abc', section: 'world', title: 'Floods hit the north', articles: [
    { outlet: 'zeta-wire', url: U.flood1, headline: 'Rivers rise in the north', description: 'Rivers rose overnight and roads closed.' },
    { outlet: 'omega-post', url: U.flood2, headline: 'Towns cut off by water' }, // headline only
  ] },
  { id: 's2abc', section: 'finance', title: 'Bank holds rates', articles: [
    { outlet: 'zeta-wire', url: U.rates1, headline: 'Bank leaves rates alone', description: 'The central bank kept its cash rate.' },
    { outlet: 'omega-post', url: U.rates2, headline: 'Rates on hold again' },
  ] },
]
const OUTLETS = [
  { id: 'zeta-wire', name: 'Zeta Wire News', lean: -0.5 },
  { id: 'omega-post', name: 'Omega Post', lean: 0.6 },
]
const rates = new Map(OUTLETS.map((o) => [o.id, o]))

/** one finished read of an article, as it sits in a score file */
const item = (o = {}) => ({ outlet: 'zeta-wire', basis: 'page', lean: -0.1, leanWhy: 'Reports the facts of the flood.', sentiment: null, sentimentWhy: null, scored: NOW_ISO, ...o })
const dayOf = (items) => ({ written: NOW_ISO, items })
/** n items with their own address; `fn(i)` gives the fields to change */
const many = (n, fn = () => ({})) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`https://x.test/${i}`, item({ leanWhy: `Reason number ${i}.`, ...fn(i) })]))

/** a throw-away jarvis-data checkout (news/stories.json, news/outlets.json, optional score files) */
function withRoot(fn, { st = stories(), outlets = OUTLETS, scores = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'jarvis-scores-'))
  try {
    mkdirSync(join(root, 'news'), { recursive: true })
    writeFileSync(join(root, 'news', 'stories.json'), JSON.stringify(st))
    writeFileSync(join(root, 'news', 'outlets.json'), JSON.stringify(outlets))
    if (Object.keys(scores).length) mkdirSync(join(root, 'news', 'scores'))
    for (const [name, items] of Object.entries(scores)) writeFileSync(join(root, 'news', 'scores', name), JSON.stringify(dayOf(items)))
    return fn(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
const scorePath = (root, date) => join(root, 'news', 'scores', `${date}.json`)
const readDay = (root, date) => JSON.parse(readFileSync(scorePath(root, date), 'utf8'))
const writeBatch = (root, batch, name = 'batch.json') => {
  const p = join(root, name)
  writeFileSync(p, typeof batch === 'string' ? batch : JSON.stringify(batch))
  return p
}

// ---------- keyOf ----------
test('keyOf: stable, starts with "a", only letters and digits', () => {
  const url = 'https://news-one.test/flood'
  assert.equal(keyOf(url), keyOf(url))
  assert.equal(keyOf(url), keyOf(`${'https://news-one.test'}/flood`)) // same text, built differently
  for (const u of [url, '', 'x', 'https://www.afr.com/markets/rates?utm=1', 'https://exämple.test/ü']) assert.match(keyOf(u), /^a[0-9a-z]+$/, `key of ${JSON.stringify(u)}`)
  assert.notEqual(keyOf('https://news-one.test/a'), keyOf('https://news-one.test/b'))
  assert.notEqual(keyOf('https://news-one.test/a'), keyOf('https://news-one.test/a/')) // one character more
})

test('keyOf: no two of a few thousand made-up addresses share a key', () => {
  const hosts = ['www.abc.net.au', 'www.bbc.com', 'apnews.com', 'news-one.test', 'www.theguardian.com', 'timesofindia.indiatimes.com']
  const urls = []
  for (let i = 0; i < 6000; i++) urls.push(`https://${hosts[i % hosts.length]}/${2024 + (i % 3)}/${i}/story-${(i * 2654435761) % 99991}`)
  for (let i = 0; i < 1000; i++) urls.push(`https://news-one.test/story/${i}`, `https://news-one.test/story/${i}?ref=rss`)
  const unique = new Set(urls)
  assert.equal(unique.size, urls.length, 'the made-up addresses must all differ')
  assert.equal(new Set(urls.map(keyOf)).size, unique.size, 'two addresses got the same key')
})

// ---------- articlesOf ----------
test('articlesOf: an article shared by two stories is listed once, under the best story', () => {
  const shared = 'https://news-one.test/shared'
  const st = [
    { id: 's1', section: 'world', title: 'Top story', articles: [{ outlet: 'o1', url: shared, headline: 'First headline', description: 'First text' }] },
    { id: 's2', section: 'finance', title: 'Lower story', articles: [{ outlet: 'o2', url: shared, headline: 'Second headline' }, { outlet: 'o2', url: 'https://news-one.test/own', headline: 'Own' }] },
  ]
  const m = articlesOf(st)
  assert.equal(m.size, 2)
  assert.deepEqual([...m.keys()], [shared, 'https://news-one.test/own']) // best story first
  assert.deepEqual(m.get(shared), { outlet: 'o1', section: 'world', sid: 's1', story: 'Top story', headline: 'First headline', description: 'First text', body: null })
  assert.equal(m.get('https://news-one.test/own').section, 'finance')
  // and it is listed once for scoring too
  assert.equal(listUnscored(st, new Set()).filter((l) => l.k === keyOf(shared)).length, 1)
})

test('articlesOf: a missing or empty description is null; a story with no articles list adds nothing', () => {
  const st = [
    { id: 's1', section: 'world', title: 'T', articles: [{ outlet: 'o', url: 'https://a.test/1', headline: 'h' }, { outlet: 'o', url: 'https://a.test/2', headline: 'h', description: '' }] },
    { id: 's2', section: 'world', title: 'No list' },
  ]
  const m = articlesOf(st)
  assert.equal(m.size, 2)
  assert.equal(m.get('https://a.test/1').description, null)
  assert.equal(m.get('https://a.test/2').description, null)
})

// ---------- listUnscored ----------
test('listUnscored: one line per article, with no outlet id or name anywhere', () => {
  const lines = listUnscored(stories(), new Set())
  assert.deepEqual(lines, [
    { k: keyOf(U.flood1), section: 'world', story: 'Floods hit the north', headline: 'Rivers rise in the north', text: 'Rivers rose overnight and roads closed.' },
    { k: keyOf(U.flood2), section: 'world', story: 'Floods hit the north', headline: 'Towns cut off by water' },
    { k: keyOf(U.rates1), section: 'finance', story: 'Bank holds rates', headline: 'Bank leaves rates alone', text: 'The central bank kept its cash rate.' },
    { k: keyOf(U.rates2), section: 'finance', story: 'Bank holds rates', headline: 'Rates on hold again' },
  ])
  for (const l of lines) {
    assert.ok(!('outlet' in l))
    for (const o of OUTLETS) {
      assert.ok(!JSON.stringify(l).toLowerCase().includes(o.id), `${o.id} leaked into ${JSON.stringify(l)}`)
      assert.ok(!JSON.stringify(l).toLowerCase().includes(o.name.toLowerCase()), `${o.name} leaked into ${JSON.stringify(l)}`)
    }
  }
})

test('listUnscored: articles that already have a score are left out', () => {
  const lines = listUnscored(stories(), new Set([U.flood1, U.rates2]))
  assert.deepEqual(lines.map((l) => l.k), [keyOf(U.flood2), keyOf(U.rates1)])
  assert.deepEqual(listUnscored(stories(), new Set(Object.values(U))), [])
})

test('listUnscored: never an address, because it would give the outlet away', () => {
  for (const l of listUnscored(stories(), new Set())) assert.ok(!JSON.stringify(l).includes('http'), JSON.stringify(l))
})

// ---------- readProblems ----------
const worldArt = { section: 'world', description: 'Some text' }
const headArt = { section: 'world', description: null }
const finArt = { section: 'finance', description: 'Some text' }
// parts that all sit on one value (a lean of 0.2 with all four parts 0.2, etc.)
const lp = (v) => ({ words: v, voices: v, missing: v, helps: v })
const sp = (v) => ({ facts: v, numbers: v, tone: v, outlook: v })
const goodRead = { basis: 'page', political: true, lean: 0.2, leanParts: { words: 0.1, voices: 0.3, missing: 0.2, helps: 0.2 }, leanWhy: 'Sets out both sides of the dispute.', where: null }
const goodFin = { ...goodRead, market: true, sentiment: -0.3, sentimentParts: { facts: -0.2, numbers: -0.4, tone: -0.3, outlook: -0.3 }, sentimentWhy: 'Profit fell 12%, the company said.' }
const probs = (r, a = worldArt) => readProblems(r, a).join('\n')

test('readProblems: good reads pass, including the edges', () => {
  assert.deepEqual(readProblems(goodRead, worldArt), [])
  assert.deepEqual(readProblems(goodFin, finArt), [])
  for (const basis of ['page', 'text', 'headline']) assert.deepEqual(readProblems({ ...goodRead, basis }, worldArt), [])
  for (const lean of [-1, 0, 1, 0.35]) assert.deepEqual(readProblems({ ...goodRead, lean, leanParts: lp(lean) }, worldArt), [])
  for (const sentiment of [-1, 0, 1]) assert.deepEqual(readProblems({ ...goodFin, sentiment, sentimentParts: sp(sentiment) }, finArt), [])
  assert.deepEqual(readProblems({ ...goodRead, leanWhy: 'x'.repeat(160) }, worldArt), [])
  // a headline-only article may still be read as "headline", or as "page" if the page was opened
  for (const basis of ['headline', 'page']) assert.deepEqual(readProblems({ ...goodRead, basis }, headArt), [])
  // null is the same as leaving the finance fields out
  assert.deepEqual(readProblems({ ...goodRead, sentiment: null, sentimentWhy: null }, worldArt), [])
})

test('readProblems: "basis" must be page, text or headline', () => {
  for (const basis of ['guess', 'Page', '', null, 1, undefined]) {
    const p = readProblems({ ...goodRead, basis }, worldArt)
    assert.equal(p.length, 1, `basis ${JSON.stringify(basis)}`)
    assert.match(p[0], /"basis" must be one of page, opening, text, headline/)
  }
})

test('readProblems: "text" is not allowed on an article that has only a headline', () => {
  const p = readProblems({ ...goodRead, basis: 'text' }, headArt)
  assert.equal(p.length, 1)
  assert.match(p[0], /"basis" is "text" but this article has only a headline/)
  assert.deepEqual(readProblems({ ...goodRead, basis: 'text' }, worldArt), []) // fine when there is a description
})

test('readProblems: "lean" must be a number from -1 to 1', () => {
  for (const lean of [1.01, -1.01, 5, NaN, Infinity, -Infinity, '0.2', null, undefined, true, [0.2]]) {
    const p = readProblems({ ...goodRead, lean }, worldArt)
    assert.equal(p.length, 1, `lean ${String(lean)}`)
    assert.match(p[0], /"lean" must be a number from -1 \(far left\) to 1 \(far right\)/)
  }
})

test('readProblems: "leanWhy" is required, one line of up to 160 characters', () => {
  for (const leanWhy of [undefined, null, '', '   ', 7, ['why'], 'x'.repeat(161)]) {
    const p = readProblems({ ...goodRead, leanWhy }, worldArt)
    assert.equal(p.length, 1, `leanWhy ${JSON.stringify(leanWhy)}`)
    assert.match(p[0], /"leanWhy" must be one line, up to 160 characters/)
  }
  const { leanWhy: _drop, ...none } = goodRead
  assert.match(probs(none), /"leanWhy" must be one line/)
})

test('readProblems: a finance article needs a sentiment number and a sentimentWhy', () => {
  const p = readProblems({ ...goodRead, market: true, sentimentParts: sp(0) }, finArt) // neither sentiment nor sentimentWhy given
  assert.equal(p.length, 2)
  assert.match(p.join('\n'), /finance article: "sentiment" must be a number from -1 \(bearish\) to 1 \(bullish\)/)
  assert.match(p.join('\n'), /finance article: "sentimentWhy" must be one line, up to 160 characters/)
  for (const sentiment of [1.5, -2, NaN, '0.1', null]) {
    const q = readProblems({ ...goodFin, sentiment }, finArt)
    assert.equal(q.length, 1, `sentiment ${String(sentiment)}`)
    assert.match(q[0], /"sentiment" must be a number/)
  }
  for (const sentimentWhy of [undefined, null, '', '  ', 'x'.repeat(161), 4]) {
    const q = readProblems({ ...goodFin, sentimentWhy }, finArt)
    assert.equal(q.length, 1, `sentimentWhy ${JSON.stringify(sentimentWhy)}`)
    assert.match(q[0], /"sentimentWhy" must be one line/)
  }
})

test('readProblems: a world article must not carry sentiment or sentimentWhy', () => {
  for (const extra of [{ sentiment: 0.2 }, { sentimentWhy: 'Markets liked it.' }, { sentiment: 0, sentimentWhy: 'x' }, { sentiment: 0 }]) {
    const p = readProblems({ ...goodRead, ...extra }, worldArt)
    assert.equal(p.length, 1, JSON.stringify(extra))
    assert.match(p[0], /"sentiment", "sentimentParts" and "sentimentWhy" are only for finance articles/)
  }
})

test('readProblems: an unknown field is refused', () => {
  const p = readProblems({ ...goodRead, outlet: 'zeta-wire', mood: 1 }, worldArt)
  assert.equal(p.length, 2)
  assert.match(p.join('\n'), /unexpected field "outlet"/)
  assert.match(p.join('\n'), /unexpected field "mood"/)
})

test('readProblems: the read must be an object, not a list or a plain value', () => {
  for (const bad of [[], [goodRead], null, undefined, 'page', 0.2, true]) {
    assert.deepEqual(readProblems(bad, worldArt), ['must be an object with named fields'])
  }
})

// ---------- parts of a read (18 Dec 2026) ----------
test('readProblems: leanParts is required, each part a number from -1 to 1', () => {
  const { leanParts: _p, ...noParts } = goodRead
  assert.match(probs(noParts), /"leanParts" must be \{"words": …, "voices": …, "missing": …, "helps": …\}/)
  for (const bad of [undefined, null, [], 0.2]) {
    const p = readProblems({ ...goodRead, leanParts: bad }, worldArt)
    assert.equal(p.length, 1, JSON.stringify(bad))
    assert.match(p[0], /"leanParts" must be \{/)
  }
  for (const v of [1.5, -2, '0.1', null]) {
    const p = readProblems({ ...goodRead, leanParts: { ...goodRead.leanParts, words: v } }, worldArt)
    assert.equal(p.length, 1, String(v))
    assert.match(p[0], /"leanParts\.words" must be a number from -1 to 1/)
  }
})

test('readProblems: an unexpected part name is refused', () => {
  const p = readProblems({ ...goodRead, leanParts: { ...goodRead.leanParts, tone: 0.1 } }, worldArt)
  assert.equal(p.length, 1)
  assert.match(p[0], /"leanParts" has an unexpected part "tone"/)
})

test('readProblems: the lean must sit between its lowest and highest part', () => {
  const p = readProblems({ ...goodRead, lean: 0.5, leanParts: lp(0.1) }, worldArt)
  assert.equal(p.length, 1)
  assert.match(p[0], /"lean" 0.5 must sit between its lowest part \(0.1\) and highest part \(0.1\)/)
  assert.deepEqual(readProblems({ ...goodRead, lean: 0.1, leanParts: lp(0.1) }, worldArt), [])
})

test('readProblems: voices and missing may be null only on a headline-only read', () => {
  const nulls = { words: 0.1, voices: null, missing: null, helps: 0.2 }
  assert.deepEqual(readProblems({ ...goodRead, basis: 'headline', leanParts: nulls }, headArt), [])
  for (const basis of ['page', 'text']) {
    const p = readProblems({ ...goodRead, basis, leanParts: nulls }, worldArt)
    assert.equal(p.length, 2, basis)
    assert.match(p.join('\n'), /"leanParts\.voices" must be a number from -1 to 1 \(null only when "basis" is "headline"/)
    assert.match(p.join('\n'), /"leanParts\.missing" must be/)
  }
})

test('readProblems: a finance read needs sentimentParts; numbers may be null; sentimentParts on a world article is refused', () => {
  const { sentimentParts: _s, ...noParts } = goodFin
  const p = readProblems(noParts, finArt)
  assert.equal(p.length, 1)
  assert.match(p[0], /"sentimentParts" must be \{"facts": …, "numbers": …, "tone": …, "outlook": …\}/)
  assert.deepEqual(readProblems({ ...goodFin, sentimentParts: { facts: -0.2, numbers: null, tone: -0.3, outlook: -0.4 } }, finArt), [])
  const w = readProblems({ ...goodRead, sentimentParts: sp(0) }, worldArt)
  assert.equal(w.length, 1)
  assert.match(w[0], /"sentiment", "sentimentParts" and "sentimentWhy" are only for finance articles/)
})

// ---------- batchItems ----------
const K = Object.fromEntries(Object.entries(U).map(([n, u]) => [n, keyOf(u)]))

test('batchItems: a good batch becomes file items keyed by article address', () => {
  const batch = {
    [K.flood1]: { basis: 'text', political: true, lean: -0.3, leanParts: { words: -0.2, voices: -0.4, missing: -0.3, helps: -0.3 }, leanWhy: '  Blames the council for slow warnings.  ', where: null },
    [K.rates1]: { basis: 'text', political: true, lean: 0, leanParts: lp(0), leanWhy: 'Neutral account of the decision.', where: null, market: true, sentiment: 0.1, sentimentParts: { facts: 0.1, numbers: 0.1, tone: 0.1, outlook: 0.1 }, sentimentWhy: ' Rates unchanged, as markets expected. ' },
  }
  const { items, problems } = batchItems(batch, stories(), NOW_ISO)
  assert.deepEqual(problems, [])
  assert.deepEqual(items, {
    [U.flood1]: { outlet: 'zeta-wire', basis: 'text', political: true, lean: -0.3, leanParts: { words: -0.2, voices: -0.4, missing: -0.3, helps: -0.3 }, leanWhy: 'Blames the council for slow warnings.', where: null, sentiment: null, sentimentWhy: null, scored: NOW_ISO },
    [U.rates1]: { outlet: 'zeta-wire', basis: 'text', political: true, lean: 0, leanParts: lp(0), leanWhy: 'Neutral account of the decision.', where: null, market: true, sentiment: 0.1, sentimentParts: { facts: 0.1, numbers: 0.1, tone: 0.1, outlook: 0.1 }, sentimentWhy: 'Rates unchanged, as markets expected.', scored: NOW_ISO },
  })
  assert.deepEqual(batchItems({}, stories(), NOW_ISO), { items: {}, problems: [] })
})

test('batchItems: when one entry is bad nothing at all is added, and the problem names its key', () => {
  const batch = {
    [K.flood1]: { basis: 'page', political: true, lean: 0.1, leanParts: lp(0.1), leanWhy: 'A fair read.', where: null }, // fine
    [K.flood2]: { basis: 'text', political: true, lean: 0.1, leanParts: lp(0.1), leanWhy: 'Headline only.', where: null }, // "text" but only a headline
    [K.rates1]: { basis: 'page', political: true, lean: 0.1, leanParts: lp(0.1), market: true, sentimentParts: sp(0), leanWhy: 'Fine, but no sentiment.', where: null }, // finance without sentiment: two problems
  }
  const { items, problems } = batchItems(batch, stories(), NOW_ISO)
  assert.deepEqual(items, {})
  assert.equal(problems.length, 3)
  assert.ok(problems.every((m) => m.startsWith(`${K.flood2}: `) || m.startsWith(`${K.rates1}: `)), problems.join('\n'))
  assert.ok(!problems.some((m) => m.startsWith(`${K.flood1}: `)))
})

test('batchItems: an unknown key is reported (and blocks the batch)', () => {
  const { items, problems } = batchItems({ [K.flood1]: { basis: 'page', political: true, lean: 0, leanParts: lp(0), leanWhy: 'Fine.', where: null }, a1nope: { basis: 'page', political: true, lean: 0, leanParts: lp(0), leanWhy: 'Fine.', where: null } }, stories(), NOW_ISO)
  assert.deepEqual(items, {})
  assert.deepEqual(problems, ['a1nope: no such article in news/stories.json'])
})

test('batchItems: the batch itself must be one object', () => {
  for (const bad of [[], [{ k: 'a1' }], null, 'nope', 3]) {
    const { items, problems } = batchItems(bad, stories(), NOW_ISO)
    assert.deepEqual(items, {})
    assert.equal(problems.length, 1)
    assert.match(problems[0], /the batch must be one JSON object/)
  }
})

// ---------- lazyProblems ----------
test('lazyProblems: scores copied from the outlets\' own ratings are flagged', () => {
  // 24 articles from an outlet rated -0.5, each scored exactly -0.5
  const p = lazyProblems(many(24, () => ({ lean: -0.5 })), rates)
  assert.equal(p.length, 1)
  assert.match(p[0], /24 of 24 "lean" scores are exactly the outlet's own rating/)
})

test('lazyProblems: the "over half" edge, the 20-article minimum, and what counts as the same', () => {
  const mix = (same, other, outletLean = -0.5) => many(same + other, (i) => ({ lean: i < same ? outletLean : 0.1 }))
  assert.deepEqual(lazyProblems(mix(10, 10), rates), []) // exactly half is not over half
  assert.match(lazyProblems(mix(11, 9), rates).join('\n'), /11 of 20 "lean" scores/)
  assert.deepEqual(lazyProblems(many(19, () => ({ lean: -0.5 })), rates), []) // under 20 articles: not judged
  // a rating of 0 says nothing about a side, so copying it is not counted
  const centre = new Map([['zeta-wire', { lean: 0 }]])
  assert.deepEqual(lazyProblems(many(30, () => ({ lean: 0 })), centre), [])
  // outlets with no rating on file are not counted either
  assert.deepEqual(lazyProblems(many(30, () => ({ lean: -0.5 })), new Map()), [])
  // within 0.005 is "exactly" (rounding); 0.01 off is a real difference
  assert.match(lazyProblems(many(25, () => ({ lean: -0.502 })), rates).join('\n'), /25 of 25/)
  assert.deepEqual(lazyProblems(many(25, () => ({ lean: -0.51 })), rates), [])
})

test('lazyProblems: one reason pasted on over a quarter of the articles is flagged', () => {
  const pasted = (n) => many(40, (i) => ({ lean: i / 100, leanWhy: i < n ? (i % 2 ? 'SAME reason.' : 'same Reason.') : `Own reason ${i}.` }))
  const p = lazyProblems(pasted(11), new Map()) // 11 of 40 is more than a quarter; letter case does not hide it
  assert.equal(p.length, 1)
  assert.match(p[0], /the same "leanWhy" is on 11 of 40 articles/)
  assert.deepEqual(lazyProblems(pasted(10), new Map()), []) // exactly a quarter is fine
  // the 20-article minimum: 6 of 20 is flagged, the same reason on all of 19 is not judged
  assert.match(lazyProblems(many(20, (i) => ({ leanWhy: i < 6 ? 'Same.' : `Own ${i}.` })), new Map()).join('\n'), /on 6 of 20 articles/)
  assert.deepEqual(lazyProblems(many(19, () => ({ leanWhy: 'Same.' })), new Map()), [])
})

test('lazyProblems: honest, varied scores raise nothing', () => {
  // a few happen to match the outlet's rating, all reasons differ
  const items = many(30, (i) => ({ outlet: i % 2 ? 'omega-post' : 'zeta-wire', lean: ((i % 7) - 3) / 4 }))
  assert.deepEqual(lazyProblems(items, rates), [])
  assert.deepEqual(lazyProblems({}, rates), [])
})

// ---------- checkScores ----------
const URL1 = 'https://news-one.test/flood'

test('checkScores: a good file passes (with or without the outlet ratings)', () => {
  const good = dayOf({
    [URL1]: item(),
    [U.rates1]: item({ basis: 'text', political: true, lean: 0, sentiment: -0.2, sentimentWhy: 'Rates held; markets had hoped for a cut.' }),
    [U.flood2]: item({ outlet: 'omega-post', basis: 'headline', lean: 1, leanWhy: 'x'.repeat(160) }),
  })
  assert.deepEqual(checkScores(good), [])
  assert.deepEqual(checkScores(good, rates), [])
  assert.deepEqual(checkScores(dayOf({})), []) // an empty day is a valid file
})

test('checkScores: the file shape', () => {
  for (const bad of [null, [], 'x', 5, { written: NOW_ISO }, { written: NOW_ISO, items: [] }, { written: NOW_ISO, items: null }]) {
    assert.deepEqual(checkScores(bad), ['the file must be {"written": ..., "items": {...}}'], JSON.stringify(bad))
  }
  assert.match(checkScores({ ...dayOf({}), extra: 1 }).join('\n'), /unexpected top-level key "extra"/)
  for (const written of [undefined, 'yesterday', '2026-12-16', 20261216, null]) assert.match(checkScores({ written, items: {} }).join('\n'), /"written" must be an ISO date-time/)
})

test('checkScores: each item is checked, and the problem names its address', () => {
  const one = (x, url = URL1) => checkScores(dayOf({ [url]: x }))
  assert.match(one(item(), 'not-an-address').join('\n'), /not-an-address: must be a web address/)
  assert.match(one(item(), 'ftp://x.test/a').join('\n'), /must be a web address/)
  for (const x of [null, 'x', 4, [item()]]) assert.deepEqual(one(x), [`${URL1}: must be an object`])
  for (const outlet of [undefined, '', 7]) assert.match(one(item({ outlet })).join('\n'), new RegExp(`${URL1}: "outlet" is missing`))
  for (const scored of [undefined, 'today', '2026-12-16']) assert.match(one(item({ scored })).join('\n'), /"scored" must be an ISO date-time/)
  for (const bad of [{ basis: 'guess' }, { basis: undefined }, { lean: 1.2 }, { lean: -1.2 }, { lean: NaN }, { lean: '0.1' }, { lean: undefined }, { leanWhy: '' }, { leanWhy: 'x'.repeat(161) }, { leanWhy: undefined }]) {
    const p = one(item(bad))
    assert.equal(p.length, 1, JSON.stringify(bad))
    assert.match(p[0], /"basis", "lean" or "leanWhy" is missing or wrong/)
  }
})

test('checkScores: sentiment and sentimentWhy are both filled in or both null', () => {
  const one = (x) => checkScores(dayOf({ [URL1]: item(x) }))
  assert.deepEqual(one({ sentiment: 0.4, sentimentWhy: 'Profit rose.' }), [])
  assert.deepEqual(one({ sentiment: -1, sentimentWhy: 'x'.repeat(160) }), [])
  for (const bad of [
    { sentiment: 0.4, sentimentWhy: null }, // number without a reason
    { sentiment: null, sentimentWhy: 'Profit rose.' }, // reason without a number
    { sentiment: 1.5, sentimentWhy: 'Out of range.' },
    { sentiment: '0.4', sentimentWhy: 'A string.' },
    { sentiment: 0.4, sentimentWhy: '' },
    { sentiment: 0.4, sentimentWhy: 'x'.repeat(161) },
    { sentiment: undefined, sentimentWhy: null }, // missing is not the same as null
    { sentiment: null, sentimentWhy: undefined },
  ]) {
    const p = one(bad)
    assert.equal(p.length, 1, JSON.stringify(bad))
    assert.match(p[0], /"sentiment" and "sentimentWhy" must both be filled in or both be null/)
  }
})

test('checkScores: the lazy signs are reported for a well-formed file, and shape problems come first', () => {
  const copied = dayOf(many(25, () => ({ lean: -0.5 })))
  assert.match(checkScores(copied, rates).join('\n'), /25 of 25 "lean" scores are exactly the outlet's own rating/)
  assert.deepEqual(checkScores(copied), []) // no ratings given: nothing to compare with
  assert.match(checkScores(dayOf(many(25, () => ({ leanWhy: 'Same.' })))).join('\n'), /the same "leanWhy" is on 25 of 25 articles/)
  // one broken item: only the shape problem is shown, not the lazy ones
  const broken = dayOf({ ...many(25, () => ({ lean: -0.5 })), 'https://x.test/bad': item({ lean: 9 }) })
  const p = checkScores(broken, rates)
  assert.equal(p.length, 1)
  assert.match(p[0], /https:\/\/x\.test\/bad: "basis", "lean" or "leanWhy" is missing or wrong/)
})

test('checkScores: an item that carries parts has them checked', () => {
  const bad = checkScores(dayOf({ [URL1]: item({ lean: 0.5, leanParts: lp(0.1) }) }))
  assert.equal(bad.length, 1)
  assert.match(bad[0], new RegExp(`^${URL1}: "lean" 0.5 must sit between its lowest part`))
  assert.deepEqual(checkScores(dayOf({ [URL1]: item({ lean: 0.1, leanParts: lp(0.1) }) })), [])
})

// ---------- bunchedProblems (18 Dec 2026) ----------
/** a finished read that carries its parts, as batchItems stores it now */
const withParts = (lean, extra = {}) => ({ ...item({ lean, leanWhy: `Reason at ${lean}.` }), leanParts: { ...lp(lean), words: lean / 2 }, ...extra })
const urlsOf = (name, n) => Array.from({ length: n }, (_, i) => `https://b.test/${name}/${i}`)
/** articles(url -> {section, sid, story}); each article is its own story unless sidOf says otherwise */
const artMap = (urls, section = 'world', sidOf = (i) => `s${i}`) => new Map(urls.map((u, i) => [u, { section, sid: sidOf(i), story: `Story ${i}` }]))

test('bunchedProblems: more than half of 20+ world leans exactly 0 is flagged (11 of 20, not 10 of 20)', () => {
  const urls = urlsOf('w', 20)
  const items = (zeros) => Object.fromEntries(urls.map((u, i) => [u, withParts(i < zeros ? 0 : 0.2 + i / 100)]))
  const p = bunchedProblems(items(11), artMap(urls))
  assert.equal(p.length, 1)
  assert.match(p[0], /11 of 20 political "lean" scores made from the text are exactly 0/)
  assert.deepEqual(bunchedProblems(items(10), artMap(urls)), [])
})

test('bunchedProblems: items without leanParts never count', () => {
  const oldUrls = urlsOf('old', 30)
  const old = Object.fromEntries(oldUrls.map((u) => [u, item({ lean: 0 })]))
  assert.deepEqual(bunchedProblems(old, artMap(oldUrls)), [])
  // 30 old zeros do not add to the 20 new reads (11 of them 0): only the new reads are counted
  const newUrls = urlsOf('new', 20)
  const both = { ...old, ...Object.fromEntries(newUrls.map((u, i) => [u, withParts(i < 11 ? 0 : 0.3 + i / 100)])) }
  const p = bunchedProblems(both, artMap([...oldUrls, ...newUrls]))
  assert.equal(p.length, 1)
  assert.match(p[0], /11 of 20 political "lean" scores/)
})

test('bunchedProblems: more than half of 10+ finance sentiments exactly 0 is flagged', () => {
  const urls = urlsOf('fin', 10)
  const arts = artMap(urls, 'finance')
  const fin = (zeros) => Object.fromEntries(urls.map((u, i) => [u, withParts(0.2 + i / 100, { sentiment: i < zeros ? 0 : -0.4 - i / 100, sentimentWhy: 'Profit fell.' })]))
  const p = bunchedProblems(fin(6), arts)
  assert.equal(p.length, 1)
  assert.match(p[0], /6 of 10 finance "sentiment" scores are exactly 0/)
  assert.deepEqual(bunchedProblems(fin(5), arts), [])
})

test('bunchedProblems: 3+ stories whose articles all got the same score, over a third of such stories, is flagged', () => {
  // six stories of three world articles each; the first `same` stories give every article one score
  const build = (same) => {
    const items = {}
    const arts = new Map()
    for (let s = 0; s < 6; s++) {
      for (let j = 0; j < 3; j++) {
        const u = `https://b.test/story${s}/${j}`
        items[u] = withParts(s < same ? 0.4 + s / 10 : 0.1 + j / 10 + s / 100)
        arts.set(u, { section: 'world', sid: `t${s}`, story: `Story ${s}` })
      }
    }
    return { items, arts }
  }
  const three = build(3) // 3 of 6 stories: over a third
  const p = bunchedProblems(three.items, three.arts)
  assert.equal(p.length, 1)
  assert.match(p[0], /3 of 6 stories with 3\+ articles gave every article the same score/)
  const two = build(2) // 2 of 6 stories: fewer than three
  assert.deepEqual(bunchedProblems(two.items, two.arts), [])
})

// ---------- run ----------
test('perthDate: the Perth day rolls over at 16:00 UTC', () => {
  assert.equal(perthDate(new Date('2026-12-16T00:00:00Z')), '2026-12-16') // 08:00 in Perth
  assert.equal(perthDate(new Date('2026-12-16T15:59:59Z')), '2026-12-16') // 23:59:59
  assert.equal(perthDate(new Date('2026-12-16T16:00:00Z')), '2026-12-17') // midnight
  assert.equal(perthDate(new Date('2026-12-31T16:00:00Z')), '2027-01-01')
  assert.equal(perthDate(new Date('2026-06-30T16:00:00Z')), '2026-07-01') // no daylight saving
})

test('run: no command, a wrong command, or add without a file gives the usage message', () => {
  withRoot((root) => {
    for (const args of [[], ['wat'], ['add']]) {
      const r = run(args, root, NOW)
      assert.equal(r.code, 2, JSON.stringify(args))
      assert.match(r.text, /^usage: node jobs\/scores\.mjs list \| add <batch\.json> \| check/)
    }
    assert.ok(!existsSync(join(root, 'news', 'scores')), 'nothing may be written')
  })
})

test('run list: counts the articles, one JSON line each, no outlet name or id', () => {
  withRoot((root) => {
    const r = run(['list'], root, NOW)
    assert.equal(r.code, 0)
    const [head, ...rest] = r.text.split('\n')
    assert.equal(head, '4 article(s) to score')
    assert.deepEqual(rest.map((l) => JSON.parse(l).k), Object.values(U).map(keyOf))
    assert.doesNotMatch(r.text, /zeta|omega/i)
  })
})

test('run list: files whose names are not a date are ignored; the four newest score files count as scored', () => {
  // names that are not YYYY-MM-DD.json must not count as scored
  const notDays = { 'notes.json': { [U.flood1]: item() }, '2026-12-16.json.bak': { [U.flood1]: item() }, '2026-1-1.json': { [U.flood1]: item() } }
  withRoot((root) => assert.equal(run(['list'], root, NOW).text.split('\n')[0], '4 article(s) to score'), { scores: notDays })
  // five older files: the oldest (12-11, which scored flood1) is no longer looked at; 12-12 (flood2) still is
  withRoot((root) => {
    const r = run(['list'], root, NOW)
    assert.equal(r.text.split('\n')[0], '3 article(s) to score')
    assert.deepEqual(r.text.split('\n').slice(1).map((l) => JSON.parse(l).k).sort(), [K.flood1, K.rates1, K.rates2].sort())
  }, { scores: { '2026-12-11.json': { [U.flood1]: item() }, '2026-12-12.json': { [U.flood2]: item() }, '2026-12-13.json': {}, '2026-12-14.json': {}, '2026-12-15.json': {} } })
})

test('run add: creates today\'s file (Perth date), then merges a second batch and keeps the first', () => {
  withRoot((root) => {
    const first = { [K.flood1]: { basis: 'text', political: true, lean: -0.3, leanParts: lp(-0.3), leanWhy: 'Blames the council for slow warnings.', where: null }, [K.rates1]: { basis: 'text', political: true, lean: 0, leanParts: lp(0), leanWhy: 'Neutral account of the decision.', where: null, market: true, sentiment: 0.1, sentimentParts: sp(0.1), sentimentWhy: 'Rates unchanged, as markets expected.' } }
    let r = run(['add', writeBatch(root, first)], root, NOW)
    assert.deepEqual(r, { code: 0, text: 'added 2; 2 still to score' })
    assert.deepEqual(readDay(root, '2026-12-16'), {
      written: NOW_ISO,
      items: {
        [U.flood1]: { outlet: 'zeta-wire', basis: 'text', political: true, lean: -0.3, leanParts: lp(-0.3), leanWhy: 'Blames the council for slow warnings.', where: null, sentiment: null, sentimentWhy: null, scored: NOW_ISO },
        [U.rates1]: { outlet: 'zeta-wire', basis: 'text', political: true, lean: 0, leanParts: lp(0), leanWhy: 'Neutral account of the decision.', where: null, market: true, sentiment: 0.1, sentimentParts: sp(0.1), sentimentWhy: 'Rates unchanged, as markets expected.', scored: NOW_ISO },
      },
    })

    // later the same Perth day (15:30): two more articles
    const later = new Date('2026-12-16T07:30:00Z')
    const second = { [K.flood2]: { basis: 'headline', political: true, lean: 0.2, leanParts: { words: 0.2, voices: null, missing: null, helps: 0.2 }, leanWhy: 'Headline stresses the failure to prepare.', where: null }, [K.rates2]: { basis: 'headline', political: true, lean: 0, leanParts: lp(0), leanWhy: 'Neutral headline.', where: null, market: true, sentiment: -0.1, sentimentParts: sp(-0.1), sentimentWhy: 'Headline only: rates on hold again.' } }
    r = run(['add', writeBatch(root, second, 'second.json')], root, later)
    assert.deepEqual(r, { code: 0, text: 'added 2; 0 still to score' })
    const day = readDay(root, '2026-12-16')
    assert.deepEqual(Object.keys(day.items).sort(), Object.values(U).sort())
    assert.equal(day.items[U.flood1].scored, NOW_ISO) // the first batch is untouched
    assert.equal(day.items[U.flood1].leanWhy, 'Blames the council for slow warnings.')
    assert.equal(day.items[U.rates1].sentiment, 0.1)
    assert.equal(day.items[U.flood2].scored, later.toISOString())
    assert.equal(day.items[U.rates2].sentimentWhy, 'Headline only: rates on hold again.')
    assert.equal(day.written, later.toISOString())
    assert.equal(run(['list'], root, later).text, '0 article(s) to score')
  })
})

test('run add: a bad batch adds nothing, creates no file, and says so', () => {
  withRoot((root) => {
    const batch = { [K.flood1]: { basis: 'page', political: true, lean: 0, leanParts: lp(0), leanWhy: 'A fair read.', where: null }, [K.flood2]: { basis: 'page', political: true, lean: 2, leanParts: lp(0.5), leanWhy: 'Lean out of range.', where: null } }
    const r = run(['add', writeBatch(root, batch)], root, NOW)
    assert.equal(r.code, 1)
    assert.match(r.text, /^2 problem\(s\):/)
    assert.match(r.text, new RegExp(`${K.flood2}: "lean" must be a number`))
    assert.match(r.text, /Nothing was added\. Fix the batch and run add again\./)
    assert.ok(!existsSync(join(root, 'news', 'scores')))
  })
})

test('run add: a file that is not JSON, or does not exist, fails cleanly', () => {
  withRoot((root) => {
    const bad = run(['add', writeBatch(root, '{ not json')], root, NOW)
    assert.equal(bad.code, 1)
    assert.match(bad.text, /is not valid JSON/)
    const missing = run(['add', join(root, 'nope.json')], root, NOW)
    assert.equal(missing.code, 1)
    assert.match(missing.text, /nope\.json is not valid JSON/)
    assert.ok(!existsSync(join(root, 'news', 'scores')))
  })
})

test('run add: a long list of problems is cut to 40 with a count of the rest', () => {
  withRoot((root) => {
    const batch = Object.fromEntries(Array.from({ length: 45 }, (_, i) => [`a${i}x`, {}]))
    const r = run(['add', writeBatch(root, batch)], root, NOW)
    assert.equal(r.code, 1)
    const lines = r.text.split('\n')
    assert.equal(lines[0], '46 problem(s):') // 45 unknown keys + the "Nothing was added" line
    assert.equal(lines.length, 1 + 40 + 1)
    assert.equal(lines.at(-1), '… +6 more')
  })
})

test('run check: fails when today has no file, says ok once it has one', () => {
  withRoot((root) => {
    let r = run(['check'], root, NOW)
    assert.equal(r.code, 1)
    assert.match(r.text, /news\/scores\/2026-12-16\.json does not exist yet/)
    run(['add', writeBatch(root, { [K.flood1]: { basis: 'page', political: true, lean: 0, leanParts: lp(0), leanWhy: 'A fair read.', where: null } })], root, NOW)
    r = run(['check'], root, NOW)
    assert.deepEqual(r, { code: 0, text: 'ok (3 article(s) not scored)' })
  })
})

test('run check: a bad file and a copied-from-the-outlets file both fail', () => {
  withRoot((root) => {
    const r = run(['check'], root, NOW)
    assert.equal(r.code, 1)
    assert.match(r.text, /1 problem\(s\):/)
    assert.match(r.text, /"basis", "lean" or "leanWhy" is missing or wrong/)
  }, { scores: { '2026-12-16.json': { [U.flood1]: item({ lean: 3 }) } } })
  // 25 reads that are all exactly the outlet's own rating in outlets.json (zeta-wire is rated -0.5)
  withRoot((root) => {
    const r = run(['check'], root, NOW)
    assert.equal(r.code, 1)
    assert.match(r.text, /25 of 25 "lean" scores are exactly the outlet's own rating/)
  }, { scores: { '2026-12-16.json': many(25, () => ({ lean: -0.5 })) } })
})

test('run: at 16:00 UTC the next Perth day starts a new file; the old one is kept and still counts as scored', () => {
  withRoot((root) => {
    const lastSecond = new Date('2026-12-16T15:59:59Z')
    const midnight = new Date('2026-12-16T16:00:00Z')
    run(['add', writeBatch(root, { [K.flood1]: { basis: 'page', political: true, lean: 0, leanParts: lp(0), leanWhy: 'A fair read.', where: null } })], root, lastSecond)
    assert.ok(existsSync(scorePath(root, '2026-12-16')))
    assert.ok(!existsSync(scorePath(root, '2026-12-17')))
    const r = run(['add', writeBatch(root, { [K.flood2]: { basis: 'headline', political: true, lean: 0.1, leanParts: lp(0.1), leanWhy: 'A headline.', where: null } }, 'b2.json')], root, midnight)
    assert.deepEqual(r, { code: 0, text: 'added 1; 2 still to score' }) // flood1 was scored yesterday, so only rates1 and rates2 remain
    assert.deepEqual(Object.keys(readDay(root, '2026-12-16').items), [U.flood1])
    assert.deepEqual(Object.keys(readDay(root, '2026-12-17').items), [U.flood2]) // a fresh file, not a copy
    assert.equal(run(['list'], root, midnight).text.split('\n')[0], '2 article(s) to score')
    // 16:00 UTC the other way round: the 17th has its file, so check is fine; the 18th does not
    assert.equal(run(['check'], root, midnight).code, 0)
    assert.match(run(['check'], root, new Date('2026-12-17T16:00:00Z')).text, /2026-12-18\.json does not exist yet/)
  })
})

test('a file written by run(add) passes the JSON schema', () => {
  const ajv = buildAjv()
  const validate = ajv.getSchema('news.scores.day')
  assert.ok(validate, 'schema news.scores.day is missing')
  withRoot((root) => {
    const first = { [K.flood1]: { basis: 'text', political: true, lean: -0.3, leanParts: lp(-0.3), leanWhy: 'Blames the council for slow warnings.', where: null }, [K.rates1]: { basis: 'page', political: true, lean: 0, leanParts: lp(0), leanWhy: 'Neutral account of the decision.', where: null, market: true, sentiment: 0.1, sentimentParts: sp(0.1), sentimentWhy: 'Rates unchanged, as markets expected.' } }
    assert.equal(run(['add', writeBatch(root, first)], root, NOW).code, 0)
    const second = { [K.flood2]: { basis: 'headline', political: true, lean: 1, leanParts: { words: 1, voices: null, missing: null, helps: 1 }, leanWhy: 'x'.repeat(160), where: null }, [K.rates2]: { basis: 'headline', political: true, lean: -1, leanParts: lp(-1), leanWhy: 'Neutral headline.', where: null, market: true, sentiment: -1, sentimentParts: sp(-1), sentimentWhy: 'Headline only: rates on hold.' } }
    assert.equal(run(['add', writeBatch(root, second, 's.json')], root, new Date('2026-12-16T07:30:00Z')).code, 0)
    const day = readDay(root, '2026-12-16')
    assert.equal(Object.keys(day.items).length, 4)
    assert.ok(validate(day), `run(add) wrote a file the schema refuses:\n${ajv.errorsText(validate.errors)}`)
    // and the check command agrees with the schema
    assert.equal(run(['check'], root, NOW).code, 0)
    // sanity: the schema really does look at the file
    assert.equal(validate({ ...day, items: { ...day.items, [U.flood1]: { ...day.items[U.flood1], lean: 5 } } }), false)
  })
})

// ---------- where it happened (17 Dec 2026) ----------
test('where: "City, State, COUNTRY", "State, COUNTRY", "COUNTRY" or null', () => {
  for (const ok of ['Miami, Florida, US', 'Florida, US', 'West Bengal, IN', 'GB', 'Kyiv, UA', null]) assert.equal(whereProblem(ok), null, String(ok))
  for (const bad of ['Florida', 'Florida, USA', 'a, b, c, US', ', US', '', 42, {}, 'x'.repeat(90) + ', US', '<b>Miami</b>, US']) assert.match(whereProblem(bad), /"where" must be/, String(bad))
  assert.match(whereProblem('London, UK'), /GB/) // says what to write instead
})
test('where: a read without it is refused, so it cannot be forgotten; older files without it stay valid', () => {
  const { where: _w, ...without } = goodRead
  assert.match(readProblems(without, worldArt).join(), /"where" is missing/)
  assert.deepEqual(checkScores(dayOf({ 'https://x.test/1': item() })), [])
  assert.match(checkScores(dayOf({ 'https://x.test/1': item({ where: 'Narnia' }) })).join(), /country code/)
})
test('where: it reaches the file, and null on nearly everything is called out', () => {
  const { items } = batchItems({ [K.flood1]: { ...goodRead, where: 'Florida, US' } }, stories(), NOW_ISO)
  assert.equal(items[U.flood1].where, 'Florida, US')
  assert.match(lazyProblems(many(50, () => ({ where: null })), rates).join(), /"where" is null on 50 of 50/)
  assert.deepEqual(lazyProblems(many(50, (i) => ({ where: i % 2 ? 'US' : null })), rates), [])
})

// ---------- the article's own text, and nothing to place (25 Dec 2026) ----------
const BODY = 'The minister said the levy would “protect households”. The opposition called it a tax grab, and said small firms would pay for it.'
const withBody = { ...worldArt, body: BODY }
const opened = { ...goodRead, basis: 'opening', quote: 'The opposition called it a tax grab' }

test('list hands over the collected text, and says how many have it', () => {
  withRoot((root) => {
    writeFileSync(join(root, 'news', 'text.json'), JSON.stringify({ built: NOW_ISO, items: { [U.flood1]: { text: BODY } } }))
    const [head, ...rest] = run(['list'], root, NOW).text.split('\n')
    assert.equal(head, '4 article(s) to score, 1 with their text ("body")')
    const lines = rest.map((l) => JSON.parse(l))
    assert.equal(lines.find((l) => l.k === K.flood1).body, BODY)
    assert.ok(lines.filter((l) => l.k !== K.flood1).every((l) => !('body' in l)))
    // and "add" checks against the same text
    const r = run(['add', writeBatch(root, { [K.flood1]: { ...goodRead, basis: 'text' } })], root, NOW)
    assert.equal(r.code, 1)
    assert.match(r.text, /came with its text/)
    assert.equal(run(['add', writeBatch(root, { [K.flood1]: opened })], root, NOW).code, 0)
    const saved = readDay(root, '2026-12-16').items[U.flood1]
    assert.equal(saved.basis, 'opening')
    assert.ok(!('quote' in saved)) // the quote is a proof, not something to keep
  })
})

test('quote: copied from the text, whatever the quote marks, spaces or capitals; never from memory', () => {
  assert.deepEqual(readProblems(opened, withBody), [])
  assert.deepEqual(readProblems({ ...opened, quote: 'the levy would  "protect households".' }, withBody), [])
  assert.match(probs({ ...opened, quote: 'The opposition called it a money grab' }, withBody), /"quote" is not in the article/)
  for (const quote of [undefined, '', 'tax grab', 'x'.repeat(161)]) assert.match(probs({ ...opened, quote }, withBody), /"quote" is missing/)
})

test('basis: an article that came with its text cannot be scored from the headline, and "opening" needs a text', () => {
  for (const basis of ['text', 'headline']) assert.match(probs({ ...goodRead, basis }, withBody), /came with its text/)
  assert.match(probs({ ...goodRead, basis: 'opening' }, worldArt), /came without a "body"/)
})

test('political and market: required, and false means 0 everywhere', () => {
  const { political: _p, ...noFlag } = goodRead
  assert.match(probs(noFlag), /"political" must be true or false/)
  assert.match(probs({ ...goodRead, political: false }), /"political" is false, so "lean" and all its parts must be 0/)
  assert.match(probs({ ...goodRead, political: false, lean: 0, leanParts: { words: 0, voices: 0, missing: 0, helps: 0.02 } }), /all its parts must be 0/)
  assert.deepEqual(readProblems({ ...goodRead, political: false, lean: 0, leanParts: lp(0) }, worldArt), [])
  assert.match(probs({ ...goodFin, market: undefined }, finArt), /"market" must be true or false/)
  assert.match(probs({ ...goodFin, market: false }, finArt), /"market" is false, so "sentiment"/)
  assert.deepEqual(readProblems({ ...goodFin, market: false, sentiment: 0, sentimentParts: sp(0) }, finArt), [])
  assert.match(probs({ ...goodRead, market: true }), /only for finance articles/)
})

test('bunchedProblems: articles with nothing political do not count as lazy zeros, but calling most news "not political" does', () => {
  const urls = urlsOf('np', 40)
  const items = (n) => Object.fromEntries(urls.map((u, i) => [u, withParts(i < n ? 0 : 0.2 + i / 100, { political: i >= n })]))
  assert.deepEqual(bunchedProblems(items(24), artMap(urls)), [])
  assert.match(bunchedProblems(items(30), artMap(urls)).join(), /30 of 40 world articles have "political": false/)
})

test('bunchedProblems: plain headlines scored 0 are honest, so they never trip the zero check', () => {
  const urls = urlsOf('hl', 30)
  const items = (basis) => Object.fromEntries(urls.map((u, i) => [u, withParts(i < 25 ? 0 : 0.2 + i / 100, { political: true, basis })]))
  assert.deepEqual(bunchedProblems(items('headline'), artMap(urls)), [])
  assert.match(bunchedProblems(items('opening'), artMap(urls)).join(), /25 of 30 political/)
})

// ---------- who published it stays hidden, and parts are judged one by one (26 Dec 2026) ----------
test('hideOutlet: the outlet\'s own name goes, other outlets and ordinary words stay', () => {
  assert.equal(hideOutlet('Smith told Fox News Digital on Friday, Fox News said.', 'Fox News'), 'Smith told [this outlet] Digital on Friday, [this outlet] said.')
  assert.equal(hideOutlet('A fox crossed the road; CNN reported it.', 'Fox News'), 'A fox crossed the road; CNN reported it.')
  assert.equal(hideOutlet('PBS NewsHour and PBS News spoke to him.', 'PBS News'), '[this outlet] NewsHour and [this outlet] spoke to him.')
  assert.equal(hideOutlet("The Nightly's reporter", 'The Nightly'), "[this outlet]'s reporter")
  assert.equal(hideOutlet('It happens nightly.', 'The Nightly'), 'It happens nightly.')
  assert.equal(hideOutlet('news.com.au and newsXcomXau', 'news.com.au'), '[this outlet] and newsXcomXau')
  for (const x of [null, undefined, '']) assert.equal(hideOutlet(x, 'Fox News'), x)
  assert.equal(hideOutlet('Plain text', undefined), 'Plain text')
})

test('list hides the outlet inside the text, and a quote is checked against what was shown', () => {
  withRoot((root) => {
    const text = 'The mayor told Zeta Wire News that the levee had held through the night. Rivers were falling by noon.'
    writeFileSync(join(root, 'news', 'text.json'), JSON.stringify({ built: NOW_ISO, items: { [U.flood1]: { text } } }))
    const line = run(['list'], root, NOW).text.split('\n').slice(1).map((l) => JSON.parse(l)).find((l) => l.k === K.flood1)
    assert.ok(!JSON.stringify(line).includes('Zeta'))
    assert.equal(run(['add', writeBatch(root, { [K.flood1]: { ...goodRead, basis: 'opening', quote: 'The mayor told [this outlet] that the levee' } })], root, NOW).code, 0)
  })
})

test('bunchedProblems: one number pasted into every part is called out; headlines and honest reads are not', () => {
  const urls = urlsOf('pp', 20)
  const items = (n, basis = 'text') => Object.fromEntries(urls.map((u, i) => [u, withParts(0.1 + i / 100, { political: true, basis, ...(i < n ? { leanParts: lp(0.1 + i / 100) } : { leanParts: { words: 0, voices: 0.4, missing: 0.1, helps: 0.2 } }) })]))
  assert.match(bunchedProblems(items(6), artMap(urls)).join(), /6 of 20 articles read from their text have one number in every part/)
  assert.deepEqual(bunchedProblems(items(5), artMap(urls)), [])
  assert.deepEqual(bunchedProblems(items(20, 'headline'), artMap(urls)), [])
})
