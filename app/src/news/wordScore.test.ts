// The word check is plain code, so these are exact-value tests. No live calls.
import { describe, expect, it } from 'vitest'
import { sentimentLabel } from './core'
import { BEARISH, BULLISH, moveSize, wordScore } from './wordScore'

describe('bands (score -> label through sentimentLabel)', () => {
  it('one headline bullish word is +0.5 Bullish', () => {
    const r = wordScore('Nvidia shares surge')
    expect(r).toEqual({ score: 0.5, up: ['surge'], down: [] })
    expect(sentimentLabel(r.score)).toBe('Bullish')
  })
  it('one headline bearish word is -0.5 Bearish', () => {
    const r = wordScore('Oil tumbles')
    expect(r).toEqual({ score: -0.5, up: [], down: ['tumbles'] })
    expect(sentimentLabel(r.score)).toBe('Bearish')
  })
  it('one description-only bearish word is -0.33 Somewhat bearish', () => {
    const r = wordScore('Chipmaker reports results', 'Investors fear a slump ahead')
    expect(r).toEqual({ score: -0.33, up: [], down: ['slump'] })
    expect(sentimentLabel(r.score)).toBe('Somewhat bearish')
  })
  it('one description-only bullish word is +0.33 Somewhat bullish', () => {
    const r = wordScore('Chipmaker reports results', 'Shares rallied in late trading')
    expect(r).toEqual({ score: 0.33, up: ['rallied'], down: [] })
    expect(sentimentLabel(r.score)).toBe('Somewhat bullish')
  })
  it('a headline word against a description word is +-0.2, still somewhat', () => {
    const bull = wordScore('Retailer shares surge', 'Analysts see a recession ahead')
    expect(bull.score).toBe(0.2)
    expect(sentimentLabel(bull.score)).toBe('Somewhat bullish')
    const bear = wordScore('Retailer shares plunge', 'Analysts upgrade the stock')
    expect(bear.score).toBe(-0.2)
    expect(sentimentLabel(bear.score)).toBe('Somewhat bearish')
  })
  it('nearly balanced is Neutral (0.14)', () => {
    const r = wordScore('Nvidia surges as rivals slump', 'Analysts upgrade the stock')
    expect(r.score).toBe(0.14)
    expect(sentimentLabel(r.score)).toBe('Neutral')
  })
  it('headline plus description on the same side adds up (0.6)', () => {
    expect(wordScore('Stocks rally', 'Tech shares surged')).toMatchObject({ score: 0.6, up: ['rally', 'surged'] })
  })
  it('many words push toward, but never reach, +-1', () => {
    const r = wordScore('Stocks surge soar jump rally rebound climb gain boom upgrade beat')
    expect(r.score).toBeGreaterThan(0.85)
    expect(r.score).toBeLessThan(1)
    const b = wordScore('plunge tumble sink slump slide fall drop crash downgrade miss')
    expect(b.score).toBeLessThan(-0.85)
    expect(b.score).toBeGreaterThan(-1)
  })
})

describe('mixed and empty', () => {
  it('a headline with one of each is 0 but still lists both words', () => {
    expect(wordScore('Nvidia surges as rivals slump')).toEqual({ score: 0, up: ['surges'], down: ['slump'] })
  })
  it('no market words is 0 with empty lists', () => {
    expect(wordScore('Fed holds rates steady at December meeting', 'Officials met on Wednesday')).toEqual({ score: 0, up: [], down: [] })
    expect(wordScore('')).toEqual({ score: 0, up: [], down: [] })
  })
  it('never returns -0', () => {
    expect(Object.is(wordScore('x').score, 0)).toBe(true)
    expect(Object.is(wordScore('Nvidia surges as rivals slump').score, 0)).toBe(true)
  })
  it('lists are in the order found (headline first) and de-duplicated, but repeats still count', () => {
    const r = wordScore('Stocks surge, surge again, then rally', 'Shares slump')
    expect(r.up).toEqual(['surge', 'rally'])
    expect(r.down).toEqual(['slump'])
    expect(r.score).toBe(0.56) // U = 2+2+2 = 6, D = 1 -> 5 / 9
  })
})

describe('phrases beat single words', () => {
  it('"profit warning" is one bearish hit and does not also count "profit"', () => {
    expect(wordScore('Intel issues profit warning')).toEqual({ score: -0.5, up: [], down: ['profit warning'] })
  })
  it('"beats estimates" is counted once, not as "beats" plus a phrase', () => {
    expect(wordScore('Apple beats estimates')).toEqual({ score: 0.5, up: ['beats estimates'], down: [] })
  })
  it('"misses estimates" is counted once', () => {
    expect(wordScore('Nike misses estimates')).toEqual({ score: -0.5, up: [], down: ['misses estimates'] })
  })
  it('"tops forecasts" and "record high" are bullish, once each', () => {
    expect(wordScore('Retail sales top forecasts')).toEqual({ score: 0, up: [], down: [] }) // "top forecasts" is not listed, only "tops"
    expect(wordScore('Retailer tops forecasts')).toEqual({ score: 0.5, up: ['tops forecasts'], down: [] })
    expect(wordScore('S&P 500 hits record high')).toEqual({ score: 0.5, up: ['record high'], down: [] })
  })
  it('"cuts guidance", "guidance cut" and "rating cut" are bearish; "raises guidance" is bullish', () => {
    expect(wordScore('Ford cuts guidance')).toEqual({ score: -0.5, up: [], down: ['cuts guidance'] })
    expect(wordScore('Guidance cut sends shares lower')).toEqual({ score: -0.5, up: [], down: ['guidance cut'] })
    expect(wordScore('Moody’s rating cut for the bank')).toEqual({ score: -0.5, up: [], down: ['rating cut'] })
    expect(wordScore('Salesforce raises guidance')).toEqual({ score: 0.5, up: ['raises guidance'], down: [] })
  })
  it('a phrase that flips a bearish word is not double counted', () => {
    expect(wordScore('Rate-cut hopes ease fears')).toEqual({ score: 0.5, up: ['ease fears'], down: [] })
    expect(wordScore('Strong jobs data eases fears')).toEqual({ score: 0.5, up: ['eases fears'], down: [] })
    expect(wordScore('SEC drops probe into Coinbase')).toEqual({ score: 0.5, up: ['drops probe'], down: [] })
  })
})

describe('negation', () => {
  it('"did not plunge" is bullish, reported as "not plunge"', () => {
    expect(wordScore('Shares did not plunge')).toEqual({ score: 0.5, up: ['not plunge'], down: [] })
  })
  it('"fails to beat" and "failed to" are bearish', () => {
    expect(wordScore('Nvidia fails to beat')).toEqual({ score: -0.5, up: [], down: ['not beat'] })
    expect(wordScore('Tesla failed to impress and shares rally')).toMatchObject({ up: ['rally'], down: [] }) // "rally" is 5 words after "failed"
    expect(wordScore('Tesla failed to rally')).toEqual({ score: -0.5, up: [], down: ['not rally'] })
  })
  it('a phrase is flipped as a whole', () => {
    expect(wordScore('Nvidia never beats estimates')).toEqual({ score: -0.5, up: [], down: ['not beats estimates'] })
    expect(wordScore('Retailer without a profit warning')).toEqual({ score: 0.5, up: ['not profit warning'], down: [] })
  })
  it('n’t words (straight or curly apostrophe), never, no and without flip', () => {
    expect(wordScore("Stocks didn't crash")).toMatchObject({ up: ['not crash'], down: [] })
    expect(wordScore('Stocks didn’t crash')).toMatchObject({ up: ['not crash'], down: [] })
    expect(wordScore('Banks are never bankrupt')).toMatchObject({ up: ['not bankrupt'] })
    expect(wordScore('No layoffs planned')).toMatchObject({ up: ['not layoffs'], score: 0.5 })
    expect(wordScore('Market gains without a selloff')).toMatchObject({ up: ['gains', 'not selloff'], down: [] })
  })
  it('only the 3 words before a hit count', () => {
    expect(wordScore('no bank shares fell')).toMatchObject({ up: ['not fell'], down: [] }) // no(0) bank shares fell: 3 words back
    expect(wordScore('no big bank shares fell')).toMatchObject({ up: [], down: ['fell'] }) // 4 words back
  })
  it('a comma, colon or dash ends the reach of a negation', () => {
    expect(wordScore('No deal, stocks plunge')).toMatchObject({ up: [], down: ['plunge'] })
    expect(wordScore('Not everyone agrees: shares plunge')).toMatchObject({ down: ['plunge'] })
    expect(wordScore('Never again — stocks crash')).toMatchObject({ down: ['crash'] })
  })
  it('negation does not cross from headline to description', () => {
    expect(wordScore('Investors did not', 'falls')).toMatchObject({ up: [], down: ['falls'] })
  })
})

describe('case, hyphens, quotes, missing description', () => {
  it('SELL-OFF, sell off, selloff and Sell‐Off all count', () => {
    expect(wordScore('SELL-OFF deepens')).toEqual({ score: -0.5, up: [], down: ['sell-off'] })
    expect(wordScore('Tech sell off deepens')).toEqual({ score: -0.5, up: [], down: ['sell-off'] })
    expect(wordScore('Tech selloff deepens')).toEqual({ score: -0.5, up: [], down: ['selloff'] })
    expect(wordScore('Tech Sell‐Off deepens')).toEqual({ score: -0.5, up: [], down: ['sell-off'] })
  })
  it('hyphenated phrases match with or without the hyphen, in any case', () => {
    expect(wordScore('Gold at ALL-TIME HIGH').up).toEqual(['all-time high'])
    expect(wordScore('Gold at all time high').up).toEqual(['all-time high'])
    expect(wordScore('Bitcoin Record-High').up).toEqual(['record high'])
    expect(wordScore('Stock at 52-week low').down).toEqual(['week low'])
  })
  it('description null or undefined is fine and the same as none', () => {
    const base = wordScore('Stocks surge')
    expect(wordScore('Stocks surge', null)).toEqual(base)
    expect(wordScore('Stocks surge', undefined)).toEqual(base)
    expect(wordScore('Stocks surge', '')).toEqual(base)
  })
  it('is a pure function (same input, same output, lists not shared)', () => {
    const a = wordScore('Stocks surge')
    a.up.push('x')
    expect(wordScore('Stocks surge').up).toEqual(['surge'])
  })
})

describe('ambiguous words are left out', () => {
  it.each([
    'Fed rate cut hopes build',
    'Tariffs hit trade again',
    'Stocks stay high',
    'Prices stay low',
    'Volatile trading continues',
    'Company profit',
    'A big shift in policy',
    'Change at the top',
    'Chipmaker posts a loss',
    'Google default search deal',
    'Trading is on hold',
    'Joshua outpoints Fury in heavyweight rematch',
    'Lawmakers slam Nvidia CEO after closed-door hearing',
    'Weather warning issued for the coast',
  ])('%s is 0', (headline) => {
    expect(wordScore(headline)).toEqual({ score: 0, up: [], down: [] })
  })
  it('the lists do not hold the risky bare words', () => {
    const banned = ['high', 'low', 'cut', 'cuts', 'rate', 'rates', 'tariff', 'tariffs', 'volatile', 'volatility', 'shift', 'change', 'profit', 'loss', 'losses', 'default', 'defaults', 'halt', 'halts', 'halted', 'warning', 'tops', 'wins', 'raises']
    for (const word of banned) {
      expect(BULLISH).not.toContain(word)
      expect(BEARISH).not.toContain(word)
    }
  })
})

describe('the lists', () => {
  it('are about 60-130 entries each, lower-case, with no repeats', () => {
    for (const list of [BULLISH, BEARISH]) {
      expect(list.length).toBeGreaterThanOrEqual(60)
      expect(list.length).toBeLessThanOrEqual(130)
      expect(new Set(list).size).toBe(list.length)
      for (const w of list) expect(w).toBe(w.toLowerCase())
    }
  })
  it('share no entry once hyphens are spaces', () => {
    const flat = (l: readonly string[]) => l.map((w) => w.replace(/-/g, ' '))
    const bear = new Set(flat(BEARISH))
    expect(flat(BULLISH).filter((w) => bear.has(w))).toEqual([])
  })
  it('every entry scores itself alone, on its own side, as one headline hit', () => {
    // ±0.5 for a clear word, ±0.37 for an ordinary one ("rises", "slips")
    const ok = (s: number, w: string) => expect([0.5, 0.37], w).toContain(s)
    for (const w of BULLISH) (expect(wordScore(w), w).toMatchObject({ up: [w], down: [] }), ok(wordScore(w).score, w))
    for (const w of BEARISH) (expect(wordScore(w), w).toMatchObject({ up: [], down: [w] }), ok(-wordScore(w).score, w))
  })
  it('the size of the move decides: small, ordinary and big falls no longer share one score', () => {
    const s = ['ASX falls 0.4%', 'ASX falls 2%', 'Miner falls 5%', 'Miner falls 12 per cent', 'Miner falls 40%'].map((h) => wordScore(h).score)
    expect(s).toEqual([...s].sort((a, b) => b - a))
    expect(new Set(s).size).toBe(5)
    expect(wordScore('Miner rises 12%').score).toBe(-wordScore('Miner falls 12%').score)
  })
  it('a percentage in another clause does not count, and a decimal point does not end a clause', () => {
    expect(wordScore('Shares plunge, inflation at 0.4%').score).toBe(-0.5)
    expect(wordScore('Stocks rise as index gains 0.4%').down).toEqual([])
    expect(moveSize('up 0.4%')).toBe(0.4)
    expect(moveSize('up 1,200 points')).toBeNull()
  })
})

describe('real-style headlines (sign of the score)', () => {
  const cases: Array<[string, string | null, 'up' | 'down' | 'zero']> = [
    ['Nvidia shares surge after record revenue forecast', null, 'up'],
    ['Apple beats earnings estimates, raises guidance', null, 'up'],
    ['Bank of America upgrades Microsoft, sees AI-driven rally', null, 'up'],
    ['SEC drops probe into Coinbase', null, 'up'],
    ['Tesla recalls 200,000 vehicles over software fault', null, 'down'],
    ['Oil prices tumble as recession fears grow', null, 'down'],
    ['Boeing faces probe after 737 door panel blowout', null, 'down'],
    ['Retailer files for bankruptcy as sales slump', null, 'down'],
    ['Intel posts profit warning, shares sink', null, 'down'],
    ['Joshua outpoints Fury in heavyweight rematch', null, 'zero'],
    ['Lawmakers slam Nvidia CEO after closed-door hearing', null, 'zero'],
    ['Fed holds rates steady as inflation cools', 'Officials met on Wednesday.', 'up'], // cooling inflation is good for markets
    ['Fed rate cut hopes lift tariff-hit stocks', null, 'zero'],
    ['Gold hits all-time high as dollar slides', null, 'zero'],
  ]
  it.each(cases)('%s', (headline, description, sign) => {
    const { score } = wordScore(headline, description)
    if (sign === 'up') expect(score).toBeGreaterThan(0)
    else if (sign === 'down') expect(score).toBeLessThan(0)
    else expect(score).toBe(0)
  })
  it('exact values for two of them', () => {
    // surge (2) + record revenue (2) = 4 -> 4 / 6
    expect(wordScore('Nvidia shares surge after record revenue forecast')).toEqual({ score: 0.67, up: ['surge', 'record revenue'], down: [] })
    // tumble (2) + recession (2) + fears (2) = 6 -> -6 / 8
    expect(wordScore('Oil prices tumble as recession fears grow')).toEqual({ score: -0.75, up: [], down: ['tumble', 'recession', 'fears'] })
  })
})

describe('real headlines from 14 Dec 2026 that the first list got wrong', () => {
  it('"The Fall Guy" is not market news', () => {
    expect(wordScore('Lee Majors, star of ‘The Six Million Dollar Man’ and ‘The Fall Guy,’ dies at 87').score).toBe(0)
  })
  it('rising unemployment and inflation are bearish; falling inflation is bullish', () => {
    expect(wordScore('NAB predicts four RBA cuts as unemployment rises').down).toEqual(['unemployment rises'])
    expect(wordScore('NAB predicts four RBA cuts as unemployment rises').up).toEqual([])
    expect(wordScore('US inflation surges to 4%').score).toBeLessThan(0)
    expect(wordScore('Inflation cools for third month').score).toBeGreaterThan(0)
  })
})
