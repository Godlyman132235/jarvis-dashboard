// What the what-if fan says and draws, with made-up prices.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { HistoryAnswer, WhatIfs as Result } from './maths'

const h = vi.hoisted(() => ({ pinned: true, history: { data: null, error: null } as { data: unknown; error: string | null } }))
vi.mock('../edition', () => ({ FEATURES: { get pinned() { return h.pinned } } }))
vi.mock('../lib/live', () => ({ useApi: () => ({ ...h.history, loading: false, at: null, stale: false }) }))
const { whatIfs } = await import('./maths')
const { FanPicture, priceTicks, Readout, WhatIfs } = await import('./WhatIfs')

const history: HistoryAnswer = {
  symbol: 'TEST', name: null, currency: 'USD', splits: [], source: 'made up', asOf: '2026-12-26T00:00:00Z',
  days: Array.from({ length: 1000 }, (_, i): [string, number] => [new Date(Date.UTC(2024, 0, 1 + i)).toISOString().slice(0, 10), 100 * Math.exp(i * 0.0005 + Math.sin(i * 13) / 40)])
    .filter(([d]) => new Date(d).getUTCDay() % 6), // weekdays
}
const make = (way: 'smooth' | 'replay', years = 1) => whatIfs(history, { way, years }) as Result
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ')
afterEach(() => { h.pinned = true; h.history = { data: null, error: null } })

describe('the box', () => {
  it('says it is not a forecast before anything has loaded', () => {
    const html = text(renderToStaticMarkup(<WhatIfs symbol="TEST" />))
    expect(html).toContain('A range of what-ifs, not a forecast.')
    expect(html).toContain('Research only. Not financial advice.')
  })
  it('a failed fetch is [NO DATA] with the reason', () => {
    h.history = { data: null, error: 'upstream 429' }
    expect(text(renderToStaticMarkup(<WhatIfs symbol="TEST" />))).toContain('[NO DATA: upstream 429]')
  })
  it('is not in the friend’s Dashboard yet', () => {
    h.pinned = false
    expect(renderToStaticMarkup(<WhatIfs symbol="TEST" />)).toBe('')
  })
})

describe('the figures beside the fan', () => {
  it('prints what it assumes, how much past it used, and the ends high to low', () => {
    const r = make('smooth')
    const html = text(renderToStaticMarkup(<Readout r={r} />))
    expect(html).toMatch(/Assumes every day is a random step, with the growth \(\+\d+% a year\) and swings \(±\d+% a year\) of its real past/)
    expect(html).toContain('(714 daily moves).')
    expect(html).toContain('If the past was unusually good or bad, so is this fan.')
    const everyDay = { ...history, days: Array.from({ length: 500 }, (_, i): [string, number] => [new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10), 100 + Math.sin(i)]) }
    expect(text(renderToStaticMarkup(<Readout r={whatIfs(everyDay, { way: 'smooth', years: 1 }) as Result} />))).toContain('(499 daily moves; it trades every day, so a year is 365 of them).')
    const prices = [...html.matchAll(/US\$([\d,]+\.\d\d)/g)].slice(0, 5).map((m) => Number(m[1].replace(',', '')))
    expect(prices).toEqual([...prices].sort((a, b) => b - a))
    expect(prices[2]).toBeCloseTo(r.bands[2].at(-1)!, 2)
    expect(text(renderToStaticMarkup(<Readout r={make('replay')} />))).toContain('random 21-day stretches of its real past, crashes included')
  })
})

describe('the picture', () => {
  it('stays inside its frame, joins the real past to the fan, and draws the same way twice', () => {
    for (const r of [make('smooth'), make('replay', 5)]) {
      const html = renderToStaticMarkup(<FanPicture r={r} />)
      const lines = [...html.matchAll(/points="([^"]+)"/g)].map((m) => m[1].split(' ').map((p) => p.split(',').map(Number)))
      expect(lines).toHaveLength(4)
      expect(lines.flat().every(([x, y]) => x >= 0 && x <= 100 && y >= 0 && y <= 100)).toBe(true)
      expect(lines[3].at(-1)).toEqual(lines[2][0]) // the past ends where the middle line starts
      expect(renderToStaticMarkup(<FanPicture r={r} />)).toBe(html)
    }
  })
  it('the scale has a few round prices, from cents to a very wide fan', () => {
    for (const [lo, hi] of [[90, 131], [0.012, 0.019], [20, 9000], [1, 5.9], [3, 1e6]]) {
      const t = priceTicks(lo, hi)
      expect(t.length).toBeGreaterThanOrEqual(3)
      expect(t.length).toBeLessThanOrEqual(7)
      expect(t.every((x) => x >= lo && x <= hi)).toBe(true)
    }
    expect(priceTicks(90, 131)).toEqual([90, 100, 110, 120, 130])
    expect(priceTicks(75, 480)).toEqual([100, 150, 200, 300]) // two labels before: too few to read
    expect(priceTicks(20, 900)).toEqual([20, 50, 100, 200, 500])
  })
})
