// Claude's read of each article: the word for a lean, where a read puts a dot, and which read wins when the
// last days' scores files overlap. Plain code only: no network, no browser storage.
import { describe, expect, it } from 'vitest'
import { nextTap, nearDots, leanLabel, leanPoints, marketless, placeOf, sideless, unclear, type Article, type Outlet, type Read } from './core'
import { readsFor } from './data'

const o = (id: string, name: string, lean: number | null): Outlet => ({
  id, name, url: `https://${id}.example`, feed: `https://${id}.example/rss`, via: 'rss', country: 'US', region: 'US', desk: 'general',
  lean, rater: 'Media Bias/Fact Check', raterLabel: 'Test rating', raterUrl: null, raterUpdated: null, factual: 'High', questionable: false, checked: '2026-12-01',
})
const OUTLETS = new Map([o('left', 'Left Daily', -0.6), o('centre', 'Centre Wire', 0), o('right', 'Right Post', 0.6), o('blog', 'Unrated Blog', null)].map((x) => [x.id, x]))
const U = (outlet: string, n: number) => `https://${outlet}.example/${n}`
const art = (outlet: string, n: number): Article => ({ outlet, url: U(outlet, n), time: '2026-12-16T01:00:00Z', headline: `Headline ${n}` })
const read = (lean: number, p: Partial<Read> = {}): Read => ({ outlet: 'x', basis: 'page', lean, leanWhy: 'why', sentiment: null, sentimentWhy: null, scored: '2026-12-16T01:00:00Z', ...p })

describe('leanLabel: the word for one article', () => {
  it('is Centre within 0.15 of the middle, both sides, including 0 and -0', () => {
    for (const x of [0, -0, 0.14, -0.14, 0.1499, -0.1499]) expect(leanLabel(x)).toBe('Centre')
  })
  it('starts "Lean" at 0.15 and keeps it up to 0.49', () => {
    expect(leanLabel(0.15)).toBe('Lean right')
    expect(leanLabel(-0.15)).toBe('Lean left')
    expect(leanLabel(0.49)).toBe('Lean right')
    expect(leanLabel(-0.49)).toBe('Lean left')
  })
  it('is plain Left or Right from 0.5 to 0.84', () => {
    expect(leanLabel(0.5)).toBe('Right')
    expect(leanLabel(-0.5)).toBe('Left')
    expect(leanLabel(0.84)).toBe('Right')
    expect(leanLabel(-0.84)).toBe('Left')
  })
  it('is Far left or Far right from 0.85 to 1', () => {
    expect(leanLabel(0.85)).toBe('Far right')
    expect(leanLabel(-0.85)).toBe('Far left')
    expect(leanLabel(1)).toBe('Far right')
    expect(leanLabel(-1)).toBe('Far left')
  })
})

describe('leanPoints: where each article’s dot goes', () => {
  it('a read article stands between its own read and its outlet’s rating: three quarters the article for a full page', () => {
    const reads = new Map([[U('right', 1), read(-0.2)]])
    const { points, unrated } = leanPoints({ articles: [art('right', 1)] }, OUTLETS, reads)
    expect(points).toHaveLength(1)
    expect(points[0]).toMatchObject({ key: U('right', 1), value: 0, read: reads.get(U('right', 1)), hollow: false }) // 0.75 × −0.2 + 0.25 × 0.6
    expect(points[0].outlet.id).toBe('right')
    expect(unrated).toEqual([])
  })

  it('an article not read yet sits at its outlet’s rating, keyed by the outlet, with no read', () => {
    const { points } = leanPoints({ articles: [art('left', 1)] }, OUTLETS, new Map())
    expect(points).toHaveLength(1)
    expect(points[0]).toMatchObject({ key: 'left', value: -0.6, read: null })
  })

  it('an unread article from an unrated outlet is a chip entry, not a dot', () => {
    const { points, unrated } = leanPoints({ articles: [art('blog', 1)] }, OUTLETS, new Map())
    expect(points).toEqual([])
    expect(unrated.map((u) => u.id)).toEqual(['blog'])
  })

  it('a read article from an unrated outlet gets a dot and is not in the chip', () => {
    const { points, unrated } = leanPoints({ articles: [art('blog', 1)] }, OUTLETS, new Map([[U('blog', 1), read(0.7)]]))
    expect(points.map((p) => [p.key, p.value])).toEqual([[U('blog', 1), 0.7]])
    expect(unrated).toEqual([])
  })

  it('one outlet, one article read and one not: two dots (the read one first, then the outlet’s usual position)', () => {
    const { points } = leanPoints({ articles: [art('left', 1), art('left', 2)] }, OUTLETS, new Map([[U('left', 2), read(0.3)]]))
    expect(points.map((p) => [p.key, p.value, p.read !== null])).toEqual([[U('left', 2), 0.08, true], ['left', -0.6, false]])
  })

  it('one outlet, two articles read: two dots; two not read: one dot', () => {
    const both = leanPoints({ articles: [art('left', 1), art('left', 2)] }, OUTLETS, new Map([[U('left', 1), read(-0.1)], [U('left', 2), read(0.1)]]))
    expect(both.points.map((p) => p.value)).toEqual([-0.23, -0.08])
    expect(leanPoints({ articles: [art('left', 1), art('left', 2)] }, OUTLETS, new Map()).points).toHaveLength(1)
  })

  it('reads for articles that are not in this story are ignored', () => {
    const { points } = leanPoints({ articles: [art('centre', 1)] }, OUTLETS, new Map([[U('centre', 99), read(1)]]))
    expect(points.map((p) => [p.key, p.value])).toEqual([['centre', 0]])
  })

  it('an article from an outlet that is not in the list has no dot and no chip entry', () => {
    const { points, unrated } = leanPoints({ articles: [art('stranger', 1)] }, OUTLETS, new Map([[U('stranger', 1), read(0.4)]]))
    expect(points).toEqual([])
    expect(unrated).toEqual([])
  })
})

describe('placeOf: the article mixed with its outlet', () => {
  const right = OUTLETS.get('right')!
  it('the more Claude read, the more the article counts', () => {
    const at = (basis: Read['basis']) => placeOf(read(-0.4, { basis }), right)
    expect([at('page'), at('opening'), at('text'), at('headline')]).toEqual([-0.15, -0.1, 0.05, 0.25])
  })
  it('no clear lean in a headline or description: the outlet’s usual position; an even article that was read stays near the centre', () => {
    expect(placeOf(read(0, { basis: 'page' }), right)).toBe(0.15)
    expect(placeOf(read(0, { basis: 'opening' }), right)).toBe(0.18)
    for (const basis of ['text', 'headline'] as const) {
      for (const l of [0, 0.09, -0.09]) expect(placeOf(read(l, { basis }), right)).toBe(0.6)
      expect(unclear(read(0.1, { basis }))).toBe(false)
    }
    expect(unclear(read(0, { basis: 'opening' }))).toBe(false)
    expect(unclear(read(0, { basis: 'headline', political: false }))).toBe(false)
  })
  it('two outlets with the same words apart: left and right mirror each other exactly', () => {
    for (const basis of ['page', 'opening', 'text', 'headline'] as const)
      for (const l of [0.05, 0.3, 0.77]) expect(placeOf(read(-l, { basis }), OUTLETS.get('left'))).toBeCloseTo(-placeOf(read(l, { basis }), right), 10)
  })
  it('an unrated or unknown outlet: the article alone decides', () => {
    expect(placeOf(read(0.4, { basis: 'headline' }), OUTLETS.get('blog'))).toBe(0.4)
    expect(placeOf(read(0.4), undefined)).toBe(0.4)
  })
  it('never leaves the scale', () => {
    for (const l of [-1, 1]) expect(Math.abs(placeOf(read(l), { lean: l }))).toBe(1)
  })
})

describe('nothing to place is not the same as centre', () => {
  const zero = { words: 0, voices: null, missing: null, helps: 0 }
  it('a flood report stands hollow in the middle, whoever published it', () => {
    const r = read(0, { political: false, leanParts: zero })
    expect(sideless(r)).toBe(true)
    const { points } = leanPoints({ articles: [art('right', 1)] }, OUTLETS, new Map([[U('right', 1), r]]))
    expect(points[0]).toMatchObject({ value: 0, hollow: true })
  })
  it('an even-handed political report is a solid dot', () => {
    expect(sideless(read(0, { political: true, leanParts: zero }))).toBe(false)
  })
  it('older reads: 0 with every part 0 meant "no side"; without parts it is not known, so solid', () => {
    expect(sideless(read(0, { leanParts: zero }))).toBe(true)
    expect(sideless(read(0, { leanParts: { ...zero, helps: 0.02 } }))).toBe(false)
    expect(sideless(read(0))).toBe(false)
  })
  it('the same for market news', () => {
    const flat = { facts: 0, numbers: null, tone: 0, outlook: 0 }
    expect(marketless(read(0, { sentiment: 0, market: false, sentimentParts: flat }))).toBe(true)
    expect(marketless(read(0, { sentiment: 0, market: true, sentimentParts: flat }))).toBe(false)
    expect(marketless(read(0, { sentiment: 0, sentimentParts: flat }))).toBe(true)
    expect(marketless(read(0, { sentiment: 0 }))).toBe(false)
  })
})

describe('readsFor: the last days’ scores files, by article address', () => {
  const stories = [{ articles: [art('left', 1), art('right', 2)] }, { articles: [art('centre', 3)] }]

  it('the newest "scored" wins whatever order the files come in', () => {
    const older = { [U('left', 1)]: read(-0.8, { scored: '2026-12-14T23:00:00Z' }) }
    const newer = { [U('left', 1)]: read(-0.2, { scored: '2026-12-16T01:00:00Z' }) }
    expect(readsFor([older, newer], stories).get(U('left', 1))?.lean).toBe(-0.2)
    expect(readsFor([newer, older], stories).get(U('left', 1))?.lean).toBe(-0.2)
    // three files, newest in the middle
    const mid = { [U('left', 1)]: read(0.5, { scored: '2026-12-15T12:00:00Z' }) }
    expect(readsFor([older, newer, mid], stories).get(U('left', 1))?.lean).toBe(-0.2)
  })

  it('keeps the reads of different articles from different files', () => {
    const r = readsFor([{ [U('left', 1)]: read(-0.5) }, { [U('right', 2)]: read(0.5) }, { [U('centre', 3)]: read(0) }], stories)
    expect([...r.keys()].sort()).toEqual([U('centre', 3), U('left', 1), U('right', 2)].sort())
  })

  it('drops reads of articles that are no longer in the news', () => {
    const r = readsFor([{ [U('left', 1)]: read(-0.5), [U('left', 77)]: read(0.5), 'https://gone.example/x': read(0) }], stories)
    expect([...r.keys()]).toEqual([U('left', 1)])
    expect(readsFor([{ [U('left', 1)]: read(-0.5) }], []).size).toBe(0)
  })

  it('skips junk entries: null, strings, numbers, a missing or non-number lean, NaN, Infinity', () => {
    const junk = {
      [U('left', 1)]: null,
      [U('right', 2)]: 'nope',
      [U('centre', 3)]: 7,
    } as unknown as Record<string, Read>
    expect(readsFor([junk], stories).size).toBe(0)
    const badLean = {
      [U('left', 1)]: { ...read(0), lean: '0.5' },
      [U('right', 2)]: { ...read(0), lean: Number.NaN },
      [U('centre', 3)]: { ...read(0), lean: Number.POSITIVE_INFINITY },
    } as unknown as Record<string, Read>
    expect(readsFor([badLean], stories).size).toBe(0)
    const noLean = { [U('left', 1)]: { outlet: 'x', basis: 'page', scored: '2026-12-16T00:00:00Z' } } as unknown as Record<string, Read>
    expect(readsFor([noLean], stories).size).toBe(0)
  })

  it('a junk entry in a newer file does not displace a good read from an older one', () => {
    const good = { [U('left', 1)]: read(-0.4, { scored: '2026-12-14T00:00:00Z' }) }
    const junk = { [U('left', 1)]: { ...read(0), lean: Number.NaN, scored: '2026-12-16T00:00:00Z' } } as Record<string, Read>
    expect(readsFor([good, junk], stories).get(U('left', 1))?.lean).toBe(-0.4)
    expect(readsFor([junk, good], stories).get(U('left', 1))?.lean).toBe(-0.4)
  })

  it('a good entry still counts when other entries in the same file are junk', () => {
    const f = { [U('left', 1)]: null, [U('right', 2)]: read(0.5) } as unknown as Record<string, Read>
    expect([...readsFor([f], stories).keys()]).toEqual([U('right', 2)])
  })

  it('skips null and undefined files (a day with no scores file yet), and an empty list', () => {
    const r = readsFor([null, undefined, { [U('left', 1)]: read(-0.5) }, null], stories)
    expect([...r.keys()]).toEqual([U('left', 1)])
    expect(readsFor([null, undefined], stories).size).toBe(0)
    expect(readsFor([], stories).size).toBe(0)
  })

  it('a lean of 0 and the ends of the scale are real reads, not junk', () => {
    const r = readsFor([{ [U('left', 1)]: read(0), [U('right', 2)]: read(1), [U('centre', 3)]: read(-1) }], stories)
    expect(r.size).toBe(3)
    expect(r.get(U('left', 1))?.lean).toBe(0)
  })
})

describe('tapping dots that cover each other', () => {
  const dots = [{ key: 'a', value: 0 }, { key: 'b', value: 0.05 }, { key: 'c', value: -0.1 }, { key: 'far', value: 0.6 }]

  it('finds the dots under the same finger, left to right after the one tapped', () => {
    expect(nearDots(dots, 'a')).toEqual(['a', 'c', 'b'])
    expect(nearDots(dots, 'far')).toEqual(['far'])
    expect(nearDots(dots, 'gone')).toEqual([])
  })

  it('tapping the same spot again steps through every one, then lets go', () => {
    const seen: (string | null)[] = []
    let t: ReturnType<typeof nextTap> = null
    for (let i = 0; i < 5; i++) {
      t = nextTap(dots, t, 'a')
      seen.push(t?.at ?? null)
    }
    expect(seen).toEqual(['a', 'c', 'b', null, 'a'])
  })

  it('a second tap that lands on the raised dot still moves on, in the same order', () => {
    const second = nextTap(dots, { anchor: 'a', at: 'a' }, 'a')
    expect(second).toEqual({ anchor: 'a', at: 'c' })
    expect(nextTap(dots, second, 'c')).toEqual({ anchor: 'a', at: 'b' })
  })

  it('a dot on its own turns on and off, and tapping another spot starts there', () => {
    const on = nextTap(dots, null, 'far')
    expect(on).toEqual({ anchor: 'far', at: 'far' })
    expect(nextTap(dots, on, 'far')).toBeNull()
    expect(nextTap(dots, on, 'b')).toEqual({ anchor: 'b', at: 'b' })
  })
})
