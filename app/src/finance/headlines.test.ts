// Which news stories belong on a company page, and the average news tone for it.
//
// Tests marked `it.fails` document a REAL BUG in headlines.ts: they pass today because the code is wrong,
// and will start failing (telling you to drop the `.fails`) the day the code is fixed.
import { describe, expect, it } from 'vitest'
import { newsTone, shortName, storiesFor } from './headlines'
import type { Article, Story } from '../news/core'

// ---------- helpers ----------
const art = (headline: string, o: Partial<Article> = {}): Article => ({
  outlet: 'o', url: `https://example.test/${encodeURIComponent(headline)}`, time: '2026-12-01T00:00:00Z', headline, ...o,
})
const story = (id: string, last: string, o: Partial<Story> = {}): Story => ({
  id, title: id, section: 'finance', regions: ['US'], topic: 'other', articles: [art(`headline ${id}`)], badges: [], tickers: [], first: last, last, score: 0, ...o,
})
/** a story whose headlines are given, no ticker */
const said = (id: string, last: string, ...headlines: string[]): Story => story(id, last, { articles: headlines.map((h) => art(h)) })
/** an Alpha Vantage scored article */
const av = (sentiment: number | null | undefined, o: Partial<Article> = {}): Article => art('scored', { sentiment, sentimentBy: 'alphavantage', ...o })
/** a story whose articles carry these Alpha Vantage scores */
const scored = (id: string, last: string, ...scores: number[]): Story => story(id, last, { articles: scores.map((s) => av(s)) })
const idsOf = (xs: Story[]) => xs.map((s) => s.id)

const NOW = new Date('2026-12-10T00:00:00Z')

describe('shortName', () => {
  it.each([
    ['Apple Inc.', 'Apple'],
    ['Apple Inc', 'Apple'],
    ['Tesla, Inc.', 'Tesla'],
    ['Apple, Inc', 'Apple'],
    ['Apple Incorporated', 'Apple'],
    ['Microsoft Corporation', 'Microsoft'],
    ['Lockheed Martin Corporation', 'Lockheed Martin'],
    ['Intel Corp.', 'Intel'],
    ['Acme Co.', 'Acme'],
    ['Acme Co', 'Acme'],
    ['Woolworths Group Ltd', 'Woolworths'],
    ['BHP Group Limited', 'BHP'], // two suffixes: Limited, then Group
    ['Foo Holdings Ltd', 'Foo'],
    ['Rio Tinto plc', 'Rio Tinto'],
    ['ACME INC', 'ACME'], // suffix match ignores case
    ['Palantir Technologies', 'Palantir'],
    ['Anduril Industries', 'Anduril'],
    ['Scale AI', 'Scale AI'], // kept: "Scale" alone would match any headline starting with it
  ])('%s -> %s', (input, expected) => {
    expect(shortName(input)).toBe(expected)
  })

  it('removes a bracketed note in the middle of the name', () => {
    expect(shortName('Foo (formerly Bar) Ltd')).toBe('Foo')
    expect(shortName('Foo (private)')).toBe('Foo')
  })

  it('leaves names without a suffix alone, and only strips a suffix at the end', () => {
    expect(shortName('Anduril Dynamics')).toBe('Anduril Dynamics')
    expect(shortName('Anthropic')).toBe('Anthropic')
    expect(shortName('Group Of Seven Ltd')).toBe('Group Of Seven')
    expect(shortName('Holdings')).toBe('Holdings') // a suffix needs a word before it
    expect(shortName('xAI')).toBe('xAI') // "ai" only strips as a separate word
    expect(shortName('Character.AI')).toBe('Character.AI')
    expect(shortName('')).toBe('')
  })

  // The bracket is replaced by a space, which leaves a trailing space, and the suffix patterns are
  // anchored with `$` so they no longer match. headlines.ts:11-13.
  it('fixed: a bracketed note AFTER the suffix blocks the suffix strip ("Alphabet Inc. (Class A)" should be "Alphabet")', () => {
    expect(shortName('Alphabet Inc. (Class A)')).toBe('Alphabet') // actual: "Alphabet Inc."
  })
  it('fixed: "Foo Ltd (ASX: FOO)" should be "Foo"', () => {
    expect(shortName('Foo Ltd (ASX: FOO)')).toBe('Foo') // actual: "Foo Ltd"
  })
  it('fixed: trailing space blocks the suffix strip ("  Apple Inc.  " should be "Apple")', () => {
    expect(shortName('  Apple Inc.  ')).toBe('Apple') // actual: "Apple Inc."
  })

  it('legal endings go first, then one descriptive word', () => {
    expect(shortName('Palantir Technologies Inc.')).toBe('Palantir')
    expect(shortName('Shield AI Inc')).toBe('Shield AI')
    expect(shortName('Foo Holdings Ltd')).toBe('Foo')
  })
})

describe('storiesFor: by ticker', () => {
  const a = story('a', '2026-12-08T00:00:00Z', { tickers: ['NVDA'] })
  const b = story('b', '2026-12-09T00:00:00Z', { tickers: ['NVDA'] })
  const c = story('c', '2026-12-10T00:00:00Z', { tickers: ['AAPL'] })
  const d = story('d', '2026-12-01T00:00:00Z', { tickers: ['NVDA', 'AMD'] })
  const e = story('e', '2026-12-05T00:00:00Z', { tickers: [] })
  const input = [a, c, d, e, b]

  it('returns only the stories tagged with the ticker, newest first', () => {
    expect(idsOf(storiesFor(input, { ticker: 'NVDA' }))).toEqual(['b', 'a', 'd'])
  })

  it('a story tagged with several tickers shows on each of them', () => {
    expect(idsOf(storiesFor(input, { ticker: 'AMD' }))).toEqual(['d'])
  })

  it('the ticker is upper-cased before matching', () => {
    expect(idsOf(storiesFor(input, { ticker: 'nvda' }))).toEqual(['b', 'a', 'd'])
  })

  it('respects the limit (default 8)', () => {
    expect(idsOf(storiesFor(input, { ticker: 'NVDA' }, 2))).toEqual(['b', 'a'])
    expect(idsOf(storiesFor(input, { ticker: 'NVDA' }, 1))).toEqual(['b'])
    expect(storiesFor(input, { ticker: 'NVDA' }, 0)).toEqual([])
    const many = Array.from({ length: 12 }, (_, i) => story(`s${i}`, `2026-12-${String(i + 1).padStart(2, '0')}T00:00:00Z`, { tickers: ['NVDA'] }))
    const res = storiesFor(many, { ticker: 'NVDA' })
    expect(res).toHaveLength(8)
    expect(res[0].id).toBe('s11') // newest
    expect(res[7].id).toBe('s4')
    expect(storiesFor(many, { ticker: 'NVDA' }, 50)).toHaveLength(12)
  })

  it('does not reorder or change the list it is given', () => {
    const copy = [...input]
    storiesFor(input, { ticker: 'NVDA' })
    expect(input).toEqual(copy)
  })

  it('no stories for the ticker gives an empty list', () => {
    expect(storiesFor(input, { ticker: 'TSLA' })).toEqual([])
    expect(storiesFor([], { ticker: 'NVDA' })).toEqual([])
  })

  it('a headline that names the company does not count when the story is not tagged with the ticker', () => {
    const named = said('n', '2026-12-09T00:00:00Z', 'Nvidia Corporation beats estimates')
    expect(storiesFor([named], { ticker: 'NVDA', name: 'Nvidia Corporation' })).toEqual([])
  })

  it('ticker takes precedence: when a ticker is given the name is never used', () => {
    const tagged = story('tagged', '2026-12-08T00:00:00Z', { tickers: ['AAPL'], articles: [art('Quarterly results')] })
    const named = story('named', '2026-12-09T00:00:00Z', { tickers: [], articles: [art('Anduril raises $2bn')] })
    expect(idsOf(storiesFor([tagged, named], { ticker: 'AAPL', name: 'Anduril' }))).toEqual(['tagged'])
    // with the ticker dropped, the name finds the other story instead
    expect(idsOf(storiesFor([tagged, named], { name: 'Anduril' }))).toEqual(['named'])
  })

  it('an empty or null ticker counts as no ticker, so the name is used', () => {
    const named = said('named', '2026-12-09T00:00:00Z', 'Anduril raises $2bn')
    expect(idsOf(storiesFor([named], { ticker: '', name: 'Anduril' }))).toEqual(['named'])
    expect(idsOf(storiesFor([named], { ticker: null, name: 'Anduril' }))).toEqual(['named'])
  })

  it('neither ticker nor name gives nothing', () => {
    expect(storiesFor(input, {})).toEqual([])
    expect(storiesFor(input, { ticker: null, name: null })).toEqual([])
    expect(storiesFor(input, { name: '' })).toEqual([])
  })
})

describe('storiesFor: by private-company name', () => {
  const match = (name: string, headline: string) => storiesFor([said('s', '2026-12-09T00:00:00Z', headline)], { name }).length === 1

  it('matches the name as a whole capitalised word', () => {
    expect(match('Anduril', 'Anduril raises $2bn')).toBe(true)
    expect(match('Anduril', 'Pentagon backs Anduril')).toBe(true)
    expect(match('Anduril', "Anduril's new drone")).toBe(true)
    expect(match('Anduril', 'Why Anduril, Palantir and others win')).toBe(true)
    expect(match('Anduril', 'Funding for (Anduril) rises')).toBe(true)
    expect(match('Anduril', 'Backing Anduril.')).toBe(true)
    expect(match('Anduril', 'Anduril')).toBe(true)
  })

  it('does not match inside another word or with a hyphen after it', () => {
    expect(match('Anduril', 'anduril-like startups raise money')).toBe(false)
    expect(match('Anduril', 'Andurils new drone')).toBe(false)
    expect(match('Anduril', 'Anduril-backed startup')).toBe(false)
    expect(match('Anduril', 'ReAnduril news')).toBe(false)
    expect(match('Anduril', 'Anduril2 launches')).toBe(false)
    expect(match('Anduril', '2Anduril launches')).toBe(false)
  })

  it('is case-sensitive: other casings of the headline do not match', () => {
    expect(match('Anduril', 'anduril raises $2bn')).toBe(false)
    expect(match('Anduril', 'ANDURIL RAISES $2BN')).toBe(false)
  })

  it('matches any article in the story, not only the first', () => {
    const s = said('s', '2026-12-09T00:00:00Z', 'Defence budget grows', 'Pentagon backs Anduril', 'More budget news')
    expect(idsOf(storiesFor([s], { name: 'Anduril' }))).toEqual(['s'])
  })

  it('looks at article headlines only, not the story title', () => {
    const s = story('s', '2026-12-09T00:00:00Z', { title: 'Anduril raises $2bn', articles: [art('Defence startup raises money')] })
    expect(storiesFor([s], { name: 'Anduril' })).toEqual([])
  })

  it('uses the short name: "Inc", "Ltd" and the like are dropped before matching', () => {
    const s = said('s', '2026-12-09T00:00:00Z', 'Anduril raises $2bn')
    expect(idsOf(storiesFor([s], { name: 'Anduril Inc.' }))).toEqual(['s'])
    expect(idsOf(storiesFor([s], { name: 'Anduril Ltd' }))).toEqual(['s'])
    expect(match('Mistral AI', 'Mistral AI launches model')).toBe(true) // "AI" is kept, so the headline must say it
    expect(match('Mistral AI', 'Mistral launches model')).toBe(false)
    // a name with a word the short-name rules keep must appear in full
    expect(idsOf(storiesFor([s], { name: 'Anduril Industries' }))).toEqual(['s'])
    expect(storiesFor([s], { name: 'Anduril Dynamics' })).toEqual([])
    expect(idsOf(storiesFor([said('i', '2026-12-09T00:00:00Z', 'Anduril Dynamics raises $2bn')], { name: 'Anduril Dynamics' }))).toEqual(['i'])
  })

  it('a name shorter than 3 characters never matches', () => {
    expect(match('Ab', 'Ab raises money')).toBe(false)
    expect(match('X', 'X raises money')).toBe(false)
  })

  it('a name that starts in lower case never matches (limitation: private names like xAI or iRobot are not found)', () => {
    expect(match('xAI', 'xAI raises $6bn')).toBe(false)
    expect(match('iRobot', 'iRobot cuts jobs')).toBe(false)
    expect(match('anduril', 'anduril raises $2bn')).toBe(false)
  })

  it('names with regex symbols are matched literally', () => {
    expect(match('Character.AI', 'Character.AI raises money')).toBe(true)
    expect(match('Character.AI', 'CharacterXAI raises money')).toBe(false)
    expect(match('A+B Co', 'A+B raises money')).toBe(true)
    expect(match('A+B Co', 'AAB raises money')).toBe(false)
  })

  it('works with capital letters outside A-Z', () => {
    expect(match('Éclair Labs', 'Éclair raises money')).toBe(true)
    expect(match('Éclair Labs', 'Éclairs raise money')).toBe(false)
  })

  it('returns matches newest first and respects the limit', () => {
    const list = [
      said('old', '2026-12-01T00:00:00Z', 'Anduril wins contract'),
      said('new', '2026-12-09T00:00:00Z', 'Anduril raises money'),
      said('mid', '2026-12-05T00:00:00Z', 'Anduril opens plant'),
      said('none', '2026-12-10T00:00:00Z', 'Something else'),
    ]
    expect(idsOf(storiesFor(list, { name: 'Anduril' }))).toEqual(['new', 'mid', 'old'])
    expect(idsOf(storiesFor(list, { name: 'Anduril' }, 2))).toEqual(['new', 'mid'])
  })
})

describe('newsTone', () => {
  it('returns null when there are no stories, nothing scored, or nothing recent', () => {
    expect(newsTone([], NOW)).toBeNull()
    expect(newsTone([story('x', '2026-12-09T00:00:00Z')], NOW)).toBeNull() // articles without scores
    expect(newsTone([story('x', '2026-12-09T00:00:00Z', { articles: [] })], NOW)).toBeNull()
    expect(newsTone([scored('old', '2026-10-01T00:00:00Z', 0.9)], NOW)).toBeNull()
  })

  it('a single scored story gives its own score', () => {
    expect(newsTone([scored('a', '2026-12-09T00:00:00Z', 0.4)], NOW)).toEqual({ value: 0.4, stories: 1, asOf: '2026-12-09T00:00:00Z' })
    expect(newsTone([scored('a', '2026-12-09T00:00:00Z', -0.6)], NOW)?.value).toBe(-0.6)
  })

  it('averages the articles inside a story first, then the stories: a 5-article story counts once', () => {
    const big = scored('big', '2026-12-09T00:00:00Z', 0.9, 0.9, 0.9, 0.9, 0.9)
    const small = scored('small', '2026-12-08T00:00:00Z', 0.1)
    const t = newsTone([big, small], NOW)!
    expect(t.stories).toBe(2)
    expect(t.value).toBe(0.5) // (0.9 + 0.1) / 2, not the article-weighted 0.767
  })

  it('averages unevenly scored articles inside one story', () => {
    const t = newsTone([story('a', '2026-12-09T00:00:00Z', { articles: [av(0.2), av(0.4), av(0.6)] })], NOW)!
    expect(t.value).toBe(0.4)
    expect(t.stories).toBe(1)
  })

  it('a score of exactly 0 counts (it is a number, not "missing")', () => {
    const t = newsTone([scored('a', '2026-12-09T00:00:00Z', 0), scored('b', '2026-12-08T00:00:00Z', 0.4)], NOW)!
    expect(t.stories).toBe(2)
    expect(t.value).toBe(0.2)
    expect(newsTone([scored('a', '2026-12-09T00:00:00Z', 0)], NOW)).toEqual({ value: 0, stories: 1, asOf: '2026-12-09T00:00:00Z' })
  })

  it('ignores scores that are not from Alpha Vantage', () => {
    const claude = story('c', '2026-12-09T00:00:00Z', { articles: [art('x', { sentiment: 0.9, sentimentBy: 'claude' })] })
    const none = story('n', '2026-12-09T00:00:00Z', { articles: [art('x', { sentiment: 0.9, sentimentBy: null })] })
    const unset = story('u', '2026-12-09T00:00:00Z', { articles: [art('x', { sentiment: 0.9 })] })
    expect(newsTone([claude, none, unset], NOW)).toBeNull()
    // and they do not count towards `stories` next to a real one
    const real = scored('r', '2026-12-08T00:00:00Z', -0.2)
    expect(newsTone([claude, none, unset, real], NOW)).toEqual({ value: -0.2, stories: 1, asOf: '2026-12-08T00:00:00Z' })
  })

  it('inside a mixed story only the Alpha Vantage articles are averaged', () => {
    const mixed = story('m', '2026-12-09T00:00:00Z', { articles: [av(0.2), art('x', { sentiment: 0.9, sentimentBy: 'claude' }), av(0.4)] })
    expect(newsTone([mixed], NOW)?.value).toBeCloseTo(0.3, 10)
  })

  it('ignores Alpha Vantage articles with a missing score', () => {
    expect(newsTone([story('a', '2026-12-09T00:00:00Z', { articles: [av(null), av(undefined)] })], NOW)).toBeNull()
    const t = newsTone([story('a', '2026-12-09T00:00:00Z', { articles: [av(null), av(0.4)] })], NOW)!
    expect(t.value).toBe(0.4)
  })

  describe('the time window (default 14 days)', () => {
    it('ignores stories older than the window, keeps those inside', () => {
      const t = newsTone([scored('in', '2026-12-01T00:00:00Z', 0.6), scored('out', '2026-11-20T00:00:00Z', -0.9)], NOW)!
      expect(t.stories).toBe(1)
      expect(t.value).toBe(0.6)
    })

    it('exactly `days` old is kept; one second older is dropped', () => {
      expect(newsTone([scored('edge', '2026-11-26T00:00:00Z', 0.5)], NOW)?.stories).toBe(1)
      expect(newsTone([scored('over', '2026-11-25T23:59:59Z', 0.5)], NOW)).toBeNull()
    })

    it('the `days` argument changes the window', () => {
      const list = [scored('d2', '2026-12-08T00:00:00Z', 0.2), scored('d4', '2026-12-06T00:00:00Z', 0.6)]
      expect(newsTone(list, NOW, 3)).toEqual({ value: 0.2, stories: 1, asOf: '2026-12-08T00:00:00Z' })
      expect(newsTone(list, NOW, 5)?.stories).toBe(2)
      expect(newsTone(list, NOW, 1)).toBeNull()
    })

    it('the window is measured from `now`, not from the real clock', () => {
      const list = [scored('a', '2026-03-10T00:00:00Z', 0.5)]
      expect(newsTone(list, new Date('2026-03-12T00:00:00Z'))?.stories).toBe(1)
      expect(newsTone(list, NOW)).toBeNull()
    })
  })

  it('rounds the value to 3 decimals', () => {
    const t = newsTone([scored('a', '2026-12-09T00:00:00Z', 0.1), scored('b', '2026-12-08T00:00:00Z', 0.2), scored('c', '2026-12-07T00:00:00Z', 0.2)], NOW)!
    expect(t.value).toBe(0.167)
    const neg = newsTone([scored('a', '2026-12-09T00:00:00Z', -0.1), scored('b', '2026-12-08T00:00:00Z', -0.2), scored('c', '2026-12-07T00:00:00Z', -0.2)], NOW)!
    expect(neg.value).toBe(-0.167)
  })

  it('asOf is the latest `last` among the stories that were actually counted', () => {
    const t = newsTone([
      scored('a', '2026-12-05T00:00:00Z', 0.2),
      scored('b', '2026-12-08T00:00:00Z', 0.4),
      story('unscored-newest', '2026-12-09T12:00:00Z'), // newer but has no scores: not counted
      scored('too-old', '2026-10-01T00:00:00Z', -0.9), // out of the window
    ], NOW)!
    expect(t.asOf).toBe('2026-12-08T00:00:00Z')
    expect(t.stories).toBe(2)
  })

  it('does not change the list it is given', () => {
    const list = [scored('a', '2026-12-05T00:00:00Z', 0.2), scored('b', '2026-12-08T00:00:00Z', 0.4)]
    const copy = [...list]
    newsTone(list, NOW)
    expect(list).toEqual(copy)
  })

  it('works together with storiesFor, the way the stock page uses it', () => {
    const all = [
      scored('a', '2026-12-08T00:00:00Z', 0.5),
      story('b', '2026-12-09T00:00:00Z', { tickers: ['NVDA'], articles: [av(0.3), av(0.1)] }),
      story('c', '2026-12-07T00:00:00Z', { tickers: ['NVDA'], articles: [av(0.6)] }),
      story('d', '2026-12-09T00:00:00Z', { tickers: ['AAPL'], articles: [av(-0.9)] }),
    ]
    const t = newsTone(storiesFor(all, { ticker: 'NVDA' }, 50), NOW)!
    expect(t.stories).toBe(2)
    expect(t.value).toBe(0.4) // story b averages 0.2, story c is 0.6
  })
})
