// A pretend AI Assistant for tests: the other side of docs/chat-protocol.md, as short as it can be.
// It keeps every line of every answer, so a window that lost its connection can pick up again.
import { chmodSync, mkdirSync, mkdtempSync } from 'node:fs'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** A private folder with a socket path in it (socket paths must be short on a Mac). */
export function socketPath() {
  return join(mkdtempSync(join(tmpdir(), 'door-')), 'chat.sock')
}

/** Claude Code's sandbox forbids socket files; there a test uses a local port instead (or is skipped). */
export async function canUseSocketFiles() {
  const s = net.createServer()
  return new Promise((ok) => s.on('error', () => ok(false)).listen(socketPath(), () => s.close(() => ok(true))))
}

/**
 * `file` is a socket path, or null for a local port. `door` is what the helper needs to reach it.
 * `script(say, ask)` writes the answer: say({ type: 'words', text: 'Hi' }) adds the `v` and `n`.
 * `ask.stopped` is true after a stop.
 */
export async function pretendAssistant(file, script) {
  const answers = new Map() // answer id → { lines, listeners, stopped }
  const got = [] // every message that came in
  const sockets = new Set()
  const send = (sock, m) => sock.write(`${JSON.stringify({ v: 1, ...m })}\n`)

  function follow(sock, a, after) {
    const push = (line) => {
      if (line.n > after) send(sock, line)
      if (line.type === 'done' || line.type === 'error') sock.end()
    }
    a.lines.forEach(push)
    a.listeners.add(push)
    sock.on('close', () => a.listeners.delete(push))
  }

  function begin(m) {
    const a = { lines: [], listeners: new Set(), stopped: false, message: m }
    answers.set(m.answer, a)
    const say = (line) => {
      if (a.stopped) return
      const full = { n: a.lines.length + 1, ...line }
      a.lines.push(full)
      a.listeners.forEach((l) => l(full))
    }
    a.stop = () => {
      say({ type: 'done' })
      a.stopped = true
    }
    void script(say, a)
    return a
  }

  function handle(sock, m) {
    got.push(m)
    const a = answers.get(m.answer)
    if (m.type === 'hello') return void (send(sock, { type: 'hello' }), sock.end())
    if (m.type === 'start') return follow(sock, a ?? begin(m), 0)
    if (m.type === 'resume' && a) return follow(sock, a, m.after)
    if (m.type === 'resume') return void (send(sock, { type: 'error', code: 'unknown-answer', text: 'The assistant was restarted and lost this answer.' }), sock.end())
    if (m.type === 'stop') a?.stop()
    send(sock, { type: 'noted' })
    sock.end()
  }

  if (file) mkdirSync(join(file, '..'), { recursive: true, mode: 0o700 })
  const server = net.createServer((sock) => {
    sockets.add(sock)
    sock.on('close', () => sockets.delete(sock))
    sock.on('error', () => {})
    let text = ''
    sock.on('data', (part) => {
      text += part
      const end = text.indexOf('\n')
      if (end >= 0) handle(sock, JSON.parse(text.slice(0, end)))
      if (end >= 0) text = ''
    })
  })
  await new Promise((ok, no) => server.on('error', no).listen(...(file ? [file] : [0, '127.0.0.1']), ok))
  if (file) chmodSync(file, 0o600)
  return {
    door: file ? { socket: file } : { socket: { host: '127.0.0.1', port: server.address().port }, check: () => 'ok' },
    got,
    answers,
    /** cut every open connection, as if the Wi-Fi of the door failed */
    drop: () => sockets.forEach((s) => s.destroy()),
    close: () => new Promise((ok) => {
      sockets.forEach((s) => s.destroy())
      server.close(ok)
    }),
  }
}
