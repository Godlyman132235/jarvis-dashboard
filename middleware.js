// Vercel Routing Middleware: the password lock in front of every request (pages, files and
// /api). The lock itself is plain code in api/_lib/lock.js (tested in tests/lock.test.mjs).
// Secrets come from Vercel's environment variables SITE_PASSWORD and SESSION_KEY.
import { lock } from './api/_lib/lock.js'

export const config = { runtime: 'nodejs' }

export default async function middleware(request) {
  const result = await lock(request, process.env)
  if (result instanceof Response) return result
  // let the request through: this header is what @vercel/functions' next() sends (no extra package)
  const headers = new Headers({ 'x-middleware-next': '1' })
  if (result.setCookie) headers.append('Set-Cookie', result.setCookie)
  return new Response(null, { headers })
}
