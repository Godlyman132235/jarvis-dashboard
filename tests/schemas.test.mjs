import { existsSync } from 'node:fs'
// Phase 0, check 5: a malformed data file must fail loudly.
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAjv, schemaIds, validateDataDir, MAP, DATA_DIR } from './validate.mjs'

const T = '2026-11-23T01:00:00Z'

// good = must validate; bad = must be rejected.
const CASES = {
  'todos.items': {
    good: [{ id: 't1', title: 'Essay', desc: null, due: '2026-11-27', dueTime: '09:00', priority: 1, categories: ['School'], subtasks: [{ id: 's1', title: 'Outline', done: false }], done: false, doneAt: null, created: T, updated: T }],
    bad:  [{ id: 't1', title: 'Essay', priority: 5, categories: ['School'], done: false, created: T, updated: T }],
  },
  'todos.items (custom fields)': {
    schema: 'todos.items',
    good: [{ id: 't2', title: 'Gloves', priority: 4, categories: ['Gear'], labels: ['shop'], section: 'Kit', repeat: 'every 2 weeks', done: false, created: T, updated: T }],
    bad:  [{ id: 't2', title: 'Gloves', priority: 4, categories: ['Gear'], repeat: 'sometimes', done: false, created: T, updated: T }],
  },
  'requests.request': {
    good: { id: 'rmabc123', text: 'Move gym to 6pm tomorrow', created: T, device: 'iPhone', status: 'pending', doneAt: null, result: null },
    bad:  { id: 'rmabc123', text: 'x', created: T, device: 'iPhone', status: 'maybe' },
  },
  'todos.settings': {
    good: { categories: [{ name: 'School', color: '#4C7DFF' }], labels: ['exam'], priorityNames: { 1: 'Urgent', 2: 'High', 3: 'Medium', 4: 'Low' }, filters: [{ id: 'f1', name: 'School this week', categories: ['School'], due: 'week' }], updated: T },
    bad:  { categories: [{ name: 'School', color: 'blue' }], labels: [], priorityNames: { 1: 'a', 2: 'b', 3: 'c', 4: 'd' }, filters: [], updated: T },
  },
  'habits.habits': {
    good: [{ id: 'h1', name: 'Read', days: [1, 3, 5], remindAt: '18:00', created: T }],
    bad:  [{ id: 'h1', name: 'Read', days: [1], remindAt: '6pm', created: T }],
  },
  'habits.log': {
    good: { '2026-11-23': ['h1'] },
    bad:  { '23-11-2026': ['h1'] },
  },
  'schedule.blocks': {
    good: [{ id: 'b1', title: 'Muay Thai', category: 'Training', start: T, end: T, source: 'app', templateId: null, updated: T }],
    bad:  [{ id: 'b1', title: 'Muay Thai', category: 'Training', start: T, end: T, source: 'guessed', updated: T }],
  },
  'schedule.template': {
    good: [{ id: 'w1', title: 'School', category: 'School', day: 1, start: '08:20', end: '15:05' }],
    bad:  [{ id: 'w1', title: 'School', category: 'School', day: 7, start: '08:20', end: '15:05' }],
  },
  'schedule.blocks (phase 3 fields)': {
    schema: 'schedule.blocks',
    good: [{ id: 'b2', title: 'Gym', category: 'Gym', start: T, end: T, source: 'app', templateId: null, seriesId: 's1', color: '#2BB673', note: 'legs', pins: ['p1'], updated: T }],
    bad:  [{ id: 'b2', title: 'Gym', category: 'Gym', start: T, end: T, source: 'app', color: 'green', updated: T }],
  },
  'schedule.blocks (repeat rule + exception)': {
    schema: 'schedule.blocks',
    good: [
      { id: 'b3', title: 'Gym', category: 'Gym', start: T, end: T, source: 'app', allDay: false, location: 'PCYC', remindMin: 5, updated: T,
        repeat: { freq: 'weekly', interval: 2, byDay: [1, 3], ends: { type: 'never' }, exdates: ['2026-12-07'], tz: 'Australia/Perth' } },
      { id: 'b4', title: 'Gym (late)', category: 'Gym', start: T, end: T, source: 'app', seriesId: 'b3', recurrenceId: '2026-12-07', repeat: null, remindMin: null, updated: T },
      { id: 'b5', title: 'Run', category: 'Gym', start: T, end: T, source: 'jarvis', repeat: { freq: 'daily', interval: 1, ends: { type: 'count', n: 10 }, tz: 'Australia/Perth' }, updated: T },
      { id: 'b6', title: 'Camp', category: 'Rest', start: T, end: T, source: 'app', allDay: true, repeat: { freq: 'weekly', interval: 1, byDay: [6], ends: { type: 'until', date: '2027-03-01' }, tz: 'Australia/Perth' }, updated: T },
    ],
    bad: [{ id: 'b3', title: 'Gym', category: 'Gym', start: T, end: T, source: 'app', updated: T, repeat: { freq: 'monthly', interval: 0, byDay: [7], ends: { type: 'sometime' }, tz: 'Australia/Perth' } }],
  },
  'schedule.pins': {
    good: [{ id: 'p1', name: 'Exam', icon: '📝', color: '#F26B2B', note: null, updated: T }],
    bad:  [{ id: 'p1', name: 'Exam', icon: '📝', color: 'orange', updated: T }],
  },
  'schedule.marks': {
    good: [{ id: 'm1', pinId: 'p1', date: '2026-11-27', time: null, updated: T }, { id: 'm2', pinId: 'p1', date: '2026-11-27', time: '09:00', updated: T }],
    bad:  [{ id: 'm1', pinId: 'p1', date: '27/11/2026', time: null, updated: T }],
  },
  'schedule.categories': {
    good: [{ name: 'School', color: '#4C7DF0' }],
    bad:  [{ name: 'School', color: 'blue' }],
  },
  'holdings.lots': {
    good: [{ id: 'l1', ticker: 'VAS', exchange: 'ASX', date: '2026-10-01', units: 10, price: 98.5, fees: 5, currency: 'AUD', source: 'manual' }],
    bad:  [{ id: 'l1', ticker: 'VAS', exchange: 'ASX', date: '2026-10-01', units: 10, price: 98.5, fees: 5, currency: 'AUD', source: 'typed-it-in' }],
  },
  'watchlist': {
    good: [{ id: 'w-openai', ticker: null, name: 'OpenAI', industry: 'ai-tech', listed: false, tier: 'emerging', note: null, source: 'Company press release', ipo: 'No IPO filed (news-only row)' }],
    bad:  [{ id: 'w-openai', ticker: null, name: 'OpenAI', industry: 'ai-tech', listed: false, tier: 'emerging' }], // no source
  },
  'market.quotes': {
    good: { 'VAS.AX': { price: 98.5, currency: 'AUD', change: 0.2, changePct: 0.2, asOf: T, source: 'Yahoo Finance', stale: false } },
    bad:  { 'VAS.AX': { price: 98.5, currency: 'AUD', asOf: T } },
  },
  'market.quotes (phase 7 fields)': {
    schema: 'market.quotes',
    good: { 'BHP.AX': { price: 43.1, currency: 'AUD', change: -2.4, changePct: -5.27, prevClose: 45.5, name: 'BHP Group', exchange: 'ASX', asOf: T, fetched: T, source: 'Yahoo Finance', delayed: true, suspect: false, stale: false } },
    bad:  { 'BHP.AX': { price: 43.1, currency: 'aud', prevClose: 45.5, asOf: T, source: 'Yahoo Finance' } },
  },
  'market.top20': {
    good: [{ ticker: 'BRK-B', name: 'Berkshire Hathaway', index: 'S&P 500', rank: 10, marketCap: null, source: 'companiesmarketcap.com ranking, S&P 500 members only', sourceUrl: null, asOf: T, reviewBy: '2027-02-27' }],
    bad:  [{ ticker: 'BRK-B', name: 'Berkshire Hathaway', index: 'FTSE 100', rank: 10, asOf: T }], // unknown index, no source
  },
  'alerts.settings': {
    good: { snoozeUntil: null, alertPct: 5, wakePct: 15, leadMinutes: 5, habitTime: '18:00', remindersUrl: 'https://jarvis-reminders.example.workers.dev/health', updated: T },
    bad:  { snoozeUntil: 'tomorrow', habitTime: '6pm', remindersUrl: 'http://not-https' },
  },
  'alerts.state': {
    good: { lastRun: T, sent: { 'NVDA|up|5|2026-11-26': T }, held: [{ key: 'BHP.AX|down|5|2026-11-27', ticker: 'BHP.AX', name: 'BHP Group', dir: 'down', tier: 5, tradingDate: '2026-11-27', pct: -5.27, price: 43.1, prevClose: 45.5, currency: 'AUD', asOf: T, market: 'ASX', delayed: true, source: 'Yahoo Finance', relation: 'holding', index: null, wake: false, heldAt: T, heldFor: 'quiet' }], updated: T },
    bad:  { sent: { 'nvda up 5': T }, held: [{ key: 'x', ticker: 'NVDA' }] },
  },
  'schedule.terms': {
    good: [{ id: 'term-1-2027', name: 'Term 1 2027', start: '2027-02-02', end: '2027-04-09', updated: T }],
    bad:  [{ id: 'term-1-2027', name: 'Term 1 2027', start: '2/2/2027', end: '2027-04-09' }],
  },
  'reminders.queue': {
    good: { v: 1, built: T, until: T, snoozeUntil: null, items: [
      { id: 'block|b1|2026-11-27T16:00:00+08:00', kind: 'block', at: T, send: T, expire: T, title: 'Gym', start: T },
      { id: 'todo|t1|2026-11-27T10:00', kind: 'todo', at: T, send: T, expire: T, title: 'Essay', was: '10:00' },
      { id: 'habit|2026-11-27', kind: 'habit', at: T, send: T, expire: T, title: '', date: '2026-11-27', habits: [{ id: 'h1', name: 'Read' }] },
    ] },
    bad:  { v: 1, built: T, until: T, snoozeUntil: null, items: [{ id: 'x', kind: 'email', at: T, send: T, expire: T, title: 'Hello' }] },
  },
  'market.history': {
    good: [{ time: '2026-11-20', open: 1, high: 2, low: 0.5, close: 1.5, volume: 100 }],
    bad:  [{ time: '20/11/2026', open: 1, high: 2, low: 0.5, close: 1.5 }],
  },
  'market.fx': {
    good: { AUDUSD: { rate: 0.65, asOf: T, source: 'Yahoo Finance' } },
    bad:  { AUD: { rate: 0.65, asOf: T, source: 'Yahoo Finance' } },
  },
  'news.outlets': {
    good: [{ id: 'abc-au', name: 'ABC News', url: 'https://www.abc.net.au/news', feed: 'https://www.abc.net.au/news/feed/51120/rss.xml', via: 'rss', country: 'AU', region: 'AU', desk: 'general', lean: -0.33, rater: 'Media Bias/Fact Check', raterLabel: 'Left-Center', raterUrl: 'https://mediabiasfactcheck.com/abc-news-australia/', raterUpdated: '2026-04-09', factual: 'High', questionable: false, checked: '2026-11-26' }],
    bad:  [{ id: 'abc-au', name: 'ABC News', url: 'https://www.abc.net.au/news', feed: 'https://www.abc.net.au/news/feed/51120/rss.xml', via: 'rss', country: 'AU', region: 'AU', desk: 'general', lean: 5, rater: 'Media Bias/Fact Check', raterLabel: 'Left-Center', checked: '2026-11-26' }],
  },
  'news.stories': {
    good: [{ id: 's1', title: 'RBA holds rates', section: 'finance', regions: ['AU'], topic: 'economy', articles: [{ outlet: 'abc-au', url: 'https://www.abc.net.au/a', time: T, headline: 'RBA holds', opinion: false, sentiment: -0.2, sentimentLabel: 'Somewhat bearish', sentimentBy: 'alphavantage' }], badges: ['Confirmed'], blindSide: null, tickers: ['VAS.AX'], first: T, last: T, score: 12.5 }],
    bad:  [{ id: 's1', title: 'RBA holds rates', section: 'sport', regions: ['AU'], topic: 'economy', articles: [{ outlet: 'abc-au', url: 'https://www.abc.net.au/a', time: T, headline: 'RBA holds' }], badges: ['Confirmed'], tickers: [], first: T, last: T, score: 1 }],
  },
  'news.meta': {
    good: { built: T, feeds: [{ outlet: 'abc-au', ok: true, count: 25 }], extraOutlets: {}, sentiment: 'none' },
    bad:  { feeds: [] },
  },
  'news.summary': {
    good: { short: 'The RBA left the cash rate unchanged, according to its statement.', long: null, framing: { left: null, right: null }, sentiment: null, sources: [{ outlet: 'ABC News', url: 'https://www.abc.net.au/a' }], written: T },
    bad:  { short: 'The RBA left the cash rate unchanged.', sources: [], written: T },
  },
  'news.summaries.day': {
    good: { written: T, items: { s1abc: { short: 'The RBA left the cash rate unchanged, according to its statement.', sources: [{ outlet: 'ABC News', url: 'https://www.abc.net.au/a' }], written: T } } },
    bad:  { written: T, items: { 'not an id': { short: 'x', sources: [], written: T } } },
  },
  'map.layer': {
    good: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [142.4, 38.3] }, properties: { layer: 'natural', id: 'usgs:x1', title: 'M6.1 earthquake', place: 'off Honshu, Japan', time: T, severity: 2, value: 6.1, unit: 'magnitude', source: 'USGS', sourceUrl: 'https://earthquake.usgs.gov/x', asOf: T } }] },
    bad:  { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [142.4, 38.3] }, properties: { layer: 'natural', id: 'x', title: 'Q', place: '', time: T, severity: 2, source: 'USGS', sourceUrl: 'javascript:alert(1)', asOf: T } }] },
  },
  'map.meta': {
    good: { gdeltCursor: '20261126061500', layers: { natural: { asOf: T, ok: true, count: 12, source: 'USGS, GDACS, NASA EONET', licence: 'public domain / cite' } } },
    bad:  { layers: { natural: { ok: true } } },
  },
  'widget': {
    good: { portfolio: { aud: 1000, usd: 650, pctToday: 0.4 }, now: { block: 'Study', until: '19:00' }, todos: [{ title: 'Essay', due: 'due Fri' }], headline: 'RBA holds', written: T },
    bad:  { portfolio: { aud: 1000 } },
  },
  'widget (Phase 8 shape)': {
    schema: 'widget',
    good: { v: 1, written: T, portfolio: { aud: 1512.4, usd: 993.6, pctToday: 0.4, asOf: T, stale: false }, blocks: [{ title: 'Study', start: '2026-11-26T15:00:00+08:00', end: '2026-11-26T16:00:00+08:00', category: 'Study', routine: false }], now: { block: 'Study', until: '16:00' }, next: { block: 'Gym', at: '2026-11-26T16:30:00+08:00' }, todos: [{ title: 'Essay', due: 'due Fri', p: 1 }], headline: { title: 'RBA holds', outlet: 'ABC News', section: 'finance' }, health: { news: { status: 'ok', label: 'Updated 20 min ago', at: T }, alerts: { status: 'off', label: 'Not set up yet (Phase 7)' } } },
    bad:  { v: 1, health: { news: { status: 'great', label: 'x' } } },
  },

}

test('every schema compiles', () => {
  const ajv = buildAjv()
  for (const id of schemaIds()) {
    assert.ok(ajv.getSchema(id), `schema ${id} did not compile`)
  }
})

test('there is a schema for every B3 file, and a test case for every schema', () => {
  const ids = schemaIds().sort()
  const covered = [...new Set(Object.entries(CASES).map(([k, c]) => c.schema ?? k))].sort()
  assert.deepEqual(ids, covered, 'schemas and test cases are out of step')
  for (const entry of MAP) {
    assert.ok(ids.includes(entry.schema), `${entry.file ?? entry.dir} has no schema`)
  }
})

test('good samples validate', () => {
  const ajv = buildAjv()
  for (const [id, c] of Object.entries(CASES)) {
    const validate = ajv.getSchema(c.schema ?? id)
    assert.ok(validate(c.good), `${id} rejected a good sample:\n${ajv.errorsText(validate.errors)}`)
  }
})

test('malformed samples are rejected', () => {
  const ajv = buildAjv()
  for (const [id, c] of Object.entries(CASES)) {
    const validate = ajv.getSchema(c.schema ?? id)
    assert.equal(validate(c.bad), false, `${id} accepted a malformed sample — it must fail loudly`)
  }
})

test('empty objects and arrays are valid (the Phase 0 skeleton)', () => {
  const ajv = buildAjv()
  for (const id of schemaIds()) {
    const validate = ajv.getSchema(id)
    const empty = Array.isArray(CASES[id].good) ? [] : {}
    if (id === 'news.summary' || id === 'news.summaries.day' || id === 'requests.request' || id === 'news.meta' || id === 'map.meta' || id === 'map.layer' || id === 'reminders.queue') continue // one-item files, meta written only by the news job, and the queue (always has a header)
    assert.ok(validate(empty), `${id} rejected the empty skeleton:\n${ajv.errorsText(validate.errors)}`)
  }
})

test(`the real jarvis-data repo validates (${DATA_DIR})`, { skip: !existsSync(DATA_DIR) && 'no jarvis-data folder next to this repo (CI)' }, () => {
  const results = validateDataDir()
  const bad = results.filter((r) => !r.ok)
  assert.equal(
    bad.length, 0,
    'invalid data files:\n' + bad.map((r) => `  ${r.file} (${r.schema}): ${r.errors}`).join('\n'),
  )
  assert.ok(results.length >= 13, `only ${results.length} data files checked`)
})
