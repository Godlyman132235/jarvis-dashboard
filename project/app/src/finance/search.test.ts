import { describe, expect, it } from 'vitest'
import top20 from '../../../jobs/top20-seed.json'
import { distance, localMatches, mergeResults, type Hit } from './search'

const items: Hit[] = [
  { symbol: 'AAPL', name: 'Apple' },
  { symbol: 'APP', name: 'AppLovin' },
  { symbol: 'NVDA', name: 'NVIDIA Corporation' },
  { symbol: 'CBA.AX', name: 'Commonwealth Bank of Australia' },
  { symbol: 'BHP.AX', name: 'BHP Group' },
  { symbol: 'KO', name: 'Coca-Cola' },
  { symbol: 'WMT', name: 'Walmart' },
]
const first = (q: string, list = items) => localMatches(q, list)[0]?.symbol

describe('localMatches', () => {
  it('finds a company by ticker, name, or a misspelt name', () => {
    expect(first('nvda')).toBe('NVDA')
    expect(first('NVDA')).toBe('NVDA')
    expect(first('nvidia')).toBe('NVDA')
    expect(first('nvidea')).toBe('NVDA') // two letters swapped
    expect(first('comonwealth')).toBe('CBA.AX') // one letter missing
    expect(first('comonwealth bank')).toBe('CBA.AX')
    expect(first('commonwealth bank of')).toBe('CBA.AX')
    expect(first('aple')).toBe('AAPL')
    expect(first('wal mart')).toBe('WMT')
    expect(first('coca cola')).toBe('KO')
  })

  it('finds an ASX ticker without the .AX', () => {
    expect(first('bhp')).toBe('BHP.AX')
    expect(first('cba')).toBe('CBA.AX')
  })

  it('ranks exact ticker, then ticker prefix, then name start, then inside the name', () => {
    const list: Hit[] = [
      { symbol: 'XYZ', name: 'Pineapple Co' },
      { symbol: 'AAPL', name: 'Apple' },
      { symbol: 'APPS', name: 'Digital Turbine' },
      { symbol: 'APP', name: 'AppLovin' },
    ]
    expect(localMatches('app', list).map((h) => h.symbol)).toEqual(['APP', 'APPS', 'AAPL', 'XYZ'])
  })

  it('gives nothing for an empty or blank query, or for text that matches nothing', () => {
    expect(localMatches('', items)).toEqual([])
    expect(localMatches('   ', items)).toEqual([])
    expect(localMatches('zzzzqqq', items)).toEqual([])
    expect(localMatches('xy', items)).toEqual([]) // too short to guess a spelling
  })

  it('shows a symbol once (the copy with a name) and stops at max', () => {
    const list: Hit[] = [{ symbol: 'nvda', name: '' }, { symbol: 'NVDA', name: 'NVIDIA' }, ...items]
    expect(localMatches('nv', list)).toEqual([{ symbol: 'NVDA', name: 'NVIDIA' }])
    expect(localMatches('a', [{ symbol: 'A1', name: null }, { symbol: 'A2', name: null }, { symbol: 'A3', name: null }], 2)).toHaveLength(2)
  })

  it('works on the real top-20 list (US and ASX names)', () => {
    const list = top20.map((t) => ({ symbol: t.ticker, name: t.name }))
    expect(first('nvidea', list)).toBe('NVDA')
    expect(first('comonwealth bank', list)).toBe('CBA.AX')
    expect(first('apple', list)).toBe('AAPL')
    expect(first('woolworth', list)).toBe('WOW.AX')
  })
})

describe('distance', () => {
  it('counts a swap as one change', () => {
    expect(distance('nvidea', 'nvidia')).toBe(1)
    expect(distance('abc', 'abc')).toBe(0)
    expect(distance('kitten', 'sitting')).toBe(3)
  })
})

describe('mergeResults', () => {
  it('puts local first and drops repeats (any letter case)', () => {
    const local: Hit[] = [{ symbol: 'NVDA', name: 'NVIDIA' }]
    const remote: Hit[] = [{ symbol: 'nvda', name: 'NVIDIA Corporation', exchange: 'NASDAQ' }, { symbol: 'NVDL', name: 'GraniteShares 2x NVDA' }]
    expect(mergeResults(local, remote)).toEqual([{ symbol: 'NVDA', name: 'NVIDIA' }, { symbol: 'NVDL', name: 'GraniteShares 2x NVDA' }])
    expect(mergeResults([], remote)).toHaveLength(2)
    expect(mergeResults(local, [])).toEqual(local)
  })
})
