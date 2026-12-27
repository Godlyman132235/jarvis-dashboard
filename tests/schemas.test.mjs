import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
// Phase 0, check 5: a malformed data file must fail loudly.
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildAjv, schemaIds, validateDataDir, MAP, DATA_DIR } from './validate.mjs'

const T = '2026-11-23T01:00:00Z'
// shared with the app's own checks (app/src/chat/core.test.ts)
const CHATS = JSON.parse(readFileSync(new URL('./fixtures/chats.json', import.meta.url), 'utf8'))
const WIDGETS = JSON.parse(readFileSync(new URL('./fixtures/widgets.json', import.meta.url), 'utf8')) // shared with app/src/finance/widgets/core.test.ts
const INVESTORS = JSON.parse(readFileSync(new URL('./fixtures/investors.json', import.meta.url), 'utf8')) // made-up holders, real letter quotes; shared with app/src/finance/view/end.test.tsx
const oneName = (o) => ({ ...INVESTORS, names: { MSFT: { ...INVESTORS.names.MSFT, ...o } } })
const widgetFile = (widgets, history = []) => ({ v: 1, widgets, history })
const WC = { id: 'c1', widget: 'wnote01', at: T, by: 'app', action: 'remove', part: 'shown', before: { removed: false } }
const chatCase = (id) => ({ good: CHATS[id].good[0], bad: CHATS[id].bad[0], more: CHATS[id].bad.slice(1) })
// a minimal valid to-do; reminder cases spread it and change only `remind`
const R = { id: 'r0', title: 'Laundry', priority: 4, categories: [], due: '2026-11-30', done: false, created: T, updated: T }
// a minimal valid news summary (the perSource cases spread it and change only perSource), and n valid perSource entries
const PS_ITEM = { short: 'Shares fell, according to the exchange.', sources: [{ outlet: 'ABC News', url: 'https://www.abc.net.au/a' }], written: T }
// a minimal valid article score (the news.scores.day cases spread it and change one field)
const SC = { outlet: 'abc-au', basis: 'page', lean: -0.2, leanWhy: 'Quotes only the union side of the dispute.', sentiment: null, sentimentWhy: null, scored: T }
const AD = 'https://www.abc.net.au/a'
// minimal valid insider samples (the market.insiders.* cases spread them and change one field)
const CT = { acc: '0001696841-26-000022', cik: 1696841, ticker: 'ACME', company: 'Acme Corp', who: 'Smith Jane A', role: 'Chief Executive Officer', group: 'ceo', side: 'buy', date: '2026-12-16', filed: '2026-12-18', shares: 1000, price: 12.5, value: 12500 }
const CF = { built: T, source: 'SEC EDGAR Form 4', from: '2026-12-01', unread: 0, note: null, trades: [CT] }
const PT = { ticker: 'NVDA', cik: 1045810, asset: 'NVIDIA Corporation - Common Stock', kind: 'ST', type: 'buy', date: '2026-12-10', min: 1001, max: 15000, owner: 'self', note: null, amended: false }
const PR = { doc: '20034567', year: 2026, filed: '2026-12-15', name: 'Hon. Jane Doe', district: 'CA12', scanned: false, trades: [PT] }
const PF = { built: T, source: 'US House Clerk periodic transaction reports', from: '2026-12-01', unread: 0, note: null, reports: [PR] }
const IS = { built: T, seen: { '2026-12-18': ['0001696841-26-000022'] } }
const perSourceList = (n) => Array.from({ length: n }, (_, i) => ({ url: `https://news.example/${i}`, outlet: `Outlet ${i}`, sentiment: 0 }))

// good = must validate; bad = must be rejected.
const CASES = {
  'research.investors': {
    good: INVESTORS,
    // a quote without a link, a holding without the day it was filed: refused
    bad: oneName({ quotes: [{ ...INVESTORS.names.MSFT.quotes[0], url: undefined }] }),
    more: [
      oneName({ quotes: [{ ...INVESTORS.names.MSFT.quotes[0], url: 'http://x.example' }] }),
      oneName({ holders: [{ ...INVESTORS.names.MSFT.holders[0], filed: null }] }),
      oneName({ holders: [{ ...INVESTORS.names.MSFT.holders[0], kind: 'famous' }] }),
    ],
  },
  'portfolio.decisions': {
    good: [[{ id: 'd1', ticker: 'NVDA', action: 'buy', day: '2026-12-27', reason: 'Made up', price: { value: 100, currency: 'USD', at: T }, later: '', created: T, updated: T }]][0],
    bad: [{ id: 'd1', ticker: 'NVDA', action: 'short', day: '2026-12-27', reason: 'Made up', price: null, later: '', created: T, updated: T }],
    more: [[{ id: 'd1', ticker: 'NVDA', action: 'buy', day: '2026-12-27', reason: '', price: null, later: '', created: T, updated: T }]],
  },
  'portfolio.limits': {
    good: { company: 15, us: null, updated: T },
    bad: { company: 0, us: 30, updated: T },
    more: [{ company: 15, us: 101, updated: T }, { company: 15, updated: T }, { company: '15', us: 30, updated: T }],
  },
  'todos.items': {
    good: [{ id: 't1', title: 'Essay', desc: null, due: '2026-11-27', dueTime: '09:00', priority: 1, categories: ['School'], subtasks: [{ id: 's1', title: 'Outline', done: false }], done: false, doneAt: null, created: T, updated: T }],
    bad:  [{ id: 't1', title: 'Essay', priority: 5, categories: ['School'], done: false, created: T, updated: T }],
  },
  'todos.items (custom fields)': {
    schema: 'todos.items',
    good: [{ id: 't2', title: 'Gloves', priority: 4, categories: ['Gear'], labels: ['shop'], section: 'Kit', repeat: 'every 2 weeks', done: false, created: T, updated: T }],
    bad:  [{ id: 't2', title: 'Gloves', priority: 4, categories: ['Gear'], repeat: 'sometimes', done: false, created: T, updated: T }],
  },
  'todos.items (reminders)': {
    schema: 'todos.items',
    good: [
      { ...R, id: 'r1', remind: { time: '17:00' } },
      { ...R, id: 'r2', dueTime: '10:00', remind: { before: 60, every: 30 } },
      { ...R, id: 'r3', remind: { time: '20:00', every: null } },
      { ...R, id: 'r4', dueTime: '09:00', remind: null },
      { ...R, id: 'r5', dueTime: '09:00', remind: { before: 0, every: 15 } },
      { ...R, id: 'r6', dueTime: '23:00', remind: { before: 720 } },
    ],
    bad: [{ ...R, remind: { time: '5pm' } }], // not HH:MM
    // each of these must be refused on its own (one file per sample)
    more: [
      [{ ...R, remind: { time: '17:00', before: 30 } }], // both forms at once
      [{ ...R, remind: { before: -5 } }], // negative
      [{ ...R, remind: { before: 721 } }], // over 12 hours
      [{ ...R, remind: { before: 30.5 } }], // not whole minutes
      [{ ...R, remind: { time: '17:00', every: 10 } }], // repeat not 15/30/60
      [{ ...R, remind: { before: 30, every: '30' } }], // repeat as text
      [{ ...R, remind: {} }], // neither form
      [{ ...R, remind: { every: 30 } }], // repeat with no time
      [{ ...R, remind: 'tomorrow' }], // not an object
      [{ ...R, remind: { time: '17:00', note: 'hi' } }], // extra key
      [{ ...R, remind: { time: '24:00' } }], // not a real time
    ],
  },
  'requests.request': {
    good: { id: 'rmabc123', text: 'Move gym to 6pm tomorrow', created: T, device: 'iPhone', status: 'pending', doneAt: null, result: null },
    bad:  { id: 'rmabc123', text: 'x', created: T, device: 'iPhone', status: 'maybe' },
  },
  'chats.projects': chatCase('chats.projects'),
  'chats.chat': chatCase('chats.chat'),
  'todos.settings': {
    good: { categories: [{ name: 'School', color: '#4C7DFF' }], labels: ['exam'], priorityNames: { 1: 'Urgent', 2: 'High', 3: 'Medium', 4: 'Low' }, filters: [{ id: 'f1', name: 'School this week', categories: ['School'], due: 'week' }], updated: T },
    bad:  { categories: [{ name: 'School', color: 'blue' }], labels: [], priorityNames: { 1: 'a', 2: 'b', 3: 'c', 4: 'd' }, filters: [], updated: T },
  },
  'habits.habits': {
    good: [{ id: 'h1', name: 'Read', days: [1, 3, 5], remindAt: '18:00', created: T }],
    bad:  [{ id: 'h1', name: 'Read', days: [1], remindAt: '6pm', created: T }],
  },
  'habits.habits (reminders)': {
    schema: 'habits.habits',
    good: [
      { id: 'h2', name: 'Gym', days: [1, 3], remindAt: null, created: T }, // no reminder
      { id: 'h3', name: 'Read', days: [0, 1, 2, 3, 4, 5, 6], remindAt: '20:00', remindEvery: 30, created: T },
      { id: 'h4', name: 'Stretch', days: [1], remindAt: '07:30', remindEvery: null, created: T },
    ],
    bad: [{ id: 'h2', name: 'Read', days: [1], remindAt: '18:00', remindEvery: 20, created: T }], // repeat not 15/30/60
    more: [
      [{ id: 'h3', name: 'Read', days: [1], remindAt: '18:00', remindEvery: '30', created: T }], // repeat as text
      [{ id: 'h4', name: 'Read', days: [1], remindAt: '', created: T }], // empty is not null
      [{ id: 'h5', name: 'Read', days: [1], remindAt: '25:00', created: T }], // not a real time
      [{ id: 'h6', name: 'Read', days: [1], created: T }], // remindAt is still required (a time, or null)
    ],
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
  'portfolio.widgets': {
    good: widgetFile(WIDGETS.good, [WC, { ...WC, id: 'c2', action: 'undo', before: { removed: true }, undoes: 'c1' }, { ...WC, id: 'c3', action: 'change', part: 'content', before: { settings: { range: '1Y' } }, unset: ['settings.show'] }]),
    bad: widgetFile([], [{ ...WC, action: 'run' }]),
    more: [widgetFile([], [{ ...WC, before: { script: 'x' } }]), widgetFile([], [{ ...WC, unset: ['id'] }]), ...WIDGETS.bad.map((w) => widgetFile([w])), { v: 2, widgets: [] }, []],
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
  'alerts.settings (remindTimes)': {
    schema: 'alerts.settings',
    good: { remindTimes: ['17:00', '20:00'], updated: T },
    bad: { remindTimes: ['17:00'] }, // only one
    more: [
      { remindTimes: ['17:00', '20:00', '21:00'] }, // three
      { remindTimes: ['5pm', '20:00'] }, // not times
      { remindTimes: '17:00,20:00' }, // not a list
    ],
  },
  'alerts.state': {
    good: { lastRun: T, sent: { 'NVDA|up|5|2026-11-26': T }, held: [{ key: 'BHP.AX|down|5|2026-11-27', ticker: 'BHP.AX', name: 'BHP Group', dir: 'down', tier: 5, tradingDate: '2026-11-27', pct: -5.27, price: 43.1, prevClose: 45.5, currency: 'AUD', asOf: T, market: 'ASX', delayed: true, source: 'Yahoo Finance', relation: 'holding', index: null, wake: false, heldAt: T, heldFor: 'quiet' }], updated: T },
    bad:  { sent: { 'nvda up 5': T }, held: [{ key: 'x', ticker: 'NVDA' }] },
  },
  'alerts.calendar': {
    good: { sent: { 'results|NVDA|2027-01-31': ['2027-02-24'], 'exdiv|BRK.B': ['2027-03-03'], 'bank|RBA|2027-02': ['2027-02-09'] }, updated: T },
    bad:  { sent: { 'results|nvda|': ['2027-02-24'] }, updated: T },
    more: [{ sent: { 'exdiv|NVDA': ['soon'] } }, { sent: { 'exdiv|NVDA': '2027-02-24' } }],
  },
  'alerts.digest': {
    good: { sent: '2027-01-03', news: { 'VAS.AX': [{ day: '2026-12-29', title: 'Made up', outlet: 'ABC News', urls: ['https://www.abc.net.au/a'] }] }, updated: T },
    bad:  { sent: 'Sunday', news: {}, updated: T },
    more: [{ news: { 'VAS.AX': [{ day: '2026-12-29', title: 'Made up', outlet: 'ABC News', urls: [] }] } }, { news: { 'vas ax': [] } }],
  },
  'news.reasons': {
    good: { week: '2027-01-03', written: T, items: { d1: { verdict: 'doubt', why: 'Made up', url: 'https://www.abc.net.au/a' }, d2: { verdict: 'untested', why: 'Made up', url: null } } },
    bad:  { week: '2027-01-03', written: T, items: { d1: { verdict: 'sell', why: 'Made up' } } },
    more: [{ week: '2027-01-03', written: T, items: { d1: { verdict: 'stands', why: 'Made up', url: 'http://x.example' } } }, { written: T, items: {} }],
  },
  'alerts.breaking': {
    good: { sent: { s1abc: T }, seen: { s1abc: 4, s2def: 1 }, held: ['s2def'], day: '2026-12-18', today: 1, updated: T },
    bad:  { sent: { s1abc: 'yesterday' }, seen: { s1abc: -1 }, held: 's2def', day: '18 Dec', today: 1, updated: T },
  },
  'morning.brief': {
    good: { v: 1, day: '2026-12-29', built: T, blocks: [{ title: 'Study', start: T, end: T, allDay: false }], todos: [{ id: 't1', title: 'Essay', when: 'today', time: '16:00' }], moreTodos: 0, newsAt: T, world: [{ title: 'RBA holds', url: 'https://www.abc.net.au/a', outlet: 'ABC News', outlets: 3, note: null, mine: null }], markets: [] },
    bad:  { v: 1, day: '2026-12-29', built: T, blocks: [], todos: [], moreTodos: 0, newsAt: T, world: [], markets: [], portfolioValue: 1512.4 },
  },
  'morning.latest': {
    good: { v: 1, day: '2026-12-29', written: T, gmail: { status: 'ok', important: [{ sender: 'Ms Nguyen', topic: 'Excursion form', reply: true, link: 'https://mail.google.com/mail/u/0/#all/18c2f0a1b2c3d4e5' }], skipped: 14 }, outlook: { status: 'not-connected', important: [], skipped: 0 }, reconnect: { status: 'ok', items: [{ kind: 'post', className: 'Chemistry', title: 'Titration notes' }] } },
    bad:  { v: 1, day: '2026-12-29', written: T, gmail: { status: 'ok', important: [{ sender: 'Ms Nguyen', topic: 'Excursion form', reply: true, link: null, body: 'Dear Sahaj' }], skipped: 14 }, outlook: { status: 'not-connected', important: [], skipped: 0 }, reconnect: { status: 'ok', items: [] } },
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
    more: [
      { built: T, feeds: [], avRuns: -1 },
      { built: T, feeds: [], avTries: 1.5 },
      { built: T, feeds: [], avScored: -1 },
      { built: T, feeds: [], avAt: 'yesterday' },
      { built: T, feeds: [], avNote: 'x'.repeat(401) },
      { built: T, feeds: [], avNote: 5 },
    ],
  },
  'news.meta (Alpha Vantage runs)': {
    schema: 'news.meta',
    good: { built: T, tried: T, feeds: [], sentiment: 'alphavantage', avDate: '2026-11-26', avRuns: 1, avTries: 2, avAt: T, avNote: 'financial_markets: rate limit | earnings: 0 articles', avScored: 3 },
    bad:  { built: T, feeds: [], avDate: '2026-11-26', avRuns: '1' },
    more: [{ built: T, feeds: [], avDate: '2026-11-26', avRuns: 1, avTries: 1, avAt: T, avNote: null, avScored: 0, avExtra: true }],
  },
  'news.summary': {
    good: { short: 'The RBA left the cash rate unchanged, according to its statement.', long: null, framing: { left: null, right: null }, sentiment: null, sources: [{ outlet: 'ABC News', url: 'https://www.abc.net.au/a' }], written: T },
    bad:  { short: 'The RBA left the cash rate unchanged.', sources: [], written: T },
    more: [
      // perSource: one dot per source (finance stories with no Alpha Vantage score)
      { ...PS_ITEM, perSource: [{ url: 'https://www.abc.net.au/a', outlet: 'ABC News', sentiment: 1.5 }] },
      { ...PS_ITEM, perSource: [{ url: 'https://www.abc.net.au/a', outlet: 'ABC News', sentiment: -1.01 }] },
      { ...PS_ITEM, perSource: [{ url: 'https://www.abc.net.au/a', outlet: 'ABC News', sentiment: '0.2' }] },
      { ...PS_ITEM, perSource: [{ url: 'https://www.abc.net.au/a', outlet: 'ABC News', sentiment: null }] },
      { ...PS_ITEM, perSource: [{ url: 'https://www.abc.net.au/a', outlet: 'ABC News' }] },
      { ...PS_ITEM, perSource: [{ url: 'https://www.abc.net.au/a', sentiment: 0.1 }] },
      { ...PS_ITEM, perSource: [{ outlet: 'ABC News', sentiment: 0.1 }] },
      { ...PS_ITEM, perSource: [{ url: 'https://www.abc.net.au/a', outlet: '', sentiment: 0.1 }] },
      { ...PS_ITEM, perSource: [{ url: 'not a url', outlet: 'ABC News', sentiment: 0.1 }] },
      { ...PS_ITEM, perSource: [{ url: 'https://www.abc.net.au/a', outlet: 'ABC News', sentiment: 0.1, reason: 'extra key' }] },
      { ...PS_ITEM, perSource: [null] },
      { ...PS_ITEM, perSource: 'ABC News: 0.1' },
      { ...PS_ITEM, perSource: { url: 'https://www.abc.net.au/a', outlet: 'ABC News', sentiment: 0.1 } },
      { ...PS_ITEM, perSource: perSourceList(31) },
    ],
  },
  'news.summary (perSource)': {
    schema: 'news.summary',
    good: { ...PS_ITEM, long: null, framing: null, sentiment: -0.4, sentimentReason: 'Profit fell 12%, the company said.', perSource: [{ url: 'https://www.abc.net.au/a', outlet: 'ABC News', sentiment: -1 }, { url: 'https://www.sbs.com.au/b', outlet: 'SBS News', sentiment: 1 }, { url: 'https://www.sbs.com.au/c', outlet: 'SBS News', sentiment: 0 }] },
    bad:  { ...PS_ITEM, perSource: [{ url: 'https://www.abc.net.au/a', outlet: 'ABC News', sentiment: 1.0001 }] },
  },
  'news.summary (perSource null)': {
    schema: 'news.summary',
    good: { ...PS_ITEM, perSource: null },
    bad:  { ...PS_ITEM, perSource: 'null' },
  },
  'news.summary (perSource 30 entries)': {
    schema: 'news.summary',
    good: { ...PS_ITEM, perSource: perSourceList(30) },
    bad:  { ...PS_ITEM, perSource: perSourceList(31) },
  },
  'news.summaries.day': {
    good: { written: T, items: {
      s1abc: { short: 'The RBA left the cash rate unchanged, according to its statement.', sources: [{ outlet: 'ABC News', url: 'https://www.abc.net.au/a' }], written: T },
      s2abc: { ...PS_ITEM, sentiment: -0.4, sentimentReason: 'Profit fell 12%, the company said.', perSource: [{ url: 'https://www.abc.net.au/a', outlet: 'ABC News', sentiment: -0.4 }, { url: 'https://www.sbs.com.au/b', outlet: 'SBS News', sentiment: 1 }] },
      s3abc: { ...PS_ITEM, perSource: null },
      s4abc: { ...PS_ITEM, perSource: perSourceList(30) },
    } },
    bad:  { written: T, items: { 'not an id': { short: 'x', sources: [], written: T } } },
    more: [
      { written: T, items: { s1abc: { ...PS_ITEM, perSource: [{ url: 'https://www.abc.net.au/a', outlet: 'ABC News', sentiment: 2 }] } } },
      { written: T, items: { s1abc: { ...PS_ITEM, perSource: [{ url: 'https://www.abc.net.au/a', outlet: 'ABC News', sentiment: 0.1, extra: true }] } } },
      { written: T, items: { s1abc: { ...PS_ITEM, perSource: perSourceList(31) } } },
      { written: T, items: { s1abc: PS_ITEM, s2abc: { ...PS_ITEM, perSource: 'nope' } } },
    ],
  },
  'news.text': {
    good: { built: '2026-12-25T05:20:00Z', items: { 'https://a.test/1': { text: 'The opening of an article.' } } },
    bad: { built: '2026-12-25T05:20:00Z', items: { 'http://a.test/1': { text: 'Not a secure address.' } } },
  },
  'news.scores.day': {
    good: { written: T, items: {
      [AD]: SC,
      'https://www.sbs.com.au/b': { ...SC, outlet: 'sbs', basis: 'headline', lean: 0, leanWhy: 'Plain report of the decision, no political side.', sentiment: -0.4, sentimentWhy: 'Profit fell 12%, the company said.' },
      'http://plain.example/c': { ...SC, basis: 'text', lean: 1, leanWhy: 'x'.repeat(160), sentiment: 1, sentimentWhy: 'x'.repeat(160) },
      'https://www.abc.net.au/d': { ...SC, lean: -1, sentiment: -1, sentimentWhy: 'Shares collapsed.' },
    } },
    bad:  { written: T, items: { 'not an address': SC } }, // the key must be a web address
    more: [
      { written: T, items: { [AD]: { ...SC, lean: 1.5 } } }, // lean over 1
      { written: T, items: { [AD]: { ...SC, lean: -1.01 } } }, // lean under -1
      { written: T, items: { [AD]: { ...SC, lean: '0.2' } } }, // lean as text
      { written: T, items: { [AD]: { ...SC, lean: null } } }, // lean is always a number
      { written: T, items: { [AD]: { ...SC, basis: 'guess' } } }, // not page / text / headline
      { written: T, items: { [AD]: { ...SC, leanWhy: '' } } }, // reason empty
      { written: T, items: { [AD]: { ...SC, leanWhy: 'x'.repeat(161) } } }, // reason over 160
      { written: T, items: { [AD]: { ...SC, sentiment: 2, sentimentWhy: 'Out of range.' } } }, // sentiment over 1
      { written: T, items: { [AD]: { ...SC, sentiment: '0.1', sentimentWhy: 'As text.' } } }, // sentiment as text
      { written: T, items: { [AD]: { ...SC, sentiment: 0.1, sentimentWhy: 'x'.repeat(161) } } }, // sentiment reason over 160
      { written: T, items: { [AD]: { ...SC, outlet: '' } } }, // outlet empty
      { written: T, items: { [AD]: { ...SC, scored: 'yesterday' } } }, // not a date-time
      { written: T, items: { [AD]: { ...SC, mood: 1 } } }, // unknown field
      { written: T, items: { [AD]: (({ leanWhy, ...rest }) => rest)(SC) } }, // leanWhy missing
      { written: T, items: { [AD]: (({ sentiment, ...rest }) => rest)(SC) } }, // sentiment missing (null is needed)
      { written: T, items: [SC] }, // items as a list
      { items: { [AD]: SC } }, // no "written"
      { written: T, items: {}, extra: true }, // unknown top-level key
    ],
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
  'research.stocks': {
    good: { built: T, avDate: '2026-12-10', avCalls: 19, note: null, names: {
      NVDA: { overview: { fetched: T, source: 'Alpha Vantage company overview', name: 'NVIDIA', sector: 'Technology', industry: 'Semiconductors', currency: 'USD', marketCap: 4.3e12, eps: 2.94, peTrailing: 60.1, peForward: 38.2, peg: 1.1, beta: 1.7, dividendPerShare: 0.04, dividendYield: 0.0002, exDividendDate: '2026-12-04', targetPrice: 220, ratings: { strongBuy: 10, buy: 40, hold: 5, sell: 1, strongSell: 0 }, profitMargin: 0.53, revenueGrowthYoY: 0.62, earningsGrowthYoY: 0.6, latestQuarter: '2026-10-31' },
        earnings: { fetched: T, source: 'Alpha Vantage earnings calendar', reportDate: '2027-02-25', fiscalDateEnding: '2027-01-31', estimate: 0.85, currency: 'USD' } },
      'BRK.B': { earnings: null },
    } },
    bad: { built: T, avDate: '2026-12-10', avCalls: 1, note: null, names: { nvda: { earnings: null } } },
    more: [
      { built: T, avDate: '2026-12-10', avCalls: -1, note: null, names: {} },
      { built: T, avDate: '2026-12-10', avCalls: 1, note: null, names: { NVDA: { earnings: { reportDate: 'soon' } } } },
      { built: T, avDate: '2026-12-10', avCalls: 1, note: null, names: { NVDA: { secret: 'x' } } },
    ],
  },
  'market.insiders.companies': {
    good: { ...CF, unread: 3, note: '3 reports could not be read; trying again next run', trades: [
      CT,
      { ...CT, acc: '0001045810-26-000101', cik: 1045810, ticker: 'BRK-B', company: null, who: 'Doe John', role: null, group: 'owner', side: 'sell', shares: null, price: null, value: null },
      { ...CT, ticker: null, group: 'other', shares: 0.5, price: 0.01, value: 0.005 },
    ] },
    bad:  { ...CF, trades: [{ ...CT, value: 0 }] }, // 0 is refused (null = no figure)
    more: [
      { ...CF, trades: [{ ...CT, shares: 0 }] }, // 0 shares
      { ...CF, trades: [{ ...CT, price: -1 }] }, // negative price
      { ...CF, trades: [{ ...CT, group: 'politician' }] }, // politicians live in their own file
      { ...CF, trades: [{ ...CT, group: 'insider' }] }, // unknown group
      { ...CF, trades: [{ ...CT, side: 'other' }] }, // only buy or sell
      { ...CF, trades: [{ ...CT, holdings: 5 }] }, // extra key on a trade
      { ...CF, holdings: [] }, // extra top-level key
      { ...CF, trades: [{ ...CT, acc: '000169684126000022' }] }, // accession without dashes
      { ...CF, trades: [{ ...CT, acc: '0001696841-26-00002' }] }, // accession too short
      { ...CF, trades: [{ ...CT, cik: 0 }] }, // cik starts at 1
      { ...CF, trades: [{ ...CT, cik: null }] }, // cik is always known here
      { ...CF, trades: [{ ...CT, ticker: 'acme' }] }, // lower case
      { ...CF, trades: [{ ...CT, ticker: 'NYSE: ACME' }] }, // not a cleaned ticker
      { ...CF, trades: [{ ...CT, who: '' }] }, // nobody
      { ...CF, trades: [{ ...CT, date: '12/16/2026' }] }, // not a date
      { ...CF, trades: [{ ...CT, filed: null }] }, // filed is always known
      { ...CF, trades: [(({ value, ...rest }) => rest)(CT)] }, // value missing (null is needed)
      { ...CF, unread: -1 }, // negative count
      { ...CF, built: '2026-12-18' }, // not a date-time
      { ...CF, trades: {} }, // not a list
      (({ note, ...rest }) => rest)(CF), // note missing
    ],
  },
  'market.insiders.politicians': {
    good: { ...PF, unread: 1, note: 'one scanned report skipped', reports: [
      PR,
      { ...PR, doc: '10012345', year: 2025, name: 'Smith, John', district: 'TX07', scanned: true, trades: [] },
      { ...PR, doc: '200345678', trades: [
        { ...PT, type: 'partial_sell', owner: 'SP', min: 15001, max: 50000 },
        { ...PT, type: 'exchange', owner: 'JT', kind: 'OP', note: 'options' },
        { ticker: null, cik: null, asset: null, kind: null, type: null, date: null, min: null, max: null, owner: null, note: 'unreadable line', amended: false },
        { ...PT, type: 'sell', owner: 'DC', min: 50000001, max: null },
        { ...PT, min: 0, max: 0 },
      ] },
    ] },
    bad:  { ...PF, reports: [{ ...PR, trades: [{ ...PT, type: 'gift' }] }] }, // unknown trade type
    more: [
      { ...PF, reports: [{ ...PR, trades: [{ ...PT, min: -1 }] }] }, // negative range
      { ...PF, reports: [{ ...PR, trades: [{ ...PT, max: -5 }] }] },
      { ...PF, reports: [{ ...PR, trades: [{ ...PT, min: '1001' }] }] }, // range as text
      { ...PF, reports: [{ ...PR, trades: [{ ...PT, owner: 'XX' }] }] }, // unknown owner code
      { ...PF, reports: [{ ...PR, trades: [{ ...PT, cik: 0 }] }] },
      { ...PF, reports: [{ ...PR, trades: [{ ...PT, ticker: 'nvda' }] }] },
      { ...PF, reports: [{ ...PR, trades: [{ ...PT, date: 'yesterday' }] }] },
      { ...PF, reports: [{ ...PR, trades: [{ ...PT, holdings: 5 }] }] }, // extra key on a trade
      { ...PF, reports: [{ ...PR, trades: [(({ note, ...rest }) => rest)(PT)] }] }, // note missing
      { ...PF, reports: [{ ...PR, holdings: [] }] }, // extra key on a report
      { ...PF, reports: [{ ...PR, doc: '123456' }] }, // doc too short
      { ...PF, reports: [{ ...PR, doc: '2003456789' }] }, // doc too long
      { ...PF, reports: [{ ...PR, doc: '2003456A' }] }, // doc not digits
      { ...PF, reports: [{ ...PR, year: '2026' }] }, // year as text
      { ...PF, reports: [{ ...PR, scanned: 'no' }] }, // not true/false
      { ...PF, reports: [{ ...PR, name: '' }] }, // nobody
      { ...PF, reports: [{ ...PR, filed: '15/12/2026' }] },
      { ...PF, reports: [(({ trades, ...rest }) => rest)(PR)] }, // trades missing
      { ...PF, holdings: [] }, // extra top-level key
      { ...PF, unread: 1.5 }, // not whole
      { ...PF, reports: {} }, // not a list
    ],
  },
  'market.insiders.state': {
    good: { built: T, seen: { '2026-12-18': ['0001696841-26-000022', '0001045810-26-000101'], '2026-12-19': [] } },
    bad:  { built: T, seen: { '18 Dec': ['0001696841-26-000022'] } }, // the key must be a date
    more: [
      { ...IS, seen: { '2026-12-18': ['000169684126000022'] } }, // accession without dashes
      { ...IS, seen: { '2026-12-18': [1696841] } }, // number, not text
      { ...IS, seen: { '2026-12-18': ['0001696841-26-000022', '0001696841-26-000022'] } }, // listed twice
      { ...IS, seen: { '2026-12-18': '0001696841-26-000022' } }, // text, not a list
      { ...IS, seen: [] }, // list, not an object
      { seen: IS.seen }, // built missing
      { built: T }, // seen missing
      { ...IS, built: 'today' }, // not a date-time
      { ...IS, holdings: [] }, // extra key
    ],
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

test('every extra malformed sample (the more lists) is refused on its own', () => {
  const ajv = buildAjv()
  let n = 0
  for (const [id, c] of Object.entries(CASES)) {
    const validate = ajv.getSchema(c.schema ?? id)
    for (const bad of c.more ?? []) {
      n++
      assert.equal(validate(bad), false, `${id} accepted ${JSON.stringify(bad)}`)
    }
  }
  assert.ok(n >= 15, `only ${n} extra samples checked`)
})

test('chats: every shared good sample validates, and a bad chat inside a project folder is found', () => {
  const ajv = buildAjv()
  for (const id of ['chats.projects', 'chats.chat']) for (const g of CHATS[id].good) assert.ok(ajv.getSchema(id)(g), `${id}: ${ajv.errorsText(ajv.getSchema(id).errors)}`)
  const dir = mkdtempSync(join(tmpdir(), 'jarvis-chats-'))
  mkdirSync(join(dir, 'chats/portfolio'), { recursive: true })
  writeFileSync(join(dir, 'chats/projects.json'), JSON.stringify(CHATS['chats.projects'].good[0]))
  writeFileSync(join(dir, 'chats/portfolio/cgood123.json'), JSON.stringify(CHATS['chats.chat'].good[0]))
  writeFileSync(join(dir, 'chats/portfolio/cbad1234.json'), JSON.stringify(CHATS['chats.chat'].bad[0]))
  const found = validateDataDir(dir).filter((r) => r.file.startsWith('chats/'))
  assert.deepEqual(found.map((r) => [r.file, r.ok]).sort(), [['chats/portfolio/cbad1234.json', false], ['chats/portfolio/cgood123.json', true], ['chats/projects.json', true]])
})

test('empty objects and arrays are valid (the Phase 0 skeleton)', () => {
  const ajv = buildAjv()
  for (const id of schemaIds()) {
    const validate = ajv.getSchema(id)
    const empty = Array.isArray(CASES[id].good) ? [] : {}
    if (id.startsWith('chats.') || id === 'news.summary' || id === 'news.summaries.day' || id === 'requests.request' || id === 'news.meta' || id === 'map.meta' || id === 'map.layer' || id === 'reminders.queue' || id === 'research.stocks' || id === 'research.investors' || id === 'portfolio.limits' || id === 'news.scores.day' || id === 'news.reasons' || id === 'news.text' || id.startsWith('market.insiders.') || id.startsWith('morning.')) continue // the chats and morning files (always written whole), one-item files, meta written only by the news job, the queue (always has a header), the research files, his limits (always written whole), the article scores and the insider files (job-written, always have a header)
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
