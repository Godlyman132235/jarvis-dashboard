// Data client for the private jarvis-data repo, through the GitHub contents API.
// Same pattern as the app (app/src/lib/sync.ts): re-read before every write, change one
// item, validate, write back with the file's sha, retry if someone else wrote in between.
import { execFileSync } from 'node:child_process'

export const DEFAULT_REPO = 'Godlyman132235/jarvis-data'
const KEYCHAIN_SERVICE = 'jarvis-mcp'
const KEYCHAIN_ACCOUNT = 'github'

export class DataError extends Error {}
class Conflict extends Error {}

/** Token: JARVIS_GITHUB_TOKEN (tests, CI) or the macOS Keychain item jarvis-mcp / github. Never logged, never returned. */
export function readToken(env = process.env): string | null {
  if (env.JARVIS_GITHUB_TOKEN) return env.JARVIS_GITHUB_TOKEN.trim()
  if (process.platform !== 'darwin') return null
  try {
    return (
      execFileSync('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', KEYCHAIN_ACCOUNT, '-w'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim() || null
    )
  } catch {
    return null
  }
}

export const NO_TOKEN =
  'No GitHub token found for jarvis-data. On the Mac, run: security add-generic-password -s jarvis-mcp -a github -w ' +
  '(paste a fine-grained token with Contents read/write on jarvis-data only), then restart Jarvis.'

/** What a job should say when it has no token: GitHub Actions needs the repo secret, the Mac the Keychain. */
export function noTokenHelp(env: Record<string, string | undefined> = process.env): string {
  if (env.GITHUB_ACTIONS === 'true')
    return (
      'No GitHub token in this run: the JARVIS_GITHUB_TOKEN secret is missing or empty. Add it once on GitHub: ' +
      'jarvis-dashboard → Settings → Secrets and variables → Actions → New repository secret, name JARVIS_GITHUB_TOKEN, ' +
      'value a fine-grained token with Contents read/write on jarvis-data only.'
    )
  return NO_TOKEN
}

export interface DataClientOptions {
  token: string | null
  repo?: string
  fetch?: typeof fetch
  /** for tests: how many times to retry a write clash */
  retries?: number
  /** retries after a dropped connection, and the pause before each (grows: 2 s, 4 s, 6 s) */
  netRetries?: number
  netPauseMs?: number
}

export interface Validator {
  (path: string, data: unknown): string | null
}

const enc = (s: string) => Buffer.from(s, 'utf8').toString('base64')
const dec = (s: string) => Buffer.from(s.replace(/\n/g, ''), 'base64').toString('utf8')

export class DataClient {
  private token: string | null
  private repo: string
  private f: typeof fetch
  private retries: number
  private netRetries: number
  private netPauseMs: number

  constructor(o: DataClientOptions) {
    this.token = o.token
    this.repo = o.repo ?? DEFAULT_REPO
    this.f = o.fetch ?? fetch
    this.retries = o.retries ?? 3
    this.netRetries = o.netRetries ?? 3
    this.netPauseMs = o.netPauseMs ?? 2000
  }

  private async gh(path: string, init: RequestInit = {}): Promise<Response> {
    if (!this.token) throw new DataError(NO_TOKEN)
    // a dropped connection ("fetch failed") is retried: about 1 in 3 news-job runs died on one while
    // saving. Safe for PUT too: a write that did land makes the retry a 409, and writeText re-reads.
    let res: Response | undefined
    for (let attempt = 0; !res; attempt++) {
      try {
        res = await this.f(`https://api.github.com/repos/${this.repo}/contents/${path}`, {
          ...init,
          headers: {
            Authorization: `Bearer ${this.token}`,
            Accept: 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28',
            'User-Agent': 'jarvis-mcp',
            ...(init.headers ?? {}),
          },
          signal: AbortSignal.timeout(20_000),
        })
      } catch (e) {
        if (attempt >= this.netRetries) throw e
        await new Promise((r) => setTimeout(r, this.netPauseMs * (attempt + 1)))
      }
    }
    if (res.status === 401) throw new DataError('GitHub refused the token (401). Make a new fine-grained token and save it in the Keychain again.')
    if (res.status === 403) throw new DataError('GitHub said no (403): the token may lack Contents read/write on jarvis-data, or the rate limit was hit. Wait a minute and try again.')
    return res
  }

  /** Read a JSON file. Missing file -> { data: null, sha: null }. */
  async readJson<T>(path: string): Promise<{ data: T | null; sha: string | null }> {
    const res = await this.gh(path)
    if (res.status === 404) return { data: null, sha: null }
    if (!res.ok) throw new DataError(`Couldn't read ${path} (GitHub ${res.status}). Try again in a moment.`)
    const body = (await res.json()) as { content: string; sha: string; size?: number }
    const text = !body.content && (body.size ?? 0) > 0 ? await this.raw(path) : dec(body.content)
    try {
      return { data: JSON.parse(text) as T, sha: body.sha }
    } catch {
      throw new DataError(`${path} in jarvis-data isn't valid JSON. Fix the file before changing it.`)
    }
  }

  async readText(path: string): Promise<{ text: string | null; sha: string | null }> {
    const res = await this.gh(path)
    if (res.status === 404) return { text: null, sha: null }
    if (!res.ok) throw new DataError(`Couldn't read ${path} (GitHub ${res.status}).`)
    const body = (await res.json()) as { content: string; sha: string; size?: number }
    return { text: !body.content && (body.size ?? 0) > 0 ? await this.raw(path) : dec(body.content), sha: body.sha }
  }

  /** Files over 1 MB come back from the contents API without content: read them raw. */
  private async raw(path: string): Promise<string> {
    const res = await this.gh(path, { headers: { Accept: 'application/vnd.github.raw' } })
    if (!res.ok) throw new DataError(`Couldn't read ${path} (GitHub ${res.status}).`)
    return res.text()
  }

  /** Names of the files in a folder (missing folder -> []). */
  async list(dir: string): Promise<string[]> {
    const res = await this.gh(dir)
    if (res.status === 404) return []
    if (!res.ok) throw new DataError(`Couldn't list ${dir} (GitHub ${res.status}).`)
    const body = (await res.json()) as { name: string; type: string }[]
    return Array.isArray(body) ? body.filter((x) => x.type === 'file').map((x) => x.name) : []
  }

  private async put(path: string, text: string, sha: string | null, message: string): Promise<void> {
    const res = await this.gh(path, {
      method: 'PUT',
      body: JSON.stringify({ message, content: enc(text), ...(sha ? { sha } : {}) }),
    })
    if (res.status === 409 || res.status === 422) throw new Conflict(path)
    if (!res.ok) throw new DataError(`Couldn't save ${path} (GitHub ${res.status}).`)
  }

  /**
   * Safe edit of one JSON file: read fresh, apply `change`, validate, write with sha.
   * On a clash (someone else wrote first) it starts again from a fresh read.
   */
  async update<T>(
    path: string,
    empty: T,
    change: (current: T) => T,
    validate: Validator,
    message: string,
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const { data, sha } = await this.readJson<T>(path)
      const next = change(structuredClone(data ?? empty))
      const problem = validate(path, next)
      if (problem) throw new DataError(`Not saved: ${problem}`)
      try {
        await this.put(path, JSON.stringify(next, null, 2) + '\n', sha, message)
        return next
      } catch (e) {
        if (e instanceof Conflict && attempt < this.retries) continue
        if (e instanceof Conflict) throw new DataError(`${path} kept changing while saving. Try again.`)
        throw e
      }
    }
  }

  /**
   * Read-merge-write a whole text file (widget.json) with clash detection: `make(current)`
   * returns the new text, or null to leave the file alone. If someone else wrote in between,
   * it starts again from a fresh read, so their change is merged, never overwritten.
   */
  async rewrite(path: string, make: (current: string | null) => string | null, message: string): Promise<boolean> {
    for (let attempt = 0; ; attempt++) {
      const { text: cur, sha } = await this.readText(path)
      const next = make(cur)
      if (next === null || next === cur) return false
      try {
        await this.put(path, next, sha, message)
        return true
      } catch (e) {
        if (e instanceof Conflict && attempt < this.retries) continue
        throw e instanceof Conflict ? new DataError(`${path} kept changing while saving. Try again.`) : e
      }
    }
  }

  /** Write a whole text file (cards, snapshot). Overwrites with the current sha. */
  async writeText(path: string, text: string, message: string, mustBeNew = false): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      const { text: cur, sha } = await this.readText(path)
      if (mustBeNew && sha) throw new DataError(`${path} already exists. Use a different id.`)
      if (cur === text) return
      try {
        await this.put(path, text, sha, message)
        return
      } catch (e) {
        if (e instanceof Conflict && attempt < this.retries) continue
        throw e instanceof Conflict ? new DataError(`${path} kept changing while saving. Try again.`) : e
      }
    }
  }
}
