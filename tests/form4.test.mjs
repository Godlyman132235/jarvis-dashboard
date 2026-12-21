// SEC Form 4 reader: fixed XML in, trades out. No network.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { insiderGroup, parseForm4, readForm4, secUserAgent } from '../api/_lib/form4.js'

// ---------- small XML builders ----------

const person = ({ name = 'Doe Jane', director = 0, officer = 0, title = null, ten = 0 } = {}) =>
  `<reportingOwner><reportingOwnerId><rptOwnerCik>0001234567</rptOwnerCik><rptOwnerName>${name}</rptOwnerName></reportingOwnerId>` +
  `<reportingOwnerRelationship><isDirector>${director}</isDirector><isOfficer>${officer}</isOfficer><isTenPercentOwner>${ten}</isTenPercentOwner><isOther>0</isOther>` +
  `${title ? `<officerTitle>${title}</officerTitle>` : ''}</reportingOwnerRelationship></reportingOwner>`

// shares / price / date are raw inner XML so a test can put a footnote, nothing, or an empty value there
const txn = ({ date = '<value>2026-11-24</value>', code = 'P', shares = '<value>100</value>', price = '<value>10</value>', ad = 'A', after = '<value>1000</value>' } = {}) =>
  `<nonDerivativeTransaction><securityTitle><value>Common Stock</value></securityTitle>` +
  `<transactionDate>${date}</transactionDate><transactionCoding><transactionFormType>4</transactionFormType><transactionCode>${code}</transactionCode></transactionCoding>` +
  `<transactionAmounts><transactionShares>${shares}</transactionShares><transactionPricePerShare>${price}</transactionPricePerShare>` +
  `<transactionAcquiredDisposedCode><value>${ad}</value></transactionAcquiredDisposedCode></transactionAmounts>` +
  `<postTransactionAmounts><sharesOwnedFollowingTransaction>${after}</sharesOwnedFollowingTransaction></postTransactionAmounts></nonDerivativeTransaction>`

const doc = ({ type = '4', issuer = 'Apple Inc.', cik = '0000320193', symbol = 'AAPL', owners = [person()], txns = [txn()] } = {}) =>
  `<?xml version="1.0"?><ownershipDocument><documentType>${type}</documentType>` +
  `<issuer><issuerCik>${cik}</issuerCik><issuerName>${issuer}</issuerName><issuerTradingSymbol>${symbol}</issuerTradingSymbol></issuer>` +
  `${owners.join('')}<nonDerivativeTable>${txns.join('')}</nonDerivativeTable></ownershipDocument>`

// ---------- reading numbers ----------

test('price and shares with a footnote beside <value> are read', () => {
  const xml = doc({
    txns: [txn({
      shares: '<value>500</value><footnoteId id="F2"/>',
      price: '<value>12.3</value><footnoteId id="F1"/>',
      after: '<value>7500</value><footnoteId id="F3"/>',
    })],
  })
  const [r] = readForm4(xml).rows
  assert.equal(r.shares, 500)
  assert.equal(r.price, 12.3)
  assert.equal(r.after, 7500)
})

test('missing price is null, never 0 (absent, empty value, or only a footnote)', () => {
  const absent = `<nonDerivativeTransaction><transactionDate><value>2026-11-24</value></transactionDate><transactionCoding><transactionCode>S</transactionCode></transactionCoding>` +
    `<transactionAmounts><transactionShares><value>100</value></transactionShares></transactionAmounts></nonDerivativeTransaction>`
  const cases = {
    absent: doc({ txns: [absent] }),
    'empty value': doc({ txns: [txn({ price: '<value></value>' })] }),
    'self-closing value': doc({ txns: [txn({ price: '<value/>' })] }),
    'footnote only': doc({ txns: [txn({ price: '<footnoteId id="F1"/>' })] }),
    'empty tag': doc({ txns: [txn({ price: '' })] }),
  }
  for (const [name, xml] of Object.entries(cases)) {
    const [r] = readForm4(xml).rows
    assert.equal(r.price, null, `price should be null (${name})`)
    assert.equal(r.shares, 100, `shares still read (${name})`)
  }
})

test('missing shares is null, never 0 (absent, empty value, or only a footnote)', () => {
  const absent = `<nonDerivativeTransaction><transactionDate><value>2026-11-24</value></transactionDate><transactionCoding><transactionCode>P</transactionCode></transactionCoding>` +
    `<transactionAmounts><transactionPricePerShare><value>10</value></transactionPricePerShare></transactionAmounts></nonDerivativeTransaction>`
  const cases = {
    absent: doc({ txns: [absent] }),
    'empty value': doc({ txns: [txn({ shares: '<value></value>' })] }),
    'footnote only': doc({ txns: [txn({ shares: '<footnoteId id="F1"/>' })] }),
  }
  for (const [name, xml] of Object.entries(cases)) {
    const [r] = readForm4(xml).rows
    assert.equal(r.shares, null, `shares should be null (${name})`)
    assert.equal(r.price, 10, `price still read (${name})`)
  }
})

test('shares owned afterwards, when missing, is null', () => {
  const [r] = readForm4(doc({ txns: [txn({ after: '' })] })).rows
  assert.equal(r.after, null)
})

test('a value that is not a number is null, not 0 or NaN', () => {
  const [r] = readForm4(doc({ txns: [txn({ price: '<value>n/a</value>' })] })).rows
  assert.equal(r.price, null)
})

test('code and buy/sell direction are read; date is a plain day', () => {
  const [buy, sale] = readForm4(doc({ txns: [txn({ code: 'P', ad: 'A' }), txn({ code: 'S', ad: 'D' })] })).rows
  assert.equal(buy.code, 'P')
  assert.equal(buy.acquired, true)
  assert.equal(sale.code, 'S')
  assert.equal(sale.acquired, false)
  assert.equal(buy.date, '2026-11-24')
})

test('a date with a time-zone tail ("2026-11-24-05:00") is cut to the day', () => {
  const [r] = readForm4(doc({ txns: [txn({ date: '<value>2026-11-24-05:00</value>' })] })).rows
  assert.equal(r.date, '2026-11-24')
})

test('a missing date is null', () => {
  const [r] = readForm4(doc({ txns: [txn({ date: '' })] })).rows
  assert.equal(r.date, null)
})

test('parseForm4 returns just the rows of readForm4', () => {
  const xml = doc({ txns: [txn(), txn({ code: 'S' })] })
  assert.deepEqual(parseForm4(xml), readForm4(xml).rows)
})

test('company, number and symbol come from the issuer', () => {
  const f = readForm4(doc({ issuer: 'Apple Inc.', cik: '0000320193', symbol: 'AAPL' }))
  assert.equal(f.company, 'Apple Inc.')
  assert.equal(f.cik, 320193)
  assert.equal(f.symbol, 'AAPL')
})

test('a report with no share trades has no rows (derivative-only reports are not share trades)', () => {
  const xml = `<ownershipDocument><documentType>4</documentType><issuer><issuerCik>1</issuerCik><issuerName>X</issuerName><issuerTradingSymbol>X</issuerTradingSymbol></issuer>` +
    `${person()}<derivativeTable><derivativeTransaction><transactionCoding><transactionCode>M</transactionCode></transactionCoding></derivativeTransaction></derivativeTable></ownershipDocument>`
  assert.deepEqual(readForm4(xml).rows, [])
})

// ---------- text ----------

test('&amp; is decoded in name, title and company', () => {
  const f = readForm4(doc({
    issuer: 'AT&amp;T Inc.',
    owners: [person({ name: 'Smith &amp; Sons Capital', officer: 1, title: 'President &amp; CEO' })],
  }))
  assert.equal(f.who, 'Smith & Sons Capital')
  assert.equal(f.role, 'President & CEO')
  assert.equal(f.company, 'AT&T Inc.')
  assert.equal(f.group, 'ceo')
  assert.equal(f.rows[0].owner, 'Smith & Sons Capital')
  assert.equal(f.rows[0].role, 'President & CEO')
})

test('other entities (&lt; &#39; &#x27;) are decoded too, and spaces are tidied', () => {
  const f = readForm4(doc({ owners: [person({ name: '  O&#39;Brien   &#x27;Pat&#x27;  ' })] }))
  assert.equal(f.who, "O'Brien 'Pat'")
})

// ---------- groups ----------

test('insiderGroup: CEO titles', () => {
  for (const title of ['CEO', 'Chief Executive Officer', 'Co-CEO', 'President & CEO', 'President and Chief Executive Officer', 'Chairman and CEO']) {
    assert.equal(insiderGroup({ officer: true, title, director: false, tenPercent: false }), 'ceo', title)
  }
})

test('insiderGroup: a former CEO is not ceo (still an officer)', () => {
  assert.equal(insiderGroup({ officer: true, title: 'Former CEO', director: false, tenPercent: false }), 'exec')
})

test('insiderGroup: "Chief of Staff to the CEO" is not ceo', () => {
  assert.equal(insiderGroup({ officer: true, title: 'Chief of Staff to the CEO', director: false, tenPercent: false }), 'exec')
})

test('insiderGroup: other officers are exec', () => {
  for (const title of ['CFO', 'Chief Financial Officer', 'Chief Operating Officer', 'EVP, General Counsel', 'Executive Vice President', null]) {
    assert.equal(insiderGroup({ officer: true, title, director: false, tenPercent: false }), 'exec', String(title))
  }
})

test('insiderGroup: director, director who also owns 10%, 10% only, none', () => {
  assert.equal(insiderGroup({ officer: false, title: null, director: true, tenPercent: false }), 'director')
  assert.equal(insiderGroup({ officer: false, title: null, director: true, tenPercent: true }), 'director')
  assert.equal(insiderGroup({ officer: false, title: null, director: false, tenPercent: true }), 'owner')
  assert.equal(insiderGroup({ officer: false, title: null, director: false, tenPercent: false }), 'other')
})

test('insiderGroup: a CEO who is also a director is still ceo (the most senior job)', () => {
  assert.equal(insiderGroup({ officer: true, title: 'CEO', director: true, tenPercent: true }), 'ceo')
})

test('a CEO title on someone who is not an officer does not make a ceo', () => {
  assert.equal(insiderGroup({ officer: false, title: 'CEO', director: false, tenPercent: false }), 'other')
})

test('readForm4 sorts one filer into a group from the XML flags', () => {
  const g = (p) => readForm4(doc({ owners: [person(p)] })).group
  assert.equal(g({ officer: 1, title: 'CEO' }), 'ceo')
  assert.equal(g({ officer: 1, title: 'CFO' }), 'exec')
  assert.equal(g({ director: 1 }), 'director')
  assert.equal(g({ director: 1, ten: 1 }), 'director')
  assert.equal(g({ ten: 1 }), 'owner')
  assert.equal(g({}), 'other')
})

test('role text lists every job the person has; no job gives null', () => {
  assert.equal(readForm4(doc({ owners: [person({ director: 1, officer: 1, title: 'CEO', ten: 1 })] })).role, 'Director, CEO, 10% owner')
  assert.equal(readForm4(doc({ owners: [person({ officer: 1 })] })).role, 'Officer')
  assert.equal(readForm4(doc({ owners: [person({})] })).role, null)
})

// ---------- joint filings ----------

test('a joint filing picks the most senior person and counts the others', () => {
  const xml = doc({
    owners: [
      person({ name: 'Big Fund LP', ten: 1 }),
      person({ name: 'Board Member', director: 1 }),
      person({ name: 'Chief Boss', officer: 1, title: 'Chief Executive Officer' }),
    ],
  })
  const f = readForm4(xml)
  assert.equal(f.who, 'Chief Boss')
  assert.equal(f.group, 'ceo')
  assert.equal(f.role, 'Chief Executive Officer')
  assert.equal(f.others, 2)
  assert.equal(f.rows[0].owner, 'Chief Boss')
})

test('joint filing seniority: exec beats director beats 10% owner beats nobody in particular', () => {
  const pick = (...owners) => readForm4(doc({ owners })).who
  assert.equal(pick(person({ name: 'D', director: 1 }), person({ name: 'E', officer: 1, title: 'CFO' })), 'E')
  assert.equal(pick(person({ name: 'O', ten: 1 }), person({ name: 'D', director: 1 })), 'D')
  assert.equal(pick(person({ name: 'X' }), person({ name: 'O', ten: 1 })), 'O')
})

test('a single filer has no "others"', () => {
  assert.equal(readForm4(doc()).others, 0)
})

// ---------- amended reports ----------

test('a 4/A sets amended; a plain 4 does not', () => {
  assert.equal(readForm4(doc({ type: '4/A' })).amended, true)
  assert.equal(readForm4(doc({ type: '4' })).amended, false)
})

test('a report with no document type is not amended', () => {
  const xml = doc().replace(/<documentType>.*?<\/documentType>/, '')
  assert.equal(readForm4(xml).amended, false)
})

// ---------- who to contact ----------

test('secUserAgent adds a valid contact', () => {
  const ua = secUserAgent({ SEC_CONTACT: 'contact@example.com' })
  assert.ok(ua.startsWith('jarvis-dashboard'), ua)
  assert.ok(ua.includes('contact@example.com'), ua)
})

test('secUserAgent trims spaces and a trailing newline around a valid contact', () => {
  assert.ok(secUserAgent({ SEC_CONTACT: '  contact@example.com\n' }).endsWith(' contact@example.com'))
})

test('secUserAgent without a contact still names the tool, with no address', () => {
  const none = secUserAgent({})
  assert.ok(none.startsWith('jarvis-dashboard'))
  assert.ok(!none.includes('@'))
  assert.equal(secUserAgent({ SEC_CONTACT: '' }), none)
  assert.equal(secUserAgent({ SEC_CONTACT: undefined }), none)
})

test('secUserAgent ignores an invalid or multi-line contact (no header tricks)', () => {
  const none = secUserAgent({})
  const bad = [
    'not an email',
    'contact@example', // no dot after the @
    'contact @example.com',
    '@example.com',
    '<contact@example.com>',
    'contact@example.com\nX-Injected: yes',
    'contact@example.com\r\nX-Injected: yes',
    'first@example.com\nsecond@example.com',
    'a@example.com b@example.com',
  ]
  for (const SEC_CONTACT of bad) {
    const ua = secUserAgent({ SEC_CONTACT })
    assert.equal(ua, none, JSON.stringify(SEC_CONTACT))
    assert.ok(!/[\r\n]/.test(ua))
  }
})
