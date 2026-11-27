// Status board rules at their edges (Perth time). No live calls.
import { describe, expect, it } from 'vitest'
import { gatherHealth, healthOf, marketOpen, quietOverlap, type HealthInputs, type Reader } from './health'

const at = (perthIso: string) => new Date(perthIso) // e.g. '2026-11-26T14:00:00+08:00'
const none: HealthInputs = { news: null, map: null, prices: null, alerts: null, reminders: null, summaries: null, jarvis: null, requests: { pending: 0, oldest: null } }
const ago = (now: Date, h: number) => new Date(now.getTime() - h * 3600_000).toISOString()

describe('missing files are "off", never invented', () => {
  it('every part off with a reason, requests ok', () => {
    const h = healthOf(none, at('2026-11-26T14:00:00+08:00'))
    for (const p of ['news', 'map', 'prices', 'alerts', 'reminders', 'summaries', 'jarvis'] as const) {
      expect(h[p].status).toBe('off')
      expect(h[p].label).toMatch(/not set up yet/i)
    }
    expect(h.requests.status).toBe('ok')
  })
})

describe('news', () => {
  const now = at('2026-11-26T14:00:00+08:00')
  it('ok under 4 h (meta is re-saved every 2 h), warn 4–7 h, bad after; stale flag is bad', () => {
    expect(healthOf({ ...none, news: { built: ago(now, 3.9) } }, now).news.status).toBe('ok')
    expect(healthOf({ ...none, news: { built: ago(now, 4.1) } }, now).news.status).toBe('warn')
    expect(healthOf({ ...none, news: { built: ago(now, 7.1) } }, now).news.status).toBe('bad')
    expect(healthOf({ ...none, news: { built: ago(now, 0.5), stale: true } }, now).news.status).toBe('bad')
  })
  it('overnight (the job sleeps 23:00–06:00) the 23:07 run stays ok until 06:00 + 4 h', () => {
    const lastRun = new Date('2026-11-26T23:07:00+08:00').toISOString()
    expect(healthOf({ ...none, news: { built: lastRun } }, at('2026-11-27T05:59:00+08:00')).news.status).toBe('ok')
    expect(healthOf({ ...none, news: { built: lastRun } }, at('2026-11-26T22:59:00+08:00')).news.status).toBe('ok')
  })
  it('the morning after: 23:07 is still ok at 06:05, 06:59 and 09:30; late by 10:30; stopped by 13:30', () => {
    const lastRun = new Date('2026-11-26T23:07:00+08:00').toISOString()
    expect(healthOf({ ...none, news: { built: lastRun } }, at('2026-11-27T06:05:00+08:00')).news.status).toBe('ok')
    expect(healthOf({ ...none, news: { built: lastRun } }, at('2026-11-27T06:59:00+08:00')).news.status).toBe('ok')
    expect(healthOf({ ...none, news: { built: lastRun } }, at('2026-11-27T09:30:00+08:00')).news.status).toBe('ok')
    expect(healthOf({ ...none, news: { built: lastRun } }, at('2026-11-27T10:30:00+08:00')).news.status).toBe('warn')
    expect(healthOf({ ...none, news: { built: lastRun } }, at('2026-11-27T13:30:00+08:00')).news.status).toBe('bad')
  })
  it('quiet hours counted once per night, also across two nights', () => {
    const h = 3600_000
    expect(quietOverlap(Date.parse('2026-11-26T22:00:00+08:00'), Date.parse('2026-11-27T07:00:00+08:00'))).toBe(7 * h)
    expect(quietOverlap(Date.parse('2026-11-26T12:00:00+08:00'), Date.parse('2026-11-26T20:00:00+08:00'))).toBe(0)
    expect(quietOverlap(Date.parse('2026-11-25T12:00:00+08:00'), Date.parse('2026-11-27T12:00:00+08:00'))).toBe(14 * h)
  })
})

describe('map', () => {
  const now = at('2026-11-26T14:00:00+08:00')
  const layers = (ok: number, total: number, h: number) => Object.fromEntries(Array.from({ length: total }, (_, i) => [`l${i}`, { asOf: ago(now, h), ok: i < ok }]))
  it('≥80% fresh and under 8 h ok; 50–80% warn; worse bad', () => {
    expect(healthOf({ ...none, map: { layers: layers(9, 11, 2) } }, now).map.status).toBe('ok')
    expect(healthOf({ ...none, map: { layers: layers(6, 11, 2) } }, now).map.status).toBe('warn')
    expect(healthOf({ ...none, map: { layers: layers(9, 11, 9) } }, now).map.status).toBe('warn')
    expect(healthOf({ ...none, map: { layers: layers(3, 11, 2) } }, now).map.status).toBe('bad')
  })
})

describe('prices only judged while a market is open', () => {
  it('ASX open: 44 min ok, 46 min warn, 91 min bad; weekend: ok with last price', () => {
    const open = at('2026-11-26T09:00:00+08:00') // 12:00 Sydney, Thursday
    expect(marketOpen(open).which).toBe('ASX')
    expect(healthOf({ ...none, prices: { newest: ago(open, 44 / 60) } }, open).prices.status).toBe('ok')
    expect(healthOf({ ...none, prices: { newest: ago(open, 46 / 60) } }, open).prices.status).toBe('warn')
    expect(healthOf({ ...none, prices: { newest: ago(open, 91 / 60) } }, open).prices.status).toBe('bad')
    const sat = at('2026-11-28T14:00:00+08:00')
    expect(healthOf({ ...none, prices: { newest: ago(sat, 30) } }, sat).prices).toMatchObject({ status: 'ok', label: expect.stringMatching(/Markets closed/) })
  })
})

describe('summaries (07:00 Perth daily)', () => {
  it("before 07:15 yesterday's is fine; after, today's is needed", () => {
    const s = { day: '2026-11-25', written: '2026-11-24T23:05:00.000Z' }
    expect(healthOf({ ...none, summaries: s }, at('2026-11-26T07:10:00+08:00')).summaries.status).toBe('ok')
    expect(healthOf({ ...none, summaries: s }, at('2026-11-26T07:20:00+08:00')).summaries.status).toBe('warn')
    expect(healthOf({ ...none, summaries: { ...s, day: '2026-11-23' } }, at('2026-11-26T07:20:00+08:00')).summaries.status).toBe('bad')
  })
})

describe('jarvis, requests, reminders', () => {
  const now = at('2026-11-26T14:00:00+08:00')
  it('edges', () => {
    expect(healthOf({ ...none, jarvis: { written: ago(now, 23) } }, now).jarvis.status).toBe('ok')
    expect(healthOf({ ...none, jarvis: { written: ago(now, 25) } }, now).jarvis.status).toBe('warn')
    expect(healthOf({ ...none, requests: { pending: 2, oldest: ago(now, 2) } }, now).requests.status).toBe('warn')
    expect(healthOf({ ...none, requests: { pending: 4, oldest: ago(now, 2) } }, now).requests.status).toBe('bad')
    expect(healthOf({ ...none, requests: { pending: 1, oldest: ago(now, 25) } }, now).requests.status).toBe('bad')
    expect(healthOf({ ...none, reminders: { lastRun: ago(now, 14 / 60) } }, now).reminders.status).toBe('ok')
    expect(healthOf({ ...none, reminders: { lastRun: ago(now, 16 / 60) } }, now).reminders.status).toBe('warn')
  })
})

describe('gathering inputs from files', () => {
  it('reads the written line, the newest summaries day and pending requests', async () => {
    const files: Record<string, unknown> = {
      'news/meta.json': { built: '2026-11-26T05:00:00.000Z' },
      'news/summaries/2026-11-26.json': { written: '2026-11-25T23:04:00.000Z', items: {} },
      'requests/rabc.json': { status: 'pending', created: '2026-11-26T01:00:00.000Z' },
      'requests/rdef.json': { status: 'done', created: '2026-11-25T01:00:00.000Z' },
    }
    const read: Reader = {
      json: async <T>(p: string) => (files[p] as T) ?? null,
      text: async (p) => (p === 'snapshot.md' ? '# Jarvis snapshot\nThu …\nwritten: 2026-11-26T04:00:00.000Z\n' : null),
      list: async (d) => (d === 'news/summaries' ? ['2026-11-25.json', '2026-11-26.json'] : d === 'requests' ? ['rabc.json', 'rdef.json'] : []),
    }
    const i = await gatherHealth(read)
    expect(i.jarvis?.written).toBe('2026-11-26T04:00:00.000Z')
    expect(i.summaries).toEqual({ day: '2026-11-26', written: '2026-11-25T23:04:00.000Z' })
    expect(i.requests).toEqual({ pending: 1, oldest: '2026-11-26T01:00:00.000Z' })
    expect(i.prices).toBeNull()
    expect(i.alerts).toBeNull()
  })
  it('a GitHub failure says "Couldn\'t check", not "not set up yet"', async () => {
    const read: Reader = {
      json: async () => {
        throw new Error('GitHub token was refused. Paste a new one in Settings → Sync.')
      },
      text: async () => null,
      list: async () => [],
    }
    await expect(gatherHealth(read)).rejects.toThrow(/Couldn't check every part: GitHub token was refused/)
  })
  it('a new ask is counted even with many old finished ones (newest first)', async () => {
    const t0 = Date.parse('2026-11-01T00:00:00Z')
    const names = Array.from({ length: 60 }, (_, i) => `r${(t0 + i * 3600_000).toString(36)}.json`)
    const files: Record<string, unknown> = Object.fromEntries(names.map((n, i) => [`requests/${n}`, { status: i === 59 ? 'pending' : 'done', created: new Date(t0 + i * 3600_000).toISOString() }]))
    const read: Reader = { json: async <T>(p: string) => (files[p] as T) ?? null, text: async () => null, list: async (d) => (d === 'requests' ? names : []) }
    expect((await gatherHealth(read)).requests.pending).toBe(1)
  })
})
