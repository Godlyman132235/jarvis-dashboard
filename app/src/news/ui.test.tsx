// The two news bars as first render (no browser, no clicks): every dot is a real button that names its
// source in its label, and the caption under the bar says who scored it. No network, no browser storage.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { LeanBar, SentimentBar } from './ui'
import type { Article, Outlet } from './core'

// The two data hooks use useSyncExternalStore with no server snapshot (the app only ever renders in a
// browser), so a server render of them throws. Stand them in with empty state; everything else is real.
const perUrl = vi.hoisted(() => ({ map: new Map<string, { score: number; outlet: string; written: string }>() }))
vi.mock('./data', async (orig) => ({ ...(await orig<typeof import('./data')>()), useNewsMeta: () => null, useClaudeByUrl: () => perUrl.map }))
beforeEach(() => perUrl.map.clear())

const o = (id: string, name: string, lean: number | null = null, p: Partial<Outlet> = {}): Outlet => ({
  id, name, url: `https://${id}.example`, feed: `https://${id}.example/rss`, via: 'rss', country: 'US', region: 'US', desk: 'finance',
  lean, rater: 'Media Bias/Fact Check', raterLabel: 'Test rating', raterUrl: null, raterUpdated: null, factual: 'High', questionable: false, checked: '2026-11-26', ...p,
})
const OUTLETS = new Map([o('reuters', 'Reuters Wire', 0), o('bloomberg', 'Bloomberg Desk', -0.33), o('wsj', 'WSJ Markets', 0.33)].map((x) => [x.id, x]))
const art = (outlet: string, n: number, p: Partial<Article> = {}): Article => ({ outlet, url: `https://${outlet}.example/${n}`, time: '2026-11-26T01:00:00Z', headline: `Headline ${n}`, ...p })
const av = (outlet: string, n: number, sentiment: number, label?: string): Article => art(outlet, n, { sentiment, sentimentLabel: label ?? null, sentimentBy: 'alphavantage' })

/** renderToStaticMarkup escapes quotes and ampersands; undo that so the tests read like the screen. */
const decode = (s: string) => s.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
/** The <button> opening tags of a render, with their aria-label / title / aria-pressed. */
function buttons(html: string) {
  return [...html.matchAll(/<button\b([^>]*)>/g)].map((m) => {
    const attrs = m[1]
    const get = (name: string) => {
      const r = new RegExp(`\\s${name}="([^"]*)"`).exec(` ${attrs}`)
      return r ? decode(r[1]) : null
    }
    return { label: get('aria-label'), title: get('title'), pressed: get('aria-pressed'), type: get('type') }
  })
}
const text = (html: string) => decode(html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')).trim()

describe('SentimentBar: Alpha Vantage scores', () => {
  const story = { articles: [av('reuters', 1, 0.25), av('bloomberg', 2, -0.4, 'Bearish')] }
  const html = renderToStaticMarkup(<SentimentBar story={story} outlets={OUTLETS} />)
  const dots = buttons(html)

  it('draws one button per scored article, each a real button, labelled with its outlet and scorer', () => {
    expect(dots).toHaveLength(2)
    for (const d of dots) {
      expect(d.type).toBe('button')
      expect(d.pressed).toBe('false')
      expect(d.title).toBe(d.label)
      expect(d.label).toContain('scored by Alpha Vantage')
    }
    expect(dots[0].label).toBe('Reuters Wire: Somewhat bullish (0.25) · scored by Alpha Vantage')
    expect(dots[1].label).toBe('Bloomberg Desk: Bearish (-0.40) · scored by Alpha Vantage')
  })
  it('captions the bar with who scored it and how to read a dot', () => {
    expect(text(html)).toContain('Scored by Alpha Vantage · tap a dot for its source')
  })
  it('keeps the "Alpha Vantage" chip', () => {
    expect(html).toMatch(/<span[^>]*title="Scored by Alpha Vantage"[^>]*>Alpha Vantage<\/span>/)
    expect(html).not.toContain('No score yet')
  })
  it('falls back to the outlet id when the outlet is not in the map', () => {
    const d = buttons(renderToStaticMarkup(<SentimentBar story={{ articles: [av('mystery', 9, 0.5)] }} outlets={OUTLETS} />))
    expect(d).toHaveLength(1)
    expect(d[0].label).toBe('mystery: Bullish (0.50) · scored by Alpha Vantage')
  })
  it('Alpha Vantage wins over Claude when both are present, and the Claude dot is not added', () => {
    const d = buttons(renderToStaticMarkup(<SentimentBar story={story} outlets={OUTLETS} claude={{ score: 0.9, reason: 'ignored' }} />))
    expect(d).toHaveLength(2)
    expect(d.every((x) => x.label?.includes('scored by Alpha Vantage'))).toBe(true)
  })
  it('ignores articles whose score is not a number', () => {
    const d = buttons(renderToStaticMarkup(<SentimentBar story={{ articles: [av('reuters', 1, 0.25), art('wsj', 3, { sentiment: null, sentimentBy: 'alphavantage' })] }} outlets={OUTLETS} />))
    expect(d).toHaveLength(1)
  })
})

describe('SentimentBar: Claude’s read of the story', () => {
  const story = { articles: [art('reuters', 1), art('wsj', 2)] }
  const html = renderToStaticMarkup(<SentimentBar story={story} outlets={OUTLETS} claude={{ score: 0.4, reason: 'Earnings beat, guidance raised' }} />)
  const dots = buttons(html)

  it('draws Claude’s story dot first, then a word-check dot for each article', () => {
    expect(dots).toHaveLength(3)
    expect(dots[0].type).toBe('button')
    expect(dots[0].label).toBe("Claude's read: Bullish (0.40) · Earnings beat, guidance raised")
    expect(dots[0].title).toBe(dots[0].label)
    expect(dots[1].label).toBe('Reuters Wire: Neutral (0.00) · word check (no clear market words)')
  })
  it('says the scorers are mixed, in the chip and the caption', () => {
    expect(text(html)).toContain('Cyan = Claude’s read, grey = word check · tap a dot for its source')
    expect(html).toMatch(/<span[^>]*title="Scored by Claude \+ word check"[^>]*>Claude \+ word check<\/span>/)
    expect(html).not.toContain('No score yet')
  })
  it('leaves out the reason when there is none', () => {
    const d = buttons(renderToStaticMarkup(<SentimentBar story={story} outlets={OUTLETS} claude={{ score: -0.5 }} />))
    expect(d[0].label).toBe("Claude's read: Bearish (-0.50)")
  })
})

describe('SentimentBar: Claude’s read of each article', () => {
  it('Claude’s per-article scores win; the article Claude skipped gets a word check; no story-level dot', () => {
    perUrl.map.set('https://reuters.example/1', { score: 0.5, outlet: 'reuters', written: '2026-11-26T01:00:00Z' })
    perUrl.map.set('https://wsj.example/2', { score: -0.2, outlet: 'wsj', written: '2026-11-26T01:00:00Z' })
    const html = renderToStaticMarkup(<SentimentBar story={{ articles: [art('reuters', 1), art('wsj', 2), art('bloomberg', 3, { headline: 'Shares plunge after profit warning' })] }} outlets={OUTLETS} claude={{ score: 0.9, reason: 'story-level, not used' }} />)
    expect(buttons(html).map((x) => x.label)).toEqual([
      'Reuters Wire: Bullish (0.50) · Claude’s read of this article',
      'WSJ Markets: Somewhat bearish (-0.20) · Claude’s read of this article',
      expect.stringMatching(/^Bloomberg Desk: Bearish \(-0\.\d\d\) · word check \(down: .*plunge.*profit warning|^Bloomberg Desk: Bearish \(-0\.\d\d\) · word check \(down: .*profit warning.*plunge/),
    ])
  })
  it('only Claude-scored articles: plain "Scored by Claude’s read" caption', () => {
    perUrl.map.set('https://reuters.example/1', { score: 0.5, outlet: 'reuters', written: '2026-11-26T01:00:00Z' })
    const html = renderToStaticMarkup(<SentimentBar story={{ articles: [art('reuters', 1)] }} outlets={OUTLETS} />)
    expect(text(html)).toContain('Scored by Claude’s read · tap a dot for its source')
  })
})

describe('SentimentBar: no Claude, no Alpha Vantage (the word check)', () => {
  const html = renderToStaticMarkup(<SentimentBar story={{ articles: [art('reuters', 1, { headline: 'Nvidia shares surge to record high' })] }} outlets={OUTLETS} />)

  it('still draws a dot, scored by the word check, naming the words it counted', () => {
    const d = buttons(html)
    expect(d).toHaveLength(1)
    expect(d[0].label).toMatch(/^Reuters Wire: Bullish \(0\.\d\d\) · word check \(up: /)
    expect(text(html)).toContain('Scored by Word check · tap a dot for its source')
    expect(html).not.toContain('No score yet')
  })
  it('a story with no articles and no Claude read keeps the "No score yet" chip', () => {
    const h = renderToStaticMarkup(<SentimentBar story={{ articles: [] }} outlets={OUTLETS} claude={null} />)
    expect(buttons(h)).toHaveLength(0)
    expect(text(h)).toContain('No score yet')
  })
})

describe('SentimentBar: never a finance story without dots (14 Dec 2026: 71 of 76 cards had none)', () => {
  it('every story with at least one article draws at least one dot per article', () => {
    const heads = ['Joshua outpoints Fury', 'Fed holds rates steady', 'Stocks tumble on recession fears', 'Apple beats estimates', '', 'Lawmakers slam CEO after hearing']
    for (let n = 1; n <= 6; n++) {
      const articles = heads.slice(0, n).map((h, i) => art(['reuters', 'wsj', 'bloomberg'][i % 3], i, { headline: h }))
      expect(buttons(renderToStaticMarkup(<SentimentBar story={{ articles }} outlets={OUTLETS} />))).toHaveLength(n)
    }
  })
})

describe('SentimentBar: large size', () => {
  it('still draws its dots as buttons (Alpha Vantage and Claude), in the large dot size', () => {
    const a = renderToStaticMarkup(<SentimentBar size="lg" story={{ articles: [av('reuters', 1, 0.25), av('wsj', 2, 0.6)] }} outlets={OUTLETS} />)
    expect(buttons(a)).toHaveLength(2)
    expect(a).toContain('h-[9px] w-[9px]')
    expect(text(a)).toContain('Scored by Alpha Vantage · tap a dot for its source')
    const c = renderToStaticMarkup(<SentimentBar size="lg" story={{ articles: [art('reuters', 1)] }} outlets={OUTLETS} claude={{ score: -0.2, reason: 'Guidance cut' }} />)
    expect(buttons(c)[0].label).toBe("Claude's read: Somewhat bearish (-0.20) · Guidance cut")
  })
  it('small size uses the small dot', () => {
    const s = renderToStaticMarkup(<SentimentBar size="sm" story={{ articles: [av('reuters', 1, 0.25)] }} outlets={OUTLETS} />)
    expect(s).toContain('h-[7px] w-[7px]')
  })
})

describe('LeanBar (unchanged)', () => {
  const story = { articles: [art('reuters', 1), art('bloomberg', 2), art('wsj', 3), art('unrated', 4)] }
  const outlets = new Map(OUTLETS)
  outlets.set('unrated', o('unrated', 'Unrated Blog', null, { raterLabel: 'Not rated' }))
  const html = renderToStaticMarkup(<LeanBar story={story} outlets={outlets} />)
  const dots = buttons(html)

  it('draws one button per rated outlet, in left-to-right order, labelled with the rater line', () => {
    expect(dots).toHaveLength(3)
    expect(dots.map((d) => d.label?.split(':')[0])).toEqual(['Bloomberg Desk', 'Reuters Wire', 'WSJ Markets'])
    for (const d of dots) {
      expect(d.type).toBe('button')
      expect(d.title).toBe(d.label)
      expect(d.label).toContain('Media Bias/Fact Check')
    }
  })
  it('keeps the unrated chip and the caption', () => {
    expect(text(html)).toContain('Not rated 1')
    expect(text(html)).toContain('Rated by Media Bias/Fact Check · tap a dot for its rating')
  })
  it('shows "no rater" and no buttons when nobody is rated', () => {
    const h = renderToStaticMarkup(<LeanBar story={{ articles: [art('unrated', 4)] }} outlets={outlets} />)
    expect(buttons(h)).toHaveLength(0)
    expect(text(h)).toContain('Rated by no rater · tap a dot for its rating')
  })
})
