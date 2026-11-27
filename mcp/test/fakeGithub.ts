// In-memory stand-in for the GitHub contents API: GET file / folder, PUT with sha check.
import { createHash } from 'node:crypto'

export class FakeGithub {
  files = new Map<string, string>()
  writes = 0
  /** paths that behave like files over 1 MB (no content in the JSON answer) */
  big = new Set<string>()
  /** run once just before the next PUT lands, to simulate another device writing first */
  beforeNextPut: (() => void) | null = null

  set(path: string, value: unknown) {
    this.files.set(path, typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n')
  }
  json<T>(path: string): T {
    return JSON.parse(this.files.get(path)!)
  }
  sha(path: string) {
    return createHash('sha1').update(this.files.get(path) ?? '').digest('hex')
  }

  fetch = (async (url: string | URL, init: RequestInit = {}) => {
    const path = decodeURIComponent(String(url).split('/contents/')[1] ?? '')
    const method = init.method ?? 'GET'
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
    if (method === 'GET') {
      const accept = new Headers(init.headers).get('Accept') ?? ''
      if (this.files.has(path) && accept.includes('raw')) return new Response(this.files.get(path)!, { status: 200 })
      if (this.files.has(path) && this.big.has(path)) return reply(200, { content: '', encoding: 'none', size: this.files.get(path)!.length, sha: this.sha(path) })
      if (this.files.has(path)) {
        return reply(200, { content: Buffer.from(this.files.get(path)!).toString('base64'), sha: this.sha(path) })
      }
      const kids = [...this.files.keys()].filter((k) => k.startsWith(`${path}/`))
      if (kids.length) return reply(200, kids.map((k) => ({ name: k.slice(path.length + 1), type: 'file' })))
      return reply(404, { message: 'Not Found' })
    }
    if (method === 'PUT') {
      if (this.beforeNextPut) {
        const f = this.beforeNextPut
        this.beforeNextPut = null
        f()
      }
      const body = JSON.parse(String(init.body))
      const exists = this.files.has(path)
      if ((exists && body.sha !== this.sha(path)) || (!exists && body.sha)) return reply(409, { message: 'sha mismatch' })
      if (exists && !body.sha) return reply(422, { message: 'sha required' })
      this.files.set(path, Buffer.from(body.content, 'base64').toString('utf8'))
      this.writes++
      return reply(exists ? 200 : 201, {})
    }
    return reply(405, {})
  }) as typeof fetch
}
