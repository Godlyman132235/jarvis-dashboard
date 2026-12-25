// The two news bars as first render (no browser, no clicks): every dot is a real button that names its
// source in its label, and the caption under the bar says who scored it. No network, no browser storage.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { LeanBar, SentimentBar } from './ui'
import type { Article, Outlet, Read } from './core'

// The data hooks use useSyncExternalStore with no server snapshot (the app only ever renders in a
// browser), so a server render of them throws. Stand them in with plain state; everything else is real.
// `reads` is Claude's read of each article by address (empty = nothing read yet).
const perUrl = vi.hoisted(() => ({ map: new Map<string, { score: number; outlet: string; written: string }>() }))
const reads = vi.hoisted(() => ({ map: new Map<string, Read>() }))
vi.mock('./data', async (orig) => ({ ...(await orig<typeof import('./data')>()), useNewsMeta: () => null, useClaudeByUrl: () => perUrl.map, useReads: () => reads.map }))
beforeEach(() => {
  perUrl.map.clear()
  reads.map.clear()
})

const o = (id: string, name: string, lean: number | null = null, p: Partial<Outlet> = {}): Outlet => ({
  id, name, url: `https://${id}.example`, feed: `https://${id}.example/rss`, via: 'rss', country: 'US', region: 'US', desk: 'finance',
  lean, rater: 'Media Bias/Fact Check', raterLabel: 'Test rating', raterUrl: null, raterUpdated: null, factual: 'High', questionable: false, checked: '2026-11-26', ...p,
})
const OUTLETS = new Map([o('reuters', 'Reuters Wire', 0), o('bloomberg', 'Bloomberg Desk', -0.33), o('wsj', 'WSJ Markets', 0.33)].map((x) => [x.id, x]))
const art = (outlet: string, n: number, p: Partial<Article> = {}): Article => ({ outlet, url: `https://${outlet}.example/${n}`, time: '2026-11-26T01:00:00Z', headline: `Headline ${n}`, ...p })
const av = (outlet: string, n: number, sentiment: number, label?: string): Article => art(outlet, n, { sentiment, sentimentLabel: label ?? null, sentimentBy: 'alphavantage' })
const url = (outlet: string, n: number) => `https://${outlet}.example/${n}`
/** Claude's read of one article, as the scores file holds it. */
const read = (lean: number, p: Partial<Read> = {}): Read => ({ outlet: 'x', basis: 'page', lean, leanWhy: 'The piece argues one side', sentiment: null, sentimentWhy: null, scored: '2026-12-16T01:00:00Z', ...p })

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
    // where the dot sits across the bar, in percent (left: 0% = far left, 100% = far right)
    const left = /left:\s*([\d.]+)%/.exec(get('style') ?? '')
    // how high the dot stands in its column, in px (0 = on the line)
    const bottom = /bottom:\s*([\d.]+)(px)?/.exec(get('style') ?? '')
    return { label: get('aria-label'), title: get('title'), pressed: get('aria-pressed'), type: get('type'), cls: get('class') ?? '', left: left ? parseFloat(left[1]) : null, bottom: bottom ? parseFloat(bottom[1]) : null }
  })
}
/** Faded dot = an outlet's usual position (article not read yet). Cyan dot = Claude's read. */
const faded = (d: { cls: string }) => d.cls.split(/\s+/).includes('opacity-45')
const cyan = (d: { cls: string }) => d.cls.split(/\s+/).includes('bg-arc-hot')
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
    expect(dots[1].label).toBe('Reuters Wire: Not read yet, and the word check found no clear market words')
  })
  it('says the scorers are mixed, in the chip and the caption', () => {
    expect(text(html)).toContain('Cyan = Claude’s read, grey = word check, hollow = nothing to score · tap a dot for its source')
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

describe('SentimentBar: Claude’s read of each article (the scores files)', () => {
  const story = { articles: [art('reuters', 1)] }

  it('uses the read’s sentiment with its reason, signed, and says what was read', () => {
    reads.map.set(url('reuters', 1), read(0, { sentiment: 0.5, sentimentWhy: 'Earnings beat, guidance raised', basis: 'text' }))
    const html = renderToStaticMarkup(<SentimentBar story={story} outlets={OUTLETS} />)
    const d = buttons(html)
    expect(d).toHaveLength(1)
    expect(d[0].label).toContain('Reuters Wire')
    expect(d[0].label).toContain('Bullish')
    expect(d[0].label).toContain('+0.50')
    expect(d[0].label).toContain('Earnings beat, guidance raised')
    expect(d[0].label).toMatch(/headline and description/)
    expect(d[0].label).not.toMatch(/word check|Alpha Vantage/)
    expect(cyan(d[0])).toBe(true)
    expect(d[0].left).toBeCloseTo(75, 5)
    expect(html).toMatch(/<span[^>]*title="Scored by Claude’s read"[^>]*>Claude’s read<\/span>/)
  })

  it('a bearish read shows a true minus sign', () => {
    reads.map.set(url('reuters', 1), read(0, { sentiment: -0.5, sentimentWhy: 'Profit warning' }))
    const d = buttons(renderToStaticMarkup(<SentimentBar story={story} outlets={OUTLETS} />))
    expect(d[0].label).toContain('Bearish')
    expect(d[0].label).toContain('(−0.50)')
    expect(d[0].left).toBeCloseTo(25, 5)
  })

  it('leaves the reason out when the read has none', () => {
    reads.map.set(url('reuters', 1), read(0, { sentiment: 0.5, sentimentWhy: null, basis: 'headline' }))
    const d = buttons(renderToStaticMarkup(<SentimentBar story={story} outlets={OUTLETS} />))
    expect(d[0].label).toContain('Bullish')
    expect(d[0].label).toMatch(/headline only/)
    expect(d[0].label).not.toContain('null')
  })

  it('wins over the older per-summary score for the same article', () => {
    perUrl.map.set(url('reuters', 1), { score: -0.6, outlet: 'reuters', written: '2026-11-26T01:00:00Z' })
    reads.map.set(url('reuters', 1), read(0, { sentiment: 0.5, sentimentWhy: 'Earnings beat' }))
    const d = buttons(renderToStaticMarkup(<SentimentBar story={story} outlets={OUTLETS} />))
    expect(d).toHaveLength(1)
    expect(d[0].label).toContain('Bullish')
    expect(d[0].label).toContain('Earnings beat')
    expect(d[0].label).not.toContain('Claude’s read of this article')
  })

  it('a read with no sentiment (a world story’s read) falls back to the word check', () => {
    reads.map.set(url('reuters', 1), read(0.2, { sentiment: null, sentimentWhy: null }))
    const html = renderToStaticMarkup(<SentimentBar story={{ articles: [art('reuters', 1, { headline: 'Nvidia shares surge to record high' })] }} outlets={OUTLETS} />)
    const d = buttons(html)
    expect(d).toHaveLength(1)
    expect(d[0].label).toMatch(/word check/)
    expect(cyan(d[0])).toBe(false)
    expect(text(html)).toContain('Scored by Word check')
  })

  it('a read with no sentiment still gives way to the older per-summary score before the word check', () => {
    perUrl.map.set(url('reuters', 1), { score: -0.6, outlet: 'reuters', written: '2026-11-26T01:00:00Z' })
    reads.map.set(url('reuters', 1), read(0.2, { sentiment: null }))
    const d = buttons(renderToStaticMarkup(<SentimentBar story={story} outlets={OUTLETS} />))
    expect(d[0].label).toContain('Bearish')
    expect(d[0].label).toContain('Claude’s read of this article')
  })

  it('reads and the word check mix on one story, and the chip and caption say so', () => {
    reads.map.set(url('reuters', 1), read(0, { sentiment: 0.5, sentimentWhy: 'Beat' }))
    const html = renderToStaticMarkup(<SentimentBar story={{ articles: [art('reuters', 1), art('wsj', 2)] }} outlets={OUTLETS} />)
    const d = buttons(html)
    expect(d).toHaveLength(2)
    expect(d.filter(cyan)).toHaveLength(1)
    expect(text(html)).toContain('Cyan = Claude’s read, grey = word check')
    expect(html).toMatch(/<span[^>]*title="Scored by Claude \+ word check"[^>]*>Claude \+ word check<\/span>/)
  })

  it('Alpha Vantage still wins when it has scored the story: the read is not drawn', () => {
    reads.map.set(url('reuters', 1), read(0, { sentiment: 0.9, sentimentWhy: 'Should be ignored' }))
    reads.map.set(url('wsj', 2), read(0, { sentiment: -0.9, sentimentWhy: 'Also ignored' }))
    const html = renderToStaticMarkup(<SentimentBar story={{ articles: [av('reuters', 1, 0.25), art('wsj', 2)] }} outlets={OUTLETS} />)
    const d = buttons(html)
    expect(d).toHaveLength(1)
    expect(d[0].label).toBe('Reuters Wire: Somewhat bullish (0.25) · scored by Alpha Vantage')
    expect(html).not.toContain('Should be ignored')
    expect(html).not.toContain('Also ignored')
    expect(html).toMatch(/<span[^>]*title="Scored by Alpha Vantage"[^>]*>Alpha Vantage<\/span>/)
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

describe('LeanBar: nothing read yet (each outlet at its usual position)', () => {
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
  it('keeps the unrated chip and says nothing has been read yet, with the rater', () => {
    expect(text(html)).toContain('Not rated 1')
    expect(text(html)).toContain('Not read yet: faded dots are each outlet’s usual position (Media Bias/Fact Check) · tap a dot')
  })
  it('says there is nothing to show when nobody is rated and nothing is read', () => {
    const h = renderToStaticMarkup(<LeanBar story={{ articles: [art('unrated', 4)] }} outlets={outlets} />)
    expect(buttons(h)).toHaveLength(0)
    expect(text(h)).toContain('Not read yet, and no rating for this outlet')
    expect(text(h)).toContain('Not rated 1')
  })
})

describe('LeanBar: Claude’s read of each article', () => {
  const outlets = new Map(OUTLETS)
  outlets.set('fox', o('fox', 'Fox Desk', 0.6)) // a right-rated outlet
  outlets.set('unrated', o('unrated', 'Unrated Blog', null, { raterLabel: 'Not rated' }))

  it('moves a read article’s dot from its outlet’s usual position toward what the article says', () => {
    reads.map.set(url('fox', 1), read(0)) // an article from a right-rated outlet that Claude found centre
    const d = buttons(renderToStaticMarkup(<LeanBar story={{ articles: [art('fox', 1)] }} outlets={outlets} />))
    expect(d).toHaveLength(1)
    expect(d[0].left).toBeCloseTo(60, 5) // full page: 0.75 × 0 + 0.25 × 0.6 = 0.15, the 0.2 place
    expect(cyan(d[0])).toBe(true)
    expect(faded(d[0])).toBe(false)
    // the same outlet with the article not read yet: its usual position (+0.6 is 80% across), faded
    reads.map.clear()
    const u = buttons(renderToStaticMarkup(<LeanBar story={{ articles: [art('fox', 1)] }} outlets={outlets} />))
    expect(u[0].left).toBeCloseTo(80, 5)
  })

  it('a left read sits left of the middle and a right read sits right of it', () => {
    reads.map.set(url('reuters', 1), read(-0.5))
    reads.map.set(url('reuters', 2), read(0.5))
    const d = buttons(renderToStaticMarkup(<LeanBar story={{ articles: [art('reuters', 1), art('reuters', 2)] }} outlets={outlets} />))
    expect(d[0].left).toBeLessThan(50)
    expect(d[1].left).toBeGreaterThan(50)
    expect(50 - d[0].left!).toBeCloseTo(d[1].left! - 50, 5)
  })

  it('the dot’s label holds the outlet, the word, a signed number with a true minus, the reason and what was read', () => {
    reads.map.set(url('bloomberg', 1), read(-0.3, { leanWhy: 'Frames the cut as a giveaway to banks', basis: 'page' }))
    reads.map.set(url('wsj', 2), read(0.9, { leanWhy: 'Calls the policy a betrayal', basis: 'text' }))
    reads.map.set(url('reuters', 3), read(0, { leanWhy: 'Reports both statements side by side', basis: 'headline' }))
    const d = buttons(renderToStaticMarkup(<LeanBar story={{ articles: [art('bloomberg', 1), art('wsj', 2), art('reuters', 3)] }} outlets={outlets} />))
    const by = (name: string) => d.find((x) => x.label?.startsWith(`${name}:`))!.label!
    expect(by('Bloomberg Desk')).toContain('Lean left')
    expect(by('Bloomberg Desk')).toContain('article −0.30, outlet usually −0.33') // U+2212, not a hyphen
    expect(by('Bloomberg Desk')).not.toContain('-0.30')
    expect(by('Bloomberg Desk')).toContain('Frames the cut as a giveaway to banks')
    expect(by('Bloomberg Desk')).toMatch(/full article/)
    expect(by('WSJ Markets')).toContain('Right (+0.64)') // headline and description: 0.55 × 0.9 + 0.45 × 0.33
    expect(by('WSJ Markets')).toContain('article +0.90, outlet usually +0.33')
    expect(by('WSJ Markets')).toContain('Calls the policy a betrayal')
    expect(by('WSJ Markets')).toMatch(/headline and description/)
    expect(by('Reuters Wire')).toContain('Centre')
    expect(by('Reuters Wire')).toContain('(0.00)')
    expect(by('Reuters Wire')).toContain('Reports both statements side by side')
    expect(by('Reuters Wire')).toMatch(/headline only/)
    expect(by('Reuters Wire')).not.toMatch(/full article|headline and description/)
    for (const x of d) expect(x.title).toBe(x.label)
  })

  it('an article not read yet is faded and says the dot is the outlet’s usual position', () => {
    const d = buttons(renderToStaticMarkup(<LeanBar story={{ articles: [art('wsj', 1)] }} outlets={outlets} />))
    expect(d).toHaveLength(1)
    expect(faded(d[0])).toBe(true)
    expect(cyan(d[0])).toBe(false)
    expect(d[0].label).toMatch(/not read yet/)
    expect(d[0].label).toMatch(/usual position/)
    expect(d[0].label).toContain('WSJ Markets')
  })

  it('a story with some read and some not shows both kinds of dot', () => {
    reads.map.set(url('reuters', 1), read(0.5))
    const d = buttons(renderToStaticMarkup(<LeanBar story={{ articles: [art('reuters', 1), art('wsj', 2)] }} outlets={outlets} />))
    expect(d).toHaveLength(2)
    const readDot = d.find((x) => x.label?.startsWith('Reuters Wire'))!
    const waitDot = d.find((x) => x.label?.startsWith('WSJ Markets'))!
    expect(cyan(readDot) && !faded(readDot)).toBe(true)
    expect(readDot.left).toBeCloseTo(70, 5) // 0.75 × 0.5 = 0.38
    expect(faded(waitDot) && !cyan(waitDot)).toBe(true)
    expect(waitDot.left).toBeCloseTo(65, 5) // WSJ's usual +0.33: the nearest of the 21 even places (13 of 20), 65%
    expect(readDot.label).not.toMatch(/usual position/)
  })

  it('two articles from one outlet, one read and one not, give two dots', () => {
    reads.map.set(url('wsj', 1), read(-0.5))
    const d = buttons(renderToStaticMarkup(<LeanBar story={{ articles: [art('wsj', 1), art('wsj', 2)] }} outlets={outlets} />))
    expect(d).toHaveLength(2)
    expect(d.filter(cyan)).toHaveLength(1)
    expect(d.filter(faded)).toHaveLength(1)
    expect(d.find(cyan)!.left).toBeCloseTo(35, 5) // 0.75 × −0.5 + 0.25 × 0.33 = −0.29
    expect(d.find(faded)!.left).toBeCloseTo(65, 5) // WSJ's usual +0.33 on the nearest of the 21 places
  })

  it('two articles from one outlet, both not read, are still one dot at the outlet’s usual position', () => {
    expect(buttons(renderToStaticMarkup(<LeanBar story={{ articles: [art('wsj', 1), art('wsj', 2)] }} outlets={outlets} />))).toHaveLength(1)
  })

  it('an unrated outlet’s read article gets a dot and leaves the "Not rated" chip', () => {
    reads.map.set(url('unrated', 4), read(-0.5))
    const html = renderToStaticMarkup(<LeanBar story={{ articles: [art('unrated', 4)] }} outlets={outlets} />)
    const d = buttons(html)
    expect(d).toHaveLength(1)
    expect(d[0].label).toContain('Unrated Blog')
    expect(d[0].left).toBeCloseTo(25, 5)
    expect(cyan(d[0])).toBe(true)
    expect(text(html)).not.toContain('Not rated')
  })

  it('an unrated outlet with an unread article still goes in the chip, even when another of its articles is read', () => {
    reads.map.set(url('unrated', 4), read(-0.5))
    const html = renderToStaticMarkup(<LeanBar story={{ articles: [art('unrated', 4), art('unrated', 5)] }} outlets={outlets} />)
    expect(buttons(html)).toHaveLength(1)
    expect(text(html)).toContain('Not rated 1')
  })

  it('an article with no political side is an empty dot in the middle, and the caption says what that means', () => {
    reads.map.set(url('fox', 1), read(0, { political: false, leanWhy: 'Flood report' }))
    const html = renderToStaticMarkup(<LeanBar story={{ articles: [art('fox', 1)] }} outlets={outlets} />)
    const d = buttons(html)
    expect(d[0].left).toBeCloseTo(50, 5)
    expect(cyan(d[0])).toBe(false)
    expect(d[0].label).toMatch(/^Fox Desk: No political side · Flood report/)
    expect(text(html)).toContain('hollow = no political side')
  })

  describe('the caption', () => {
    it('all read: says every dot is Claude’s read', () => {
      reads.map.set(url('reuters', 1), read(0))
      reads.map.set(url('wsj', 2), read(0.5))
      const t = text(renderToStaticMarkup(<LeanBar story={{ articles: [art('reuters', 1), art('wsj', 2)] }} outlets={outlets} />))
      expect(t).toContain('Claude’s read of each article')
      expect(t).not.toMatch(/faded/)
      expect(t).not.toMatch(/Not read yet/)
    })
    it('some read: explains cyan against faded', () => {
      reads.map.set(url('reuters', 1), read(0))
      const t = text(renderToStaticMarkup(<LeanBar story={{ articles: [art('reuters', 1), art('wsj', 2)] }} outlets={outlets} />))
      expect(t).toMatch(/Cyan/)
      expect(t).toMatch(/Claude’s read of the article/)
      expect(t).toMatch(/faded/)
      expect(t).toMatch(/usual position/)
      expect(t).not.toContain('Claude’s read of each article')
    })
    it('none read: says not read yet and names the rater', () => {
      const t = text(renderToStaticMarkup(<LeanBar story={{ articles: [art('reuters', 1), art('wsj', 2)] }} outlets={outlets} />))
      expect(t).toContain('Not read yet')
      expect(t).toMatch(/usual position/)
      expect(t).toContain('Media Bias/Fact Check')
      expect(t).not.toMatch(/Cyan/)
    })
  })
})

describe('dots line up', () => {
  const frameHeight = (html: string) => parseFloat(/height:\s*([\d.]+)px/.exec(html)!.at(1)!)
  const reads5 = () => {
    for (let n = 1; n <= 5; n++) reads.map.set(url('reuters', n), read(0, { sentiment: 0 }))
    return { articles: [1, 2, 3, 4, 5].map((n) => art('reuters', n)) }
  }

  it.each(['sm', 'lg'] as const)('LeanBar, %s: five articles all read at 0 stand in one straight column, evenly spaced', (size) => {
    for (let n = 1; n <= 5; n++) reads.map.set(url('reuters', n), read(0))
    const html = renderToStaticMarkup(<LeanBar size={size} story={{ articles: [1, 2, 3, 4, 5].map((n) => art('reuters', n)) }} outlets={OUTLETS} />)
    const d = buttons(html)
    expect(d).toHaveLength(5)
    expect(new Set(d.map((x) => x.left))).toEqual(new Set([50]))
    const bottoms = d.map((x) => x.bottom!).sort((a, b) => a - b)
    expect(new Set(bottoms).size).toBe(5)
    const gaps = bottoms.slice(1).map((b, i) => b - bottoms[i])
    expect(new Set(gaps).size).toBe(1)
    const step = size === 'lg' ? 10 : 8
    expect(bottoms).toEqual([0, 1, 2, 3, 4].map((i) => i * step))
    const tallest = Math.max(...bottoms)
    expect(frameHeight(html)).toBeGreaterThanOrEqual(tallest + (size === 'lg' ? 9 : 7))
  })

  it.each(['sm', 'lg'] as const)('SentimentBar, %s: five articles all scored 0 stand in one straight column, inside the frame', (size) => {
    const story = reads5()
    const html = renderToStaticMarkup(<SentimentBar size={size} story={story} outlets={OUTLETS} />)
    const d = buttons(html)
    expect(d).toHaveLength(5)
    expect(new Set(d.map((x) => x.left))).toEqual(new Set([50]))
    const bottoms = d.map((x) => x.bottom!).sort((a, b) => a - b)
    expect(new Set(bottoms).size).toBe(5)
    expect(frameHeight(html)).toBeGreaterThanOrEqual(Math.max(...bottoms) + (size === 'lg' ? 9 : 7))
  })

  it('two reads at 0.2 and 0.22 share the same left (both round to one place)', () => {
    reads.map.set(url('reuters', 1), read(0.2))
    reads.map.set(url('reuters', 2), read(0.22))
    const d = buttons(renderToStaticMarkup(<LeanBar story={{ articles: [art('reuters', 1), art('reuters', 2)] }} outlets={OUTLETS} />))
    expect(d).toHaveLength(2)
    expect(d[0].left).toBe(d[1].left)
    expect(d[0].left).toBeCloseTo(60, 5)
  })
})
