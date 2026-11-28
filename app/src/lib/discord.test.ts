// Discord client: mention safety, limits, 429 retry, 404 stop, the address is never leaked.
import { describe, expect, it, vi } from 'vitest'
import { LIMITS, buildBody, describeWebhook, isWebhookUrl, redact, sendWebhook, type Embed } from './discord'

const URL_OK = 'https://discord.com/api/webhooks/123456789012345678/AbCdEf_secret-token123'
const ok = () => new Response(null, { status: 204 })
const tooMany = (secs: number) => new Response(JSON.stringify({ message: 'You are being rate limited.', retry_after: secs, global: false }), { status: 429, headers: { 'Content-Type': 'application/json' } })

describe('mentions', () => {
  it('always sends allowed_mentions {parse: []}', () => {
    expect(buildBody({ content: 'hello @everyone <@123> @here' }).body.allowed_mentions).toEqual({ parse: [] })
    expect(buildBody({ embeds: [{ description: '@everyone' }] }).body.allowed_mentions).toEqual({ parse: [] })
  })
  it('only the wake line asks for everyone', () => {
    expect(buildBody({ content: '@everyone Big move' }, { wake: true }).body.allowed_mentions).toEqual({ parse: ['everyone'] })
  })
  it('the request that goes out carries the same allowed_mentions', async () => {
    const f = vi.fn(async () => ok())
    await sendWebhook(URL_OK, { content: 'x @everyone' }, { fetch: f as unknown as typeof fetch })
    expect(JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string).allowed_mentions).toEqual({ parse: [] })
  })
})

describe('limits', () => {
  it('content is cut to 2000', () => {
    expect(buildBody({ content: 'a'.repeat(2500) }).body.content!.length).toBe(LIMITS.content)
  })
  it('at most 10 embeds', () => {
    const embeds: Embed[] = Array.from({ length: 13 }, (_, i) => ({ title: `e${i}` }))
    const b = buildBody({ embeds })
    expect(b.body.embeds).toHaveLength(10)
    expect(b.dropped).toBe(3)
  })
  it('all embed text together stays within 6000 characters (last embeds are left out)', () => {
    const embeds: Embed[] = Array.from({ length: 10 }, () => ({ title: 't'.repeat(200), description: 'd'.repeat(1000), footer: { text: 'f'.repeat(50) } }))
    const b = buildBody({ embeds })
    const total = b.body.embeds!.reduce((n, e) => n + (e.title?.length ?? 0) + (e.description?.length ?? 0) + (e.footer?.text.length ?? 0), 0)
    expect(total).toBeLessThanOrEqual(LIMITS.total)
    expect(b.dropped).toBeGreaterThan(0)
  })
  it('field lengths are cut', () => {
    const b = buildBody({ embeds: [{ title: 'x'.repeat(400), description: 'y'.repeat(5000) }] })
    expect(b.body.embeds![0].title!.length).toBe(LIMITS.title)
    expect(b.body.embeds![0].description!.length).toBe(LIMITS.description)
  })
})

describe('429 retry', () => {
  it('waits retry_after and tries again (2 x 429 then success)', async () => {
    const answers = [tooMany(1.5), tooMany(0.2), ok()]
    const f = vi.fn(async () => answers.shift()!)
    const waits: number[] = []
    const r = await sendWebhook(URL_OK, { content: 'hi' }, { fetch: f as unknown as typeof fetch, sleep: async (ms) => void waits.push(ms) })
    expect(r).toMatchObject({ ok: true, retries: 2 })
    expect(f).toHaveBeenCalledTimes(3)
    expect(waits[0]).toBeGreaterThanOrEqual(1500)
    expect(waits[0]).toBeLessThan(2000)
    expect(waits[1]).toBeGreaterThanOrEqual(200)
  })
  it('gives up after 3 retries (4 calls in all)', async () => {
    const f = vi.fn(async () => tooMany(0.01))
    const r = await sendWebhook(URL_OK, { content: 'hi' }, { fetch: f as unknown as typeof fetch, sleep: async () => {} })
    expect(f).toHaveBeenCalledTimes(4)
    expect(r).toMatchObject({ ok: false, status: 429, dead: false, retries: 3 })
  })
  it('falls back to the Retry-After header', async () => {
    const answers = [new Response('slow down', { status: 429, headers: { 'Retry-After': '3' } }), ok()]
    const waits: number[] = []
    const r = await sendWebhook(URL_OK, { content: 'hi' }, { fetch: (async () => answers.shift()!) as unknown as typeof fetch, sleep: async (ms) => void waits.push(ms) })
    expect(r.ok).toBe(true)
    expect(waits[0]).toBeGreaterThanOrEqual(3000)
  })
})

describe('404 stops', () => {
  it('reports a deleted webhook, does not retry, and does not echo the address', async () => {
    const f = vi.fn(async () => new Response('{"message":"Unknown Webhook","code":10015}', { status: 404 }))
    const r = await sendWebhook(URL_OK, { content: 'hi' }, { fetch: f as unknown as typeof fetch, sleep: async () => {} })
    expect(f).toHaveBeenCalledTimes(1)
    expect(r).toMatchObject({ ok: false, status: 404, dead: true })
    expect(JSON.stringify(r)).not.toContain('AbCdEf')
    expect(JSON.stringify(r)).not.toContain('123456789012345678')
  })
})

describe('the address is a secret', () => {
  it('a network error that mentions the address is redacted', async () => {
    const f = vi.fn(async () => {
      throw new Error(`connect ECONNREFUSED ${URL_OK}`)
    })
    const r = await sendWebhook(URL_OK, { content: 'hi' }, { fetch: f as unknown as typeof fetch })
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).not.toContain('AbCdEf')
    expect(JSON.stringify(r)).not.toContain('discord.com/api/webhooks')
  })
  it('rejects anything that is not a Discord webhook address, without echoing it', async () => {
    const r = await sendWebhook('https://evil.example/api/webhooks/1/abc', { content: 'x' })
    expect(r.ok).toBe(false)
    expect(JSON.stringify(r)).not.toContain('evil.example')
    expect(isWebhookUrl(URL_OK)).toBe(true)
    expect(isWebhookUrl('')).toBe(false)
    expect(isWebhookUrl(undefined)).toBe(false)
  })
  it('redact and describeWebhook', () => {
    expect(redact(`oops ${URL_OK} done`)).not.toContain('AbCdEf')
    expect(describeWebhook()).toBe('webhook …***')
  })
})
