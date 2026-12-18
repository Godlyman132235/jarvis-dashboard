import { describe, expect, it } from 'vitest'
import { mergeOutlets, outletChanges } from './outletMerge'
import type { Outlet } from './core'

const o = (id: string, checked: string, lean: number | null = 0, more: Partial<Outlet> = {}): Outlet => ({
  id, name: id, url: `https://${id}.example`, feed: `https://${id}.example/rss`, via: 'rss', country: 'AU', region: 'AU', desk: 'general',
  lean, rater: 'Media Bias/Fact Check', raterLabel: 'x', raterUrl: null, raterUpdated: null, factual: null, questionable: false, checked, ...more,
})

describe('news job: outlets in jarvis-data follow the seed when the seed re-checked them', () => {
  it('adds new seed outlets and refreshes ones checked later in the seed', () => {
    const have = [o('bbc', '2026-11-26', 0), o('fox', '2026-11-26', 0.67)]
    const seed = [o('bbc', '2026-12-18', 0.15, { extraFeeds: ['https://bbc.example/china'] }), o('fox', '2026-11-26', 0.78), o('hkfp', '2026-12-18', -0.34)]
    const c = outletChanges(have, seed)
    expect(c.missing.map((x) => x.id)).toEqual(['hkfp'])
    expect(c.refreshed.map((x) => x.id)).toEqual(['bbc'])
    const m = mergeOutlets(have, seed)
    expect(m.map((x) => x.id)).toEqual(['bbc', 'fox', 'hkfp'])
    expect(m[0].lean).toBe(0.15)
    expect(m[0].extraFeeds).toEqual(['https://bbc.example/china'])
    expect(m[1].lean).toBe(0.67) // same checked date: the jarvis-data copy stays
  })

  it('keeps an outlet edited in jarvis-data after the seed checked it', () => {
    const have = [o('abc', '2026-12-20', -0.2)]
    const seed = [o('abc', '2026-12-18', -0.28)]
    expect(outletChanges(have, seed)).toEqual({ missing: [], refreshed: [] })
    expect(mergeOutlets(have, seed)[0].lean).toBe(-0.2)
  })

  it('keeps outlets that are only in jarvis-data', () => {
    expect(mergeOutlets([o('mine', '2026-01-01')], [o('bbc', '2026-12-18')]).map((x) => x.id)).toEqual(['mine', 'bbc'])
  })
})
