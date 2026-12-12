// The data client survives a dropped connection (about 1 in 3 news-job runs died on one while saving).
import { describe, expect, it } from 'vitest'
import { DataClient } from '../src/github'
import { FakeGithub } from './fakeGithub'

describe('DataClient network retries', () => {
  it('retries a "fetch failed" and still saves the file', async () => {
    const gh = new FakeGithub()
    let drops = 2
    const flaky = (async (url: string, init?: RequestInit) => {
      if (init?.method === 'PUT' && drops-- > 0) throw new TypeError('fetch failed')
      return gh.fetch(url, init)
    }) as unknown as typeof fetch
    const data = new DataClient({ token: 't', fetch: flaky, netPauseMs: 0 })
    await data.writeText('news/x.json', '{"a":1}\n', 'test')
    expect(gh.files.get('news/x.json')).toBeDefined()
    expect(drops).toBe(-1)
  })

  it('gives up after its retries and passes the error on', async () => {
    let calls = 0
    const dead = (async () => {
      calls++
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    const data = new DataClient({ token: 't', fetch: dead, netRetries: 2, netPauseMs: 0 })
    await expect(data.readJson('x.json')).rejects.toThrow('fetch failed')
    expect(calls).toBe(3)
  })
})
