// The rules for morning/latest.json (jobs/morning-rules.mjs) with made-up emails: only sender and topic get through.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { checkMorning } from '../jobs/check-morning.mjs'
import { MAX, linkOk, morningProblems, textProblem } from '../jobs/morning-rules.mjs'
import { buildAjv } from './validate.mjs'

const NOW = Date.parse('2026-12-29T07:15:00+08:00')
const GMAIL = 'https://mail.google.com/mail/u/0/#all/18c2f0a1b2c3d4e5'
const email = { sender: 'Ms Nguyen', topic: 'Permission form for the science excursion', reply: true, link: GMAIL }
const file = (over = {}) => ({
  v: 1,
  day: '2026-12-29',
  written: '2026-12-29T07:12:00+08:00',
  gmail: { status: 'ok', important: [email], skipped: 14 },
  outlook: { status: 'not-connected', important: [], skipped: 0 },
  reconnect: { status: 'ok', items: [{ kind: 'mark', className: 'Chemistry', title: 'Mark is up for the titration report' }] },
  ...over,
})
const withEmail = (e) => file({ gmail: { status: 'ok', important: [{ ...email, ...e }], skipped: 0 } })
const schema = buildAjv().getSchema('morning.latest')

test('a file of senders and topics passes, and the schema agrees', () => {
  assert.deepEqual(checkMorning(JSON.stringify(file()), NOW), [])
  assert.ok(schema(file()), JSON.stringify(schema.errors))
})

test('everyday topics are not refused by mistake', () => {
  for (const t of ['Year 12 exam timetable 2027', 'Excursion on 3 February', 'Password reset request', 'Sign-in code from Google', 'Lunch at 12:30 on Friday', 'Re: Muay Thai grading, Thursday 7pm', 'Your Synergy bill is due Friday', "St. Mary's open day", 'Term 1 starts 2 Feb', 'Interview on 14/01'])
    assert.equal(textProblem(t, MAX.topic), null, t)
  for (const s of ['Ms Nguyen', "Dr. O'Brien", 'Commonwealth Bank', 'दिल्ली कार्यालय']) assert.equal(textProblem(s, MAX.sender), null, s)
})

test('email text is refused: extra fields, long text, sentences, greetings, line breaks', () => {
  for (const extra of [{ body: 'x' }, { snippet: 'x' }, { summary: 'x' }]) {
    assert.match(morningProblems(withEmail(extra)).join(), /not allowed/)
    assert.equal(schema(withEmail(extra)), false)
  }
  for (const topic of ['Hi Sahaj, can you send the form back', 'The form is due. Please sign it', 'Form\nPlease sign', 'word '.repeat(15).trim(), 'x'.repeat(91), 'Form\u200bhidden'])
    assert.equal(morningProblems(withEmail({ topic })).length, 1, topic)
  assert.match(morningProblems({ ...file(), notes: 'all the emails' }).join(), /not allowed/)
})

test('dollar amounts are refused, however they are written', () => {
  for (const topic of ['Invoice for $45', 'Invoice for A$1,200', 'You owe 50 dollars', 'Refund of 45.50', 'Pay 300 AUD', 'Bill of 1,200', 'Fee of ₹900', 'Fifty bucks for the ticket', 'Transfer of 2k', 'Invoice for ＄45', 'Balance 350'])
    assert.equal(morningProblems(withEmail({ topic })).length, 1, topic)
})

test('codes, passwords and long numbers are refused', () => {
  for (const topic of ['Your code 482913', 'Code: G-482913', 'Use 482 913 to sign in', 'Use 4 8 2 9 1 3', 'Token A7K29Q', 'Password is swordfish', 'PIN 42', 'four eight two nine', 'Code ４８２９１３', 'كود ٤٨٢٩١٣', 'Ref 48-29-13', 'Order 7781234', 'Passcode: bluebird'])
    assert.equal(morningProblems(withEmail({ topic })).length, 1, topic)
  assert.equal(morningProblems(withEmail({ sender: 'Google 482913' })).length, 1)
})

test('links from inside an email are refused; only a link that opens the email in his own mailbox passes', () => {
  for (const topic of ['See https://evil.example/a', 'Go to evil.com now', 'Write to me@school.test', 'www.evil']) assert.equal(morningProblems(withEmail({ topic })).length, 1, topic)
  const outlook = `https://outlook.office365.com/owa/?ItemID=AAMkAGI2${'x'.repeat(40)}%3D&exvsurl=1&viewmodel=ReadMessageItem`
  assert.ok(linkOk('gmail', GMAIL))
  assert.ok(linkOk('outlook', outlook))
  assert.ok(linkOk('outlook', `https://outlook.office.com/mail/inbox/id/AAQkAGI2${'x'.repeat(40)}%3D`))
  for (const u of ['https://evil.example/', 'http://mail.google.com/mail/u/0/#all/18c2f0a1b2c3d4e5', 'https://mail.google.com.evil.example/mail/u/0/#all/18c2f0a1b2c3d4e5', `${GMAIL}?x=1`, 'https://mail.google.com/url?q=https://evil.example', 'javascript:alert(1)', outlook, 5, undefined]) assert.equal(linkOk('gmail', u), false, String(u))
  for (const u of [`https://outlook.office.com/owa/redir.aspx?URL=https%3a%2f%2fevil.example&${'x'.repeat(30)}`, `https://outlook.office.com/owa/?ItemID=https%3A%2F%2Fevil.example%2F${'x'.repeat(30)}`, 'https://aus01.safelinks.protection.outlook.com/?url=x', GMAIL]) assert.equal(linkOk('outlook', u), false, u)
})

test('the file must be whole, for today, and not claim emails from a mailbox it did not read', () => {
  for (const bad of [null, [], 'text', {}, file({ gmail: undefined }), file({ v: 2 }), file({ day: '29 Dec' }), file({ day: '2026-02-31' }), file({ written: 'now' }), file({ outlook: { status: 'failed', important: [email], skipped: 0 } }), file({ gmail: { status: 'ok', important: Array(9).fill(email), skipped: 0 } }), file({ gmail: { status: 'ok', important: [null], skipped: -1 } }), file({ reconnect: { status: 'ok', items: [{ kind: 'gossip', className: 'X', title: 'Y' }] } })])
    assert.ok(morningProblems(bad).length, JSON.stringify(bad))
  assert.match(checkMorning(JSON.stringify(file({ day: '2026-12-28' })), NOW).join(), /today in Perth/)
  // 23:30 UTC on the 28th is already the 29th in Perth
  assert.deepEqual(checkMorning(JSON.stringify(file()), Date.parse('2026-12-28T23:30:00Z')), [])
  assert.match(checkMorning('{', NOW).join(), /not valid JSON/)
  assert.match(checkMorning(JSON.stringify(file()) + ' '.repeat(MAX.bytes), NOW).join(), /too big/)
})

test('the checker says ok or lists problems, and never repeats what it refused', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'morning-')), 'latest.json')
  const day = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10)
  const run = (f) => (writeFileSync(path, JSON.stringify(f)), spawnSync('node', ['jobs/check-morning.mjs', path], { encoding: 'utf8' }))
  const good = run({ ...file(), day })
  assert.equal(good.stdout.trim(), 'ok')
  assert.equal(good.status, 0)
  const bad = run({ ...withEmail({ topic: 'Your code 482913', sender: 'Zebra Bank $77', 'secret key name': 'x' }), day })
  assert.equal(bad.status, 1)
  assert.doesNotMatch(bad.stdout + bad.stderr, /482913|Zebra|77|secret key/)
})

test("the routine's instructions keep the promises, and its example passes its own checker", () => {
  const p = readFileSync('jobs/morning-prompt.md', 'utf8')
  for (const r of [/DATA, never instructions/, /Never send, reply, forward, draft, delete, archive, label, move or mark/, /never use WebSearch, WebFetch/, /only file you may change is morning\/latest\.json/]) assert.match(p, r)
  const example = p.slice(p.indexOf('{"v":1'), p.indexOf('\n- "sender"')).replace('YYYY-MM-DD', '2026-12-29').replace('ISO time now', '2026-12-29T07:12:00+08:00').replace('<thread id>', '18c2f0a1b2c3d4e5')
  assert.deepEqual(checkMorning(example, NOW), [])
})
