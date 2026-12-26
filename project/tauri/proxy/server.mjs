// The Mac app's price helper. The Mac app shows the built app from inside itself
// (tauri://localhost), so there is no website to answer /api/*. The app starts this small Node
// process instead: it runs the same plain proxy code as the Vercel function (api/_lib/proxy.js)
// (plus the House PDF reader, api/_lib/ptr.js) on this Mac only, at http://127.0.0.1:47321, and stops when the app quits.
//
// Only the Jarvis window may use it: the request must come from the app's own page (Origin
// tauri://localhost), name this exact address (Host, so other websites can't reach it through a
// look-alike name), be a read (GET/HEAD), and ask for /api/*. Everything else gets 403/404.
// The one exception is POST /chat, which passes a chat message on to the AI Assistant (chat.mjs).
// Built into one file for the app by `npm --prefix tauri run proxy` (esbuild).
import http from 'node:http'
import { pathToFileURL } from 'node:url'
import { handleApi } from '../../api/_lib/router.js'
import { CHAT_PATH, passChat } from './chat.mjs'

export const HOST = '127.0.0.1'
// Same number in app/src/lib/api.ts and the CSP in tauri/src-tauri/tauri.conf.json (a test checks).
export const PORT = 47321
export const APP_ORIGIN = 'tauri://localhost'

/** May this request use the helper? Returns null when yes, else the answer to give. */
export function refuse({ method, host, origin, url }) {
  if (host !== `${HOST}:${PORT}`) return { status: 403, error: 'wrong address' }
  if (origin !== APP_ORIGIN) return { status: 403, error: 'only the Jarvis Mac app may use this' }
  if (method === 'OPTIONS') return null
  if (url === CHAT_PATH) return method === 'POST' ? null : { status: 405, error: 'send a chat message here' }
  if (method !== 'GET' && method !== 'HEAD') return { status: 405, error: 'read only' }
  if (typeof url !== 'string' || !/^\/api\//.test(url)) return { status: 404, error: 'not found' }
  return null
}

const CORS = { 'Access-Control-Allow-Origin': APP_ORIGIN, Vary: 'Origin' }

/** Answer one request (Node http). Exported for the tests. */
export async function serve(req, res, proxy = handleApi, chat = {}) {
  const no = refuse({ method: req.method, host: req.headers.host, origin: req.headers.origin, url: req.url })
  if (no) {
    // no CORS header on refusals: other pages can't even read why
    res.writeHead(no.status, { 'Content-Type': 'application/json', Vary: 'Origin' })
    res.end(JSON.stringify({ error: no.error }))
    return
  }
  if (req.method === 'OPTIONS') {
    const may = req.url === CHAT_PATH ? { 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type' } : { 'Access-Control-Allow-Methods': 'GET, HEAD' }
    res.writeHead(204, { ...CORS, ...may, 'Access-Control-Max-Age': '600' })
    res.end()
    return
  }
  if (req.url === CHAT_PATH) return passChat(req, res, { cors: CORS, ...chat })
  try {
    const r = await proxy(new Request(`http://localhost${req.url}`))
    const headers = {}
    r.headers.forEach((v, k) => (headers[k] = v))
    res.writeHead(r.status, { ...headers, ...CORS })
    // bytes, so ZIPs (House filings index) pass through intact
    res.end(req.method === 'HEAD' ? undefined : Buffer.from(await r.arrayBuffer()))
  } catch (e) {
    res.writeHead(502, { 'Content-Type': 'application/json', ...CORS })
    res.end(JSON.stringify({ error: (e && e.message) || 'helper error' }))
  }
}

export function start({ port = PORT, log = !!process.env.JARVIS_PROXY_LOG } = {}) {
  const server = http.createServer((req, res) => {
    if (log) console.error(`[jarvis-proxy] ${req.method} ${req.url} origin=${req.headers.origin ?? '-'}`)
    void serve(req, res)
  })
  server.listen(port, HOST)
  return server
}

// Run directly (by the Mac app): listen, and stop when the app goes away. The app keeps this
// process's stdin open; when the app quits or crashes the pipe closes and the helper exits.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = start()
  server.on('error', (e) => {
    // most likely an older helper still holds the port; it answers the same way, so just stop
    console.error(`[jarvis-proxy] could not start: ${e.code ?? e.message}`)
    process.exit(e.code === 'EADDRINUSE' ? 0 : 1)
  })
  if (!process.stdin.isTTY) {
    process.stdin.on('end', () => process.exit(0))
    process.stdin.on('close', () => process.exit(0))
    process.stdin.resume()
  }
}
