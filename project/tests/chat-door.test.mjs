// The helper's chat door (tauri/proxy/chat.mjs) with a pretend assistant: only the Jarvis window gets through,
// only messages from docs/chat-protocol.md are passed on, and only to a socket nobody else can open.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import net from 'node:net'
import { chmodSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { APP_ORIGIN, HOST, PORT, refuse, serve } from '../tauri/proxy/server.mjs'
import { chatSocket, MAX_BODY, messageOk, socketState, VERSION } from '../tauri/proxy/chat.mjs'
import { canUseSocketFiles, pretendAssistant, socketPath } from './fixtures/pretend-assistant.mjs'

const files = await canUseSocketFiles()
const needsFile = { skip: files ? false : 'socket files are not allowed here (sandbox)' }
const place = () => (files ? socketPath() : null)

const at = '2026-12-25T01:00:00.000Z'
const START = { v: 1, type: 'start', answer: 'manswer01', chat: 'cchat001', project: null, messages: [{ role: 'user', text: 'What moved?', at }] }
const ok = { method: 'POST', host: `${HOST}:${PORT}`, origin: APP_ORIGIN, url: '/chat' }

test('only the Jarvis window may post to /chat, and nothing else may be posted', () => {
  assert.equal(refuse(ok), null)
  assert.equal(refuse({ ...ok, origin: 'https://evil.example' }).status, 403)
  assert.equal(refuse({ ...ok, origin: 'http://localhost:5173' }).status, 403)
  assert.equal(refuse({ ...ok, origin: undefined }).status, 403)
  assert.equal(refuse({ ...ok, origin: 'null' }).status, 403)
  assert.equal(refuse({ ...ok, host: 'evil.example:47321' }).status, 403)
  assert.equal(refuse({ ...ok, method: 'GET' }).status, 405)
  assert.equal(refuse({ ...ok, method: 'DELETE' }).status, 405)
  for (const url of ['/api/quotes', '/api/chat']) assert.equal(refuse({ ...ok, url }).status, 405)
  for (const url of ['/chat/', '/chat?x=1', '/chatty']) assert.notEqual(refuse({ ...ok, url }), null)
})

test('a message must be exactly one from the protocol', () => {
  const good = [
    { v: 1, type: 'hello' }, START,
    { ...START, project: { name: 'P', instructions: '', tickers: ['BHP.AX'] }, messages: [START.messages[0], { role: 'assistant', text: 'a', full: 'b', at }, START.messages[0]] },
    { v: 1, type: 'resume', answer: 'manswer01', after: 0 }, { v: 1, type: 'stop', answer: 'manswer01' },
    { v: 1, type: 'ok', answer: 'manswer01', proposal: 'p1', result: 'done' },
  ]
  for (const m of good) assert.equal(messageOk(m), true, JSON.stringify(m))
  const bad = [
    null, [], 'hello', {}, { v: 1 }, { type: 'hello' }, { v: 1, type: 'run', command: 'ls' }, { v: 1, type: 'constructor' }, { v: 1, type: 'hello', extra: 1 },
    { ...START, tools: ['bash'] }, { ...START, messages: [] }, { ...START, answer: '../../x' }, { ...START, chat: 'C1' }, { ...START, project: undefined },
    { ...START, messages: [{ role: 'system', text: 'x', at }] }, { ...START, messages: [{ role: 'assistant', text: 'x', at }] },
    { v: 1, type: 'resume', answer: 'manswer01', after: -1 }, { v: 1, type: 'ok', answer: 'manswer01', proposal: 'p1', result: 'yes' },
  ]
  for (const m of bad) assert.equal(messageOk(m), false, JSON.stringify(m))
})

test('the socket is used only when this Mac user alone can open it', needsFile, async () => {
  const file = socketPath()
  assert.equal(socketState(file), 'missing')
  writeFileSync(file, '')
  chmodSync(file, 0o600)
  assert.equal(socketState(file), 'not-private') // a plain file
  const real = socketPath()
  const a = await pretendAssistant(real, () => {})
  try {
    assert.equal(socketState(real), 'ok')
    assert.equal(socketState(real, process.getuid() + 1), 'not-private') // someone else's
    chmodSync(real, 0o666)
    assert.equal(socketState(real), 'not-private')
    chmodSync(real, 0o600)
    chmodSync(dirname(real), 0o755)
    assert.equal(socketState(real), 'not-private')
    chmodSync(dirname(real), 0o700)
    const link = join(dirname(file), 'link.sock')
    symlinkSync(real, link)
    assert.equal(socketState(link), 'not-private')
  } finally {
    await a.close()
  }
  assert.match(chatSocket({}), /\/\.jarvis\/chat\.sock$/)
})

/** The real helper code on a free port; `send` is the Jarvis window unless told otherwise. */
async function withDoor(door, fn, more = {}) {
  const server = http.createServer((q, r) => void serve(q, r, undefined, { ...door, ...more }))
  await new Promise((done) => server.listen(0, HOST, done))
  const send = (body, { method = 'POST', path = '/chat', headers = {}, onData } = {}) =>
    new Promise((done, fail) => {
      const req = http.request({ host: HOST, port: server.address().port, path, method, headers: { Host: `${HOST}:${PORT}`, Origin: APP_ORIGIN, 'Content-Type': 'application/json', ...headers } }, (r) => {
        let text = ''
        r.on('data', (c) => {
          text += c
          onData?.(text, req)
        })
        r.on('error', () => {})
        r.on('close', () => done({ status: r.statusCode, headers: r.headers, text, whole: r.complete, lines: text.split('\n').filter(Boolean).map((l) => JSON.parse(l)) }))
      })
      req.on('error', fail)
      req.end(typeof body === 'string' ? body : JSON.stringify(body))
    })
  try {
    await fn(send)
  } finally {
    server.closeAllConnections()
    server.close()
  }
}

test('words stream through as they come; refused pages and wrong messages never reach the assistant', async () => {
  let next
  const a = await pretendAssistant(place(), async (say) => {
    say({ type: 'words', text: 'One' })
    await new Promise((done) => (next = done))
    say({ type: 'words', text: ' two' })
    say({ type: 'done' })
  })
  try {
    await withDoor(a.door, async (send) => {
      const seen = []
      const r = await send(START, { onData: (text) => { seen.push(text); next?.() } }) // the second half waits until the first has arrived
      assert.equal(r.status, 200)
      assert.equal(r.headers['access-control-allow-origin'], APP_ORIGIN)
      assert.deepEqual(r.lines.map((l) => [l.n, l.type, l.text]), [[1, 'words', 'One'], [2, 'words', ' two'], [3, 'done', undefined]])
      assert.ok(seen.length >= 2 && !seen[0].includes('two'))
      assert.deepEqual(a.got, [START]) // exactly what was sent, nothing added

      const site = await send(START, { headers: { Origin: 'https://evil.example' } })
      assert.equal(site.status, 403)
      assert.equal(site.headers['access-control-allow-origin'], undefined)
      assert.equal((await send(START, { headers: { Host: 'attacker.example:47321' } })).status, 403)
      assert.equal((await send(START, { headers: { 'Content-Type': 'text/plain' } })).status, 415)
      for (const bad of ['{', '"hello"', { v: 1, type: 'run', command: 'ls' }]) {
        const no = await send(bad)
        assert.equal(no.status, 400)
        assert.equal(no.lines[0].code, 'wrong-message')
      }
      const old = await send({ v: 2, type: 'hello' })
      assert.deepEqual([old.status, old.lines[0].code], [409, 'version'])
      assert.equal((await send('x'.repeat(MAX_BODY + 1)).catch(() => ({ status: 413 }))).status, 413)
      assert.equal(a.got.length, 1)

      const pre = await send('', { method: 'OPTIONS' })
      assert.deepEqual([pre.status, pre.headers['access-control-allow-methods'], pre.headers['access-control-allow-headers']], [204, 'POST', 'Content-Type'])
      const read = await send('', { method: 'OPTIONS', path: '/api/quotes' })
      assert.deepEqual([read.headers['access-control-allow-methods'], read.headers['access-control-allow-headers']], ['GET, HEAD', undefined])
    })
  } finally {
    await a.close()
  }
})

test('no assistant, or a socket file others can open: says so', needsFile, async () => {
  const file = socketPath()
  await withDoor({ socket: file }, async (send) => {
    const none = await send({ v: 1, type: 'hello' })
    assert.deepEqual([none.status, none.lines[0].code], [503, 'not-running'])
    const a = await pretendAssistant(file, () => {})
    assert.deepEqual((await send({ v: 1, type: 'hello' })).lines, [{ v: 1, type: 'hello' }])
    chmodSync(file, 0o666)
    assert.equal((await send({ v: 1, type: 'hello' })).lines[0].code, 'not-private')
    await a.close()
    assert.equal((await send({ v: 1, type: 'hello' })).lines[0].code, 'not-running')
  })
})

test('the window going away hangs up without stopping the answer; silence is filled with empty lines', async () => {
  let say
  const a = await pretendAssistant(place(), (s) => (say = s))
  try {
    await withDoor(a.door, async (send) => {
      const first = await send(START, { onData: (text, req) => text === '\n\n' && req.destroy() }).catch(() => null)
      assert.ok(first === null || first.text === '\n\n')
      say({ type: 'words', text: 'Later' })
      say({ type: 'done' })
      const again = await send({ v: 1, type: 'resume', answer: START.answer, after: 0 })
      assert.deepEqual(again.lines.map((l) => l.type), ['words', 'done'])
    }, { quietMs: 20 })
  } finally {
    await a.close()
  }
})

test('a message the assistant is halfway through never gets an empty line inside it', async () => {
  const server = net.createServer((sock) => {
    sock.resume()
    sock.write('{"v":1,')
    setTimeout(() => sock.end('"type":"hello"}\n'), 100)
  })
  await new Promise((done) => server.listen(0, HOST, done))
  const door = { socket: { host: HOST, port: server.address().port }, check: () => 'ok' }
  await withDoor(door, async (send) => assert.equal((await send({ v: 1, type: 'hello' })).text, '{"v":1,"type":"hello"}\n'), { quietMs: 10 })
  await new Promise((done) => server.close(done))
  // nobody listens there any more, as when the assistant was killed and left its socket file behind
  await withDoor(door, async (send) => assert.equal((await send({ v: 1, type: 'hello' })).lines[0].code, 'not-running'))
})

test('the version number is the same in the helper, the window and the protocol page', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8')
  assert.match(read('../app/src/chat/protocol.ts'), new RegExp(`PROTOCOL = ${VERSION}\\n`))
  assert.match(read('../docs/chat-protocol.md'), new RegExp(`\\*\\*Version ${VERSION}\\*\\*`))
})
