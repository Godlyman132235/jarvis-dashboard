// portfolio/limits.json against a pretend GitHub: his limits reach the other device, a broken file is left alone,
// and the friend's copy never reads or writes them.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { appNameOf, featuresOf } from '../editionCore'

declare const Buffer: { from(s: string, enc?: string): { toString(enc: string): string } }
const PATH = 'portfolio/limits.json'
const repo = new Map<string, string>()
const asked: string[] = []
const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status })
async function github(url: string, init: RequestInit = {}): Promise<Response> {
  const path = url.split('/contents/')[1]
  asked.push(path)
  if (init.method === 'PUT') {
    repo.set(path, Buffer.from((JSON.parse(String(init.body)) as { content: string }).content, 'base64').toString('utf8'))
    return reply(200)
  }
  const f = repo.get(path)
  return f ? reply(200, { content: Buffer.from(f).toString('base64'), sha: 's', size: f.length }) : reply(404)
}
async function device() {
  const mem: Record<string, string> = { 'jarvis.githubToken': 'test', 'jarvis.dataRepo': 'someone/test-data' }
  vi.stubGlobal('localStorage', { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => void (mem[k] = v), removeItem: (k: string) => void delete mem[k] })
  vi.resetModules()
  const { syncNow } = await import('../lib/sync')
  const store = await import('../lib/store')
  return { syncNow, ...store }
}
beforeEach(() => {
  repo.clear()
  asked.length = 0
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'Macintosh' })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('fetch', vi.fn(github))
})
afterEach(() => {
  vi.doUnmock('../edition')
  vi.unstubAllGlobals()
})

it('limits set on one device show on another; nothing is written before he sets one', async () => {
  const mac = await device()
  await mac.syncNow()
  expect(repo.has(PATH)).toBe(false)
  mac.setLimits({ company: 15 })
  mac.setLimits({ us: 30 })
  await mac.syncNow()
  const phone = await device()
  await phone.syncNow()
  expect(phone.getState().limits).toMatchObject({ company: 15, us: 30 })
})
it('aims and a picked country travel too, and an older file is read and not rewritten', async () => {
  const old = '{"company":15,"us":30,"updated":"2026-12-26T00:00:00Z"}'
  repo.set(PATH, old)
  const mac = await device()
  await mac.syncNow()
  expect(mac.getState().limits).toEqual(JSON.parse(old))
  expect(repo.get(PATH)).toBe(old)
  mac.setCountry('abc.ax', 'JP')
  mac.setLimits({ other: 12, usAim: 25 })
  await mac.syncNow()
  const phone = await device()
  await phone.syncNow()
  expect(phone.getState().limits).toMatchObject({ company: 15, us: 30, usAim: 25, other: 12, countries: { 'ABC.AX': { country: 'JP' } } })
})
it('a file it can’t read is left as it is', async () => {
  repo.set(PATH, '{"company":"lots"}')
  const mac = await device()
  mac.setLimits({ company: 15 })
  await mac.syncNow()
  expect(repo.get(PATH)).toBe('{"company":"lots"}')
  expect(mac.getState().limits.company).toBe(15)
})
it('the friend’s copy never asks for them', async () => {
  vi.doMock('../edition', () => ({ EDITION: 'dashboard', IS_JARVIS: false, APP_NAME: appNameOf('dashboard'), FEATURES: featuresOf('dashboard') }))
  const friend = await device()
  await friend.syncNow()
  expect(asked.length).toBeGreaterThan(0)
  expect(asked).not.toContain(PATH)
})
