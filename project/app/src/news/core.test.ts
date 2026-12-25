// Fixtures from skill unbiased-news / finance-news-sentiment. No live calls.
import { describe, expect, it } from 'vitest'
import { badgesFor, buildStories, group, leanDots, neutralPick, parseFeed, regionsOf, sameStory, sentimentLabel, tickersIn, topicOf, type Article, type Outlet } from './core'

const o = (id: string, lean: number | null, p: Partial<Outlet> = {}): Outlet => ({
  id, name: id.toUpperCase(), url: `https://${id}.example`, feed: `https://${id}.example/rss`, via: 'rss', country: 'US', region: 'US', desk: 'general',
  lean, rater: 'Media Bias/Fact Check', raterLabel: 'x', raterUrl: null, raterUpdated: null, factual: 'High', questionable: false, checked: '2026-11-26', ...p,
})
const OUT = [o('left', -0.67), o('lc', -0.33), o('centre', 0), o('rc', 0.33), o('right', 0.67), o('unrated', null), o('quest', 0.67, { questionable: true })]
const M = new Map(OUT.map((x) => [x.id, x]))
const art = (outlet: string, headline: string, time = '2026-11-26T01:00:00Z', p: Partial<Article> = {}): Article => ({ outlet, headline, time, url: `https://${outlet}.example/${encodeURIComponent(headline)}`, ...p })

describe('feeds', () => {
  it('reads RSS with CDATA and entities, and Atom links', () => {
    const rss = `<rss><channel><item><title><![CDATA[RBA holds cash rate at 3.6% &amp; signals caution]]></title><link>https://abc.example/a</link><pubDate>Thu, 26 Nov 2026 04:51:32 +0000</pubDate><description>&lt;p&gt;The Reserve Bank…&lt;/p&gt;</description></item></channel></rss>`
    const [a] = parseFeed(rss, o('abc', -0.33))
    expect(a).toMatchObject({ headline: 'RBA holds cash rate at 3.6% & signals caution', url: 'https://abc.example/a', time: '2026-11-26T04:51:32.000Z', description: 'The Reserve Bank…', opinion: false })
    const atom = `<feed><entry><title>Opinion: why rates matter</title><link href="https://c.example/opinion/x"/><updated>2026-11-26T02:08:59Z</updated></entry></feed>`
    expect(parseFeed(atom, o('c', 0))[0]).toMatchObject({ url: 'https://c.example/opinion/x', opinion: true })
  })
  it('Google News titles lose the " - Outlet" tail', () => {
    const xml = `<rss><item><title>Fed holds rates steady as inflation cools - Reuters</title><link>https://news.google.com/x</link><pubDate>Thu, 26 Nov 2026 03:08:00 GMT</pubDate></item></rss>`
    expect(parseFeed(xml, o('reuters', 0, { via: 'google-news' }))[0].headline).toBe('Fed holds rates steady as inflation cools')
  })
})

describe('grouping', () => {
  it('three headlines on one story from different sides group together', () => {
    const arts = [
      art('left', 'Albanese government announces $5bn housing package for first-home buyers'),
      art('centre', 'Albanese unveils $5 billion first-home buyers housing package', '2026-11-26T02:00:00Z'),
      art('right', "Albanese's $5bn housing package for first-home buyers slammed by Coalition", '2026-11-26T03:00:00Z'),
    ]
    expect(group(arts)).toHaveLength(1)
  })
  it('two different stories with similar words stay apart', () => {
    expect(sameStory('Fed holds interest rates steady', 'RBA holds interest rates steady')).toBe(false)
    const arts = [art('left', 'Floods hit northern New South Wales towns'), art('right', 'Bushfires hit northern Western Australia towns')]
    expect(group(arts)).toHaveLength(2)
  })
  it('articles more than 36 hours apart do not merge', () => {
    const arts = [art('left', 'Albanese announces housing package first-home buyers'), art('right', 'Albanese announces housing package first-home buyers', '2026-11-27T20:00:00Z')]
    expect(group(arts)).toHaveLength(2)
  })
})

describe('badges', () => {
  it('Confirmed = 3+ outlets including both sides of centre', () => {
    expect(badgesFor([art('left', 'x'), art('centre', 'x'), art('right', 'x')], M).badges).toContain('Confirmed')
    expect(badgesFor([art('left', 'x'), art('lc', 'x'), art('centre', 'x')], M).badges).not.toContain('Confirmed')
  })
  it('near the centre is neither side: a slightly-right outlet cannot confirm a story for the right, nor a slightly-left one for the left', () => {
    const near = new Map([...M, ['bbc', o('bbc', 0.14)], ['cbc', o('cbc', -0.14)]])
    expect(badgesFor([art('left', 'x'), art('lc', 'x'), art('bbc', 'x')], near).badges).not.toContain('Confirmed')
    expect(badgesFor([art('right', 'x'), art('rc', 'x'), art('cbc', 'x')], near).badges).not.toContain('Confirmed')
    // and it does not hide a blind spot either way: centre outlets count toward neither 80%
    expect(badgesFor([art('left', 'x'), art('lc', 'x'), art('bbc', 'x'), art('cbc', 'x')], near).blindSide).toBeNull()
  })
  it('questionable sources and opinion pieces never count toward Confirmed', () => {
    expect(badgesFor([art('left', 'x'), art('centre', 'x'), art('quest', 'x')], M).badges).not.toContain('Confirmed')
    expect(badgesFor([art('left', 'x'), art('centre', 'x'), art('right', 'x', undefined, { opinion: true })], M).badges).not.toContain('Confirmed')
  })
  it('Single-source and Blind spot (≥80% one side, says which)', () => {
    expect(badgesFor([art('left', 'x')], M).badges).toEqual(['Single-source'])
    const b = badgesFor([art('right', 'x'), art('rc', 'x'), art('quest', 'x'), art('right', 'y'), art('centre', 'x')], M)
    // rated outlets: right, rc, quest, centre → 3 of 4 on the right = 75%: not a blind spot
    expect(b.badges).not.toContain('Blind-spot')
    const c = badgesFor([art('right', 'x'), art('rc', 'x'), art('quest', 'x'), art('unrated', 'x'), art('rc', 'z')].concat([art('right', 'q')]), new Map([...M, ['r2', o('r2', 0.33)]]))
    expect(c.badges).not.toContain('Blind-spot') // only 3 rated outlets: too small to call
    const d = badgesFor([art('right', 'x'), art('rc', 'x'), art('quest', 'x'), art('r2', 'x')], new Map([...M, ['r2', o('r2', 0.33)]]))
    expect(d).toEqual({ badges: ['Blind-spot'], blindSide: 'right' })
  })
  it('Opinion when every article is opinion', () => {
    expect(badgesFor([art('left', 'x', undefined, { opinion: true })], M).badges).toEqual(['Single-source', 'Opinion'])
  })
})

describe('the source bar', () => {
  it('an unrated outlet never lands on the bar', () => {
    const { dots, unrated } = leanDots({ articles: [art('left', 'x'), art('unrated', 'x'), art('right', 'x')] }, M)
    expect(dots.map((d) => d.outlet.id)).toEqual(['left', 'right'])
    expect(unrated.map((u) => u.id)).toEqual(['unrated'])
  })
})

describe('tags', () => {
  it('regions and topics', () => {
    expect(regionsOf('Modi meets Albanese in Delhi', [])).toEqual(['IN', 'AU'])
    expect(regionsOf('Council approves new park', ['AU', 'AU'])).toEqual(['AU'])
    expect(regionsOf('Earthquake strikes Peru', ['INTL'])).toEqual(['WORLD'])
    expect(topicOf('Magnitude 7.1 earthquake strikes off Japan')).toBe('disaster')
    expect(topicOf('High Court rules against government')).toBe('courts')
    expect(topicOf('Cricket: India beat Australia in Perth Test')).toBe('other')
  })
  it('tickers by company name or symbol, word boundaries only', () => {
    const w = [{ ticker: 'AAPL', name: 'Apple Inc.' }, { ticker: 'BHP.AX', name: 'BHP Group' }, { ticker: 'AI', name: 'C3.ai' }]
    expect(tickersIn('Apple shares rise after iPhone sales beat', w)).toEqual(['AAPL'])
    expect(tickersIn('BHP posts record iron ore output', w)).toEqual(['BHP.AX'])
    expect(tickersIn('Pineapple prices soar; AI boom continues', w)).toEqual([])
    expect(tickersIn('Nvidia shares jump', [{ ticker: 'NVDA', name: 'NVIDIA' }])).toEqual(['NVDA'])
    expect(tickersIn('New visa rules for students', [{ ticker: 'V', name: 'Visa' }])).toEqual([])
    expect(tickersIn('Albanese and Bowen on the back foot over COP flop', [{ ticker: 'COP', name: 'ConocoPhillips' }])).toEqual([])
    expect(tickersIn('Oil majors rise; ConocoPhillips (COP) up 3%', [{ ticker: 'COP', name: 'ConocoPhillips' }])).toEqual(['COP'])
  })
})

describe('sentiment bands (Alpha Vantage)', () => {
  it('labels at each band edge', () => {
    expect([-0.35, -0.2, -0.15, -0.14, 0, 0.15, 0.35].map(sentimentLabel)).toEqual(['Bearish', 'Somewhat bearish', 'Somewhat bearish', 'Neutral', 'Neutral', 'Somewhat bullish', 'Bullish']) // Alpha Vantage: −0.35 < x ≤ −0.15 somewhat bearish
  })
})

describe('ranking', () => {
  it('a holdings story ranks above macro news of equal size; old ids carry over', () => {
    const now = new Date('2026-11-26T04:00:00Z')
    const arts = [
      art('centre', 'Apple shares jump after record iPhone sales'),
      art('left', 'Apple shares jump on record iPhone sales'),
      art('centre', 'Oil prices slip as OPEC weighs output'),
      art('right', 'Oil prices slip as OPEC weighs output cut'),
    ]
    const s = buildStories({ articles: arts, outlets: OUT, watch: [{ ticker: 'AAPL', name: 'Apple Inc.' }], held: ['AAPL'], now })
    expect(s[0].tickers).toEqual(['AAPL'])
    expect(s[0].section).toBe('finance')
    const again = buildStories({ articles: arts, outlets: OUT, watch: [{ ticker: 'AAPL', name: 'Apple Inc.' }], held: ['AAPL'], now, previous: [{ ...s[0], id: 'keepme' }] })
    expect(again[0].id).toBe('keepme')
  })
})

describe('skipped items', () => {
  it('sport and celebrity stories are left out even when several outlets cover them', () => {
    const now = new Date('2026-11-26T04:00:00Z')
    const arts = ['left', 'centre', 'right'].map((x) => art(x, 'Aaron Rodgers cut from Steelers, slams head coach'))
    expect(buildStories({ articles: arts, outlets: OUT, watch: [], held: [], now })).toHaveLength(0)
  })
})

describe('neutral pick', () => {
  it('headline and description come from the most central, non-opinion, non-questionable outlet', async () => {
    const { neutralPick, clip } = await import('./core')
    const arts = [art('quest', 'Loaded headline'), art('right', 'Right headline'), art('centre', 'Opinion: centre view', undefined, { opinion: true }), art('lc', 'Plain headline')]
    expect(neutralPick(arts, M)?.headline).toBe('Plain headline')
    expect(clip('one two three four five', 12)).toBe('one two…')
  })
})

describe('China tag and state media', () => {
  it('a China, Hong Kong or Taiwan headline is tagged CN', () => {
    expect(regionsOf('Beijing hits back at new US tariffs', [])).toContain('CN')
    expect(regionsOf('Hong Kong stocks rally', [])).toContain('CN')
    expect(regionsOf('Taiwan reports Chinese jets', [])).toContain('CN')
  })

  // a bare "US" is not a US clue on purpose: the pattern ignores case, so it would match the word "us"
  it('"US tariffs" alone tags China, not the USA', () => {
    expect(regionsOf('Beijing hits back at new US tariffs', [])).toEqual(['CN'])
  })

  it('a cricket "playing XI" is not China\'s Xi', () => {
    expect(regionsOf("India name their playing XI for the Perth Test", [])).not.toContain('CN')
    expect(regionsOf('President Xi meets Albanese', [])).toContain('CN')
  })

  it('an Indian headline with no China words is not tagged CN', () => {
    expect(regionsOf('Modi meets Albanese in Delhi', [])).not.toContain('CN')
  })

  it('a story from only CN outlets with no place named is World: Chinese outlets report the whole world', () => {
    expect(regionsOf('', ['CN', 'CN'])).toEqual(['WORLD'])
  })

  it('a state-media outlet does not count toward Confirmed', () => {
    const state = o('right', 0.67, { stateMedia: 'Chinese state media' })
    const outlets = new Map([...M, ['right', state]])
    expect(badgesFor([art('left', 'x'), art('centre', 'x'), art('right', 'x')], outlets).badges).not.toContain('Confirmed')
  })

  it('the same three outlets without stateMedia are Confirmed', () => {
    const outlets = new Map([...M, ['right', o('right', 0.67)]])
    expect(badgesFor([art('left', 'x'), art('centre', 'x'), art('right', 'x')], outlets).badges).toContain('Confirmed')
  })

  it('neutralPick prefers a centre non-state outlet over a centre state-media outlet', () => {
    const outlets = new Map([...M, ['statecentre', o('statecentre', 0, { stateMedia: 'Chinese state media' })]])
    const arts = [art('statecentre', 'State headline'), art('centre', 'Plain centre headline')]
    expect(neutralPick(arts, outlets)?.headline).toBe('Plain centre headline')
  })
})
