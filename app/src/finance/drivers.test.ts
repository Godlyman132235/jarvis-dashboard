import { describe, expect, it } from 'vitest'
import type { Story } from '../news/core'
import { newsForces, outsideFor, outsideForce } from './drivers'

const NOW = new Date('2026-12-26T03:00:00Z')
const half = (from: number, to: number, end = NOW.getTime()) => [{ t: end / 1000 - 180 * 86400, c: from }, { t: end / 1000, c: to }]
const ids = (...a: Parameters<typeof outsideFor>) => outsideFor(...a).map((d) => d.id)

describe('outside prices', () => {
  it('only where the business clearly hangs on one', () => {
    expect(ids('XOM', 'energy', null, 'SEC industry code: Petroleum Refining')).toEqual(['oil'])
    expect(ids('OKLO', 'energy', 'Utilities', 'Electric Services')).toEqual(['rates'])
    expect(ids('NXE', 'energy', null, 'Miscellaneous Metal Ores')).toEqual([])
    expect(ids('JPM', 'banking-fintech', null, 'National Commercial Banks')).toEqual(['rates'])
    expect(ids('V', 'banking-fintech', null, 'Services-Business Services, NEC')).toEqual([])
    expect(ids('WDS.AX', 'energy', null, '')).toEqual(['oil', 'aud'])
    expect(ids('CBA.AX', 'banking-fintech', null, '')).toEqual([])
    expect(ids('SHEL.L', 'energy', null, 'Oil & Gas Integrated')).toEqual([])
  })
  it('the same rate move helps a bank and hurts a growth company', () => {
    const [bank] = outsideFor('JPM', null, null, 'Banks - Diversified')
    const [tech] = outsideFor('MSFT', 'ai-tech', null, '')
    const cut = half(4.5, 4.0)
    expect(outsideForce(bank, cut, NOW)).toMatchObject({ side: 'bear', source: 'Yahoo Finance daily closes', asOf: NOW.toISOString() })
    expect(outsideForce(tech, cut, NOW)).toMatchObject({ side: 'bull' })
    expect(outsideForce(tech, cut, NOW)!.text).toMatch(/^−0\.50 points in 6 months, to 4\.00%\. Falling rates/)
  })
  it('a small move, too short a history, or prices that stopped give nothing', () => {
    const [oil] = outsideFor('XOM', null, null, 'Petroleum')
    expect(outsideForce(oil, half(80, 88), NOW)).toMatchObject({ side: 'bull' })
    expect(outsideForce(oil, half(80, 87.9), NOW)).toBeNull()
    expect(outsideForce(oil, half(80, 120, Date.parse('2021-08-11')), NOW)).toBeNull()
    expect(outsideForce(oil, half(80, 120).slice(1), NOW)).toBeNull()
    expect(outsideForce(oil, undefined, NOW)).toBeNull()
  })
})

const story = (headline: string, sentiment: number | null, o: Partial<Story> = {}): Story => ({
  id: headline, title: headline, section: 'finance', regions: [], topic: 'markets' as Story['topic'], badges: [], tickers: ['MSFT', 'AAPL'], first: '2026-12-24T00:00:00Z', last: '2026-12-24T00:00:00Z', score: 1,
  articles: [{ outlet: 'x', url: `https://x.example/${encodeURIComponent(headline)}`, time: '2026-12-24T00:00:00Z', headline, sentiment, sentimentBy: 'claude' }], ...o,
})
const forces = (...s: Story[]) => newsForces(s, { symbol: 'MSFT', name: 'Microsoft Corporation' }, new Map([['x', { name: 'Example Times' }]]), NOW)

describe('themes in headlines', () => {
  it('the headline word for word, with outlet, date, link, and the side its tone gives', () => {
    expect(forces(story('Microsoft cloud sales beat forecasts', 0.4), story('Regulator opens Microsoft probe', -0.5))).toEqual([
      expect.objectContaining({ id: 'news-cloud', side: 'bull', label: 'Cloud growth', text: '“Microsoft cloud sales beat forecasts”', source: 'Example Times (tone: Claude’s read)', asOf: '2026-12-24T00:00:00Z', url: expect.stringContaining('https://') }),
      expect.objectContaining({ id: 'news-law', side: 'bear' }),
    ])
  })
  it('skips other companies, no score, near-neutral, old and themeless stories', () => {
    expect(forces(
      story('Apple cloud plans grow', 0.5), story('Microsoft cloud day', null), story('Microsoft cloud note', 0.1),
      story('Microsoft cloud 2025', 0.5, { last: '2026-11-01T00:00:00Z' }), story('Microsoft opens office', 0.5),
    )).toEqual([])
  })
  it('one per theme', () => {
    expect(forces(story('Microsoft cloud up', 0.5), story('Microsoft cloud down', -0.5))).toHaveLength(1)
  })
})
