// widget.json: builder edge cases and writer rules (fake GitHub, no live calls).
import { describe, expect, it } from 'vitest'
import type { Todo } from '../../app/src/lib/todo'
import type { Block } from '../../app/src/lib/schedule'
import { buildWidget, fit, lotsKey, mergeWidget, pickPortfolio, portfolioFrom, sameWidget, MAX_BYTES, type Widget, type WidgetPortfolio } from '../../jobs/widget'
import { writeWidget } from '../../jobs/widget-write'
import { DataClient } from '../src/github'
import { validate } from '../src/validate'
import { FakeGithub } from './fakeGithub'

const NOW = new Date('2026-11-26T14:00:00+08:00')
const T0 = '2026-11-01T00:00:00.000Z'
const todo = (i: number, p: Partial<Todo> = {}): Todo => ({ id: `t${i}`, title: `Task ${i}`, desc: null, due: '2026-11-26', dueTime: null, priority: 4, categories: [], labels: [], section: null, repeat: null, subtasks: [], done: false, doneAt: null, created: T0, updated: T0, ...p })
const block = (title: string, start: string, end: string, p: Partial<Block> = {}): Block => ({ id: title, title, category: 'Study', start, end, source: 'app', templateId: null, seriesId: null, color: null, note: null, pins: [], updated: T0, ...p })

describe('buildWidget', () => {
  it('no holdings → portfolio null; no stories → headline null; valid against the schema', () => {
    const w = buildWidget({ todos: [], blocks: [], portfolio: null, health: null }, NOW)
    expect(w.portfolio).toBeNull()
    expect(w.headline).toBeNull()
    expect(validate('widget.json', w)).toBeNull()
  })
  it('portfolio: USD = AUD ÷ rate; no FX → USD null; no prices → null', () => {
    // A$1,512.40 at US$1 = A$1.5221 → US$993.63
    expect(portfolioFrom({ valueAud: 151240, dayPct: 0.4, excluded: [] }, 1.5221, NOW.toISOString(), false)).toMatchObject({ aud: 1512.4, usd: 993.63, pctToday: 0.4 })
    expect(portfolioFrom({ valueAud: 151240, dayPct: 0.4, excluded: [] }, null, NOW.toISOString(), false)?.usd).toBeNull()
    expect(portfolioFrom({ valueAud: 0, dayPct: null, excluded: [] }, 1.5, null, false)).toBeNull()
  })
  it('a hostile headline is plain text, one line, ≤120 characters', () => {
    const story = { title: `<img src=x onerror=alert(1)>Big\nnews \`now\` ${'x'.repeat(500)}`, section: 'world', articles: [{ outlet: 'bbc' }] }
    const w = buildWidget({ todos: [], blocks: [], stories: [story], outletName: () => 'BBC News', portfolio: null, health: null }, NOW)
    expect(w.headline!.title).not.toMatch(/[<>\n`]/)
    expect(w.headline!.title.length).toBeLessThanOrEqual(120)
    expect(w.headline!.outlet).toBe('BBC News')
  })
  it('30 to-dos → at most 8, due today first; blocks across midnight kept; routine flagged', () => {
    const todos = Array.from({ length: 30 }, (_, i) => todo(i))
    const blocks = [
      block('Study', '2026-11-26T13:30:00+08:00', '2026-11-26T15:00:00+08:00'),
      block('Sleep', '2026-11-26T22:00:00+08:00', '2026-11-27T07:45:00+08:00', { source: 'routine', category: 'Rest' }),
      block('Past', '2026-11-26T08:00:00+08:00', '2026-11-26T09:00:00+08:00'),
    ]
    const w = buildWidget({ todos, blocks, portfolio: null, health: null }, NOW)
    expect(w.todos).toHaveLength(8)
    expect(w.blocks.map((b) => b.title)).toEqual(['Study', 'Sleep'])
    expect(w.blocks[1].routine).toBe(true)
    expect(w.now).toEqual({ block: 'Study', until: '15:00' })
    expect(new TextEncoder().encode(JSON.stringify(fit(w))).length).toBeLessThanOrEqual(MAX_BYTES)
  })
})

describe('writer rules', () => {
  const base = (asOf: string | null): Widget => buildWidget({ todos: [], blocks: [], portfolio: asOf ? { aud: 100, usd: 66, pctToday: 1, asOf, stale: false } : null, health: null }, NOW)
  it('a portfolio is only replaced by a newer one', () => {
    const prev = base('2026-11-26T05:00:00.000Z')
    expect(mergeWidget(prev, base('2026-11-26T04:00:00.000Z')).portfolio!.asOf).toBe('2026-11-26T05:00:00.000Z')
    expect(mergeWidget(prev, base(null)).portfolio!.asOf).toBe('2026-11-26T05:00:00.000Z')
    expect(mergeWidget(prev, base('2026-11-26T06:00:00.000Z')).portfolio!.asOf).toBe('2026-11-26T06:00:00.000Z')
  })
  it('new or deleted holdings replace the stored total even when prices did not move (weekend)', () => {
    const p = (asOf: string, lots: string, aud = 100): WidgetPortfolio => ({ aud, usd: 66, pctToday: 0, asOf, stale: false, lots })
    const stored = p('2026-11-21T05:00:00.000Z', '1-aaaa')
    expect(pickPortfolio(stored, p('2026-11-21T05:00:00.000Z', '2-bbbb', 250))?.aud).toBe(250) // a lot added, same prices
    expect(pickPortfolio(stored, p('2026-11-20T05:00:00.000Z', '2-bbbb', 250))?.aud).toBe(250) // the new lot's price is older
    expect(pickPortfolio(stored, p('2026-11-20T05:00:00.000Z', '1-aaaa', 90))?.aud).toBe(100) // same lots, older prices: kept
    expect(pickPortfolio(stored, p('2026-11-21T05:00:00.000Z', '1-aaaa', 101))?.aud).toBe(101) // same time, new FX: replaced
    expect(pickPortfolio(stored, 'none')).toBeNull() // every holding deleted
    expect(pickPortfolio(stored, undefined)).toBe(stored) // a job without prices
  })
  it('lotsKey changes with any lot edit and ignores order', () => {
    const a = { id: 'l1', ticker: 'bhp', units: 10, price: 45, currency: 'AUD' }
    const b = { id: 'l2', ticker: 'NVDA', units: 2, price: 120, currency: 'USD' }
    expect(lotsKey([a, b])).toBe(lotsKey([b, a]))
    expect(lotsKey([a, b])).not.toBe(lotsKey([a, { ...b, units: 3 }]))
    expect(lotsKey([a])).not.toBe(lotsKey([a, b]))
  })
  it('next is never a block days away', () => {
    const far = block('Exam', '2026-11-30T09:00:00+08:00', '2026-11-30T11:00:00+08:00')
    expect(buildWidget({ todos: [], blocks: [far], portfolio: null, health: null }, NOW).next).toBeNull()
    const soon = block('Gym', '2026-11-27T08:00:00+08:00', '2026-11-27T09:00:00+08:00')
    expect(buildWidget({ todos: [], blocks: [far, soon], portfolio: null, health: null }, NOW).next?.block).toBe('Gym')
  })
  it('a job never overwrites a newer portfolio saved while it was reading (clash → merge again)', async () => {
    const gh = new FakeGithub()
    gh.set('todos/items.json', [todo(1)])
    const data = new DataClient({ token: 't', fetch: gh.fetch })
    expect(await writeWidget(data, { now: NOW })).toBe('written')
    const fresh: WidgetPortfolio = { aud: 1512.4, usd: 993.63, pctToday: 0.4, asOf: '2026-11-26T05:30:00.000Z', stale: false, lots: '1-abcd' }
    // the app saves a new portfolio just before the job's save lands
    gh.beforeNextPut = () => gh.set('widget.json', { ...gh.json<Widget>('widget.json'), portfolio: fresh })
    gh.set('todos/items.json', [todo(1), todo(2)]) // so the job has something new to save
    expect(await writeWidget(data, { now: new Date(NOW.getTime() + 3600_000) })).toBe('written')
    const saved = gh.json<Widget>('widget.json')
    expect(saved.portfolio).toEqual(fresh)
    expect(saved.todos).toHaveLength(2)
  })
  it('only the time changed → no write', async () => {
    const gh = new FakeGithub()
    gh.set('todos/items.json', [todo(1)])
    const data = new DataClient({ token: 't', fetch: gh.fetch })
    expect(await writeWidget(data, { now: NOW })).toBe('written')
    const w = gh.json<Widget>('widget.json')
    expect(w.v).toBe(1)
    expect(w.health!.news.status).toBe('off')
    expect(await writeWidget(data, { now: new Date(NOW.getTime() + 60_000) })).toBe('unchanged')
    expect(sameWidget(w, { ...w, written: 'later' })).toBe(true)
  })
})
