// The door between the Jarvis window and the AI Assistant on this Mac (docs/chat-protocol.md).
// The window POSTs one message to /chat; it goes, as one line, into a private socket file the assistant
// listens on, and the assistant's lines come straight back as the answer. This file never reads the answers:
// the window checks every line itself (app/src/chat/protocol.ts). server.mjs `refuse` has already made sure
// that the Jarvis window is asking.
import { lstatSync } from 'node:fs'
import net from 'node:net'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const CHAT_PATH = '/chat'
/** Same number in app/src/chat/protocol.ts (a test checks). */
export const VERSION = 2
/** Bytes in one message from the window. The window keeps the chat it sends well under this. */
export const MAX_BODY = 2_000_000
/** While the assistant is silent, an empty line this often keeps the window's connection open. */
const QUIET_MS = 15_000

/** JARVIS_CHAT_SOCKET is for tests; both apps use the fixed place otherwise. */
export const chatSocket = (env = process.env) => env.JARVIS_CHAT_SOCKET || join(homedir(), '.jarvis', 'chat.sock')

/** Only a socket that this Mac user owns, that nobody else may open, in a folder nobody else may look in. */
export function socketState(file, uid = process.getuid()) {
  try {
    const [folder, sock] = [lstatSync(dirname(file)), lstatSync(file)]
    const mine = (s) => s.uid === uid && (s.mode & 0o077) === 0
    return folder.isDirectory() && sock.isSocket() && mine(folder) && mine(sock) ? 'ok' : 'not-private'
  } catch {
    return 'missing'
  }
}

// ---------- the messages the window may send ----------

const obj = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
const str = (x, min, max) => typeof x === 'string' && x.length >= min && x.length <= max
const id = (letter) => (x) => typeof x === 'string' && new RegExp(`^${letter}[0-9a-z]{6,40}$`).test(x)
const time = (x) => str(x, 20, 40) && !Number.isNaN(Date.parse(x))
/** Every field named here is right, and there are no others. `?` marks one that may be left out. */
const shape = (x, fields) =>
  obj(x) &&
  Object.keys(x).every((k) => Object.hasOwn(fields, k) || Object.hasOwn(fields, `${k}?`)) &&
  Object.entries(fields).every(([k, ok]) => (k.endsWith('?') ? x[k.slice(0, -1)] === undefined || ok(x[k.slice(0, -1)]) : ok(x[k])))

const v = (x) => x === VERSION
const answer = id('m')
const type = (x) => typeof x === 'string'
const project = (x) =>
  x === null ||
  shape(x, {
    name: (s) => str(s, 1, 60),
    instructions: (s) => str(s, 0, 8000),
    tickers: (l) => Array.isArray(l) && l.length <= 100 && l.every((s) => str(s, 1, 20)),
  })
const said = (m) =>
  obj(m) && m.role === 'user'
    ? shape(m, { role: type, text: (s) => str(s, 1, 20_000), at: time })
    : shape(m, { role: (r) => r === 'assistant', text: (s) => str(s, 1, 100_000), 'full?': (s) => str(s, 1, 100_000), at: time })
const messages = (l) => Array.isArray(l) && l.length > 0 && l.every(said) && l.at(-1).role === 'user'

const SHAPES = {
  hello: { v, type },
  start: { v, type, answer, chat: id('c'), project, messages },
  resume: { v, type, answer, after: (n) => Number.isSafeInteger(n) && n >= 0 },
  stop: { v, type, answer },
  ok: { v, type, answer, proposal: (s) => typeof s === 'string' && /^p[1-9][0-9]?$/.test(s), result: (s) => ['done', 'no', 'failed'].includes(s) },
}
export const messageOk = (x) => obj(x) && Object.hasOwn(SHAPES, x.type) && shape(x, SHAPES[x.type])

// ---------- passing them on ----------

async function readBody(req) {
  const parts = []
  let size = 0
  for await (const part of req) {
    size += part.length
    if (size > MAX_BODY) return null
    parts.push(part)
  }
  return Buffer.concat(parts).toString('utf8')
}

/** Answer one POST /chat. `cors` are the headers that let the Jarvis window (and no other page) read the answer. The rest is for tests. */
export async function passChat(req, res, { cors, socket = chatSocket(), check = socketState, quietMs = QUIET_MS }) {
  const no = (status, code, text) => {
    if (res.headersSent || res.destroyed) return res.destroy()
    res.writeHead(status, { 'Content-Type': 'application/x-ndjson', 'X-Content-Type-Options': 'nosniff', Connection: 'close', ...cors })
    res.end(`${JSON.stringify({ v: VERSION, type: 'error', code, text })}\n`)
  }
  if (!/^application\/json(;|$)/i.test(req.headers['content-type'] ?? '')) return no(415, 'wrong-message', 'A chat message must be JSON.')
  let message
  try {
    const body = await readBody(req)
    if (body === null) return no(413, 'wrong-message', 'That chat message is too big.')
    message = JSON.parse(body)
  } catch {
    return no(400, 'wrong-message', 'That chat message could not be read.')
  }
  if (obj(message) && Number.isInteger(message.v) && message.v !== VERSION) return no(409, 'version', 'The Jarvis window and its helper are different versions.')
  if (!messageOk(message)) return no(400, 'wrong-message', 'That is not a message this door knows.')

  const state = check(socket)
  if (state === 'missing') return no(503, 'not-running', 'The AI Assistant is not running.')
  if (state !== 'ok') return no(503, 'not-private', 'The assistant’s socket file can be opened by others, so Jarvis will not use it.')

  const conn = net.connect(socket)
  let atLineEnd = true
  let quiet
  conn.on('connect', () => {
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...cors })
    res.flushHeaders()
    quiet = setInterval(() => atLineEnd && res.write('\n'), quietMs)
    conn.write(`${JSON.stringify(message)}\n`)
  })
  conn.on('data', (part) => {
    atLineEnd = part.at(-1) === 10
    quiet?.refresh()
    if (res.write(part)) return
    conn.pause()
    res.once('drain', () => conn.resume())
  })
  conn.on('end', () => res.end())
  conn.on('error', () => no(503, 'not-running', 'The AI Assistant is not running.')) // after the first words: cuts the line, and the window picks up again
  conn.on('close', () => {
    clearInterval(quiet)
    if (!res.writableEnded) res.destroy()
  })
  // the window went away: hang up. The assistant keeps working; only a "stop" message stops it
  res.on('close', () => conn.destroy())
}
