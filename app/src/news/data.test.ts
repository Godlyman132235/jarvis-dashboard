// Pure helpers of the news data layer: summaries that follow their stories by source link, and the
// plain-English reason a finance card has no bearish/bullish score. No network, no browser storage.
import { describe, expect, it } from 'vitest'
import { attachByUrl, noScoreWhy, type Summary } from './data'
import type { Article, Story } from './core'

const sum = (short: string, urls: string[], written = '2026-11-26T01:00:00Z'): Summary => ({ short, sources: urls.map((url, i) => ({ outlet: `o${i}`, url })), written })
const art = (url: string): Article => ({ outlet: 'x', url, time: '2026-11-26T00:00:00Z', headline: `Headline for ${url}` })
const story = (id: string, urls: string[]): Pick<Story, 'id' | 'articles'> => ({ id, articles: urls.map(art) })
const U = (n: number) => `https://news.example/${n}`

describe('attachByUrl: a summary follows its story when the story id changes', () => {
  it('a story with no summary of its own takes the summary that shares a source link with its articles', () => {
    const sums = { old1: sum('Old story id', [U(1), U(2)]) }
    const r = attachByUrl(sums, [story('new1', [U(2), U(3)])])
    expect(r.new1).toBe(sums.old1)
    expect(r.old1).toBe(sums.old1) // the old id is kept; the caller prunes ids that are no longer listed
  })

  it('a story that already has its own summary keeps it, even when another summary shares more links', () => {
    const sums = { s1: sum('Its own', [U(9)]), other: sum('Other', [U(1), U(2), U(3)]) }
    const r = attachByUrl(sums, [story('s1', [U(1), U(2), U(3)])])
    expect(r.s1).toBe(sums.s1)
  })

  it('takes the summary sharing the most links', () => {
    const sums = { few: sum('Shares one', [U(1)]), many: sum('Shares two', [U(2), U(3)]) }
    const r = attachByUrl(sums, [story('new', [U(1), U(2), U(3)])])
    expect(r.new).toBe(sums.many)
  })

  it('on a tie, the most recently written summary wins (whichever order they are listed in)', () => {
    const older = sum('Older', [U(1)], '2026-11-25T01:00:00Z')
    const newer = sum('Newer', [U(1)], '2026-11-26T01:00:00Z')
    expect(attachByUrl({ a: older, b: newer }, [story('new', [U(1)])]).new).toBe(newer)
    expect(attachByUrl({ b: newer, a: older }, [story('new', [U(1)])]).new).toBe(newer)
  })

  it('a story that shares no link with any summary gets nothing', () => {
    const r = attachByUrl({ s1: sum('x', [U(1)]) }, [story('new', [U(7), U(8)]), story('empty', [])])
    expect(r.new).toBeUndefined()
    expect(r.empty).toBeUndefined()
    expect(Object.keys(r)).toEqual(['s1'])
  })

  it('does not change what it is given', () => {
    const sums = { old1: sum('x', [U(1)]) }
    const before = JSON.stringify(sums)
    const r = attachByUrl(sums, [story('new1', [U(1)])])
    expect(JSON.stringify(sums)).toBe(before)
    expect(r).not.toBe(sums)
  })

  it('handles no summaries, no stories, and a summary with no sources', () => {
    expect(attachByUrl({}, [story('a', [U(1)])])).toEqual({})
    const sums = { s1: sum('x', [U(1)]) }
    expect(attachByUrl(sums, [])).toEqual(sums)
    const bare = { s1: { short: 'no sources', written: '2026-11-26T01:00:00Z' } as unknown as Summary }
    expect(attachByUrl(bare, [story('a', [U(1)])])).toEqual(bare)
  })

  it('each story is matched on its own', () => {
    const sums = { a: sum('A', [U(1)]), b: sum('B', [U(2)]) }
    const r = attachByUrl(sums, [story('n1', [U(1)]), story('n2', [U(2)]), story('n3', [U(5)])])
    expect(r.n1).toBe(sums.a)
    expect(r.n2).toBe(sums.b)
    expect(r.n3).toBeUndefined()
  })
})

describe('noScoreWhy: the reason shown on "No score yet"', () => {
  const at = (iso: string) => `<${iso}>`

  it('no meta at all: the news job has not reported in', () => {
    expect(noScoreWhy(null, at)).toMatch(/news job has not reported in/)
  })

  it('key not set (sentiment "none"): says the key is missing on GitHub, whatever else is in the file', () => {
    const msg = noScoreWhy({ sentiment: 'none' }, at)
    expect(msg).toMatch(/Alpha Vantage key is not set/)
    expect(msg).toMatch(/Claude/)
    // the job also writes avNote "no ALPHAVANTAGE_API_KEY on GitHub" in this case; the plain sentence wins
    expect(noScoreWhy({ sentiment: 'none', avNote: 'no ALPHAVANTAGE_API_KEY on GitHub', avAt: '2026-11-26T04:00:00.000Z' }, at)).toBe(msg)
    expect(noScoreWhy({ sentiment: 'none', avNote: 'rate limit' }, at)).toBe(msg)
  })

  it('Alpha Vantage said something: quotes it, with when it was said', () => {
    const msg = noScoreWhy({ sentiment: 'alphavantage', avNote: 'financial_markets: rate limit is 25 requests per day', avAt: '2026-11-26T04:00:00.000Z' }, at)
    expect(msg).toContain('Alpha Vantage (<2026-11-26T04:00:00.000Z>) said: financial_markets: rate limit is 25 requests per day')
    expect(msg).toMatch(/Claude’s daily read has not scored this story either/)
  })

  it('the time is formatted by the caller-supplied function (so the app can show Perth time)', () => {
    const seen: string[] = []
    noScoreWhy({ sentiment: 'alphavantage', avNote: 'earnings: 0 articles', avAt: '2026-11-26T04:00:00.000Z' }, (iso) => (seen.push(iso), 'Thu 12:00pm AWST'))
    expect(seen).toEqual(['2026-11-26T04:00:00.000Z'])
    expect(noScoreWhy({ sentiment: 'alphavantage', avNote: 'earnings: 0 articles', avAt: '2026-11-26T04:00:00.000Z' }, () => 'Thu 12:00pm AWST')).toContain('(Thu 12:00pm AWST)')
  })

  it('a note without a time leaves out the brackets', () => {
    const msg = noScoreWhy({ sentiment: 'alphavantage', avNote: 'earnings: 0 articles' }, at)
    expect(msg).toContain('Alpha Vantage said: earnings: 0 articles')
    expect(msg).not.toContain('(')
    expect(noScoreWhy({ sentiment: 'alphavantage', avNote: 'earnings: 0 articles', avAt: null }, at)).toBe(msg)
  })

  it('no note (a good run, this story just is not in the feed): the generic reason', () => {
    const generic = noScoreWhy({ sentiment: 'alphavantage', avNote: null, avAt: '2026-11-26T04:00:00.000Z', avScored: 3 }, at)
    expect(generic).toMatch(/not in Alpha Vantage’s feed/)
    expect(generic).toMatch(/Claude’s daily read has not scored it/)
    expect(generic).not.toContain('<') // no time quoted when nothing was said
    // an older meta file without the new fields, or an empty note, says the same
    expect(noScoreWhy({}, at)).toBe(generic)
    expect(noScoreWhy({ sentiment: 'alphavantage', avNote: '' }, at)).toBe(generic)
    expect(noScoreWhy({ sentiment: 'alphavantage' }, at)).toBe(generic)
  })

  it('the four reasons are different from each other', () => {
    const all = [
      noScoreWhy(null, at),
      noScoreWhy({ sentiment: 'none' }, at),
      noScoreWhy({ sentiment: 'alphavantage', avNote: 'x', avAt: '2026-11-26T04:00:00.000Z' }, at),
      noScoreWhy({ sentiment: 'alphavantage' }, at),
    ]
    expect(new Set(all).size).toBe(4)
  })
})
