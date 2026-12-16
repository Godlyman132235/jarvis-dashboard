// The stock ticker's plain logic: what is on the tape and in which order, which status word an item
// carries, and the sums that keep the loop seamless. Pure functions, fixed inputs, no browser.
import { describe, expect, it } from 'vitest'
import { LOOP_MS, SPEED, loopRate, repeats, resumeAt, tapeItems, tapeStatus } from './tape'

const lots = (...tickers: string[]) => tickers.map((ticker) => ({ ticker }))

describe('tapeItems: what is on the tape, in what order', () => {
  it('with no holdings: the 3 benchmarks in order, then AUD/USD, and nothing else', () => {
    const items = tapeItems([])
    expect(items.map((i) => i.label)).toEqual(['Nasdaq 100', 'S&P 500', 'ASX 200', 'AUD/USD'])
    expect(items.map((i) => i.symbol)).toEqual(['^NDX', '^GSPC', '^AXJO', 'AUDUSD=X'])
  })

  it('benchmarks first, then holdings A to Z, then AUD/USD last', () => {
    const items = tapeItems(lots('NVDA', 'MSFT', 'AAPL'))
    expect(items.map((i) => i.label)).toEqual(['Nasdaq 100', 'S&P 500', 'ASX 200', 'AAPL', 'MSFT', 'NVDA', 'AUD/USD'])
    expect(items.map((i) => i.symbol)).toEqual(['^NDX', '^GSPC', '^AXJO', 'AAPL', 'MSFT', 'NVDA', 'AUDUSD=X'])
  })

  it('several lots of one ticker show once', () => {
    const items = tapeItems(lots('NVDA', 'AAPL', 'NVDA', 'NVDA'))
    expect(items.filter((i) => i.symbol === 'NVDA')).toHaveLength(1)
    expect(items).toHaveLength(3 + 2 + 1)
  })

  it('lower case and stray spaces are tidied, so "nvda" and " NVDA " are the same stock', () => {
    const items = tapeItems(lots('nvda', ' NVDA ', '  aapl', 'cba.ax '))
    expect(items.slice(3, -1).map((i) => i.symbol)).toEqual(['AAPL', 'CBA.AX', 'NVDA'])
  })

  it('a blank ticker is not a stock', () => {
    const items = tapeItems(lots('', '   ', 'AAPL'))
    expect(items.map((i) => i.symbol)).toEqual(['^NDX', '^GSPC', '^AXJO', 'AAPL', 'AUDUSD=X'])
  })

  it('a lone ASX stock reads without its .AX, but keeps the full ticker as its symbol', () => {
    const cba = tapeItems(lots('CBA.AX')).find((i) => i.symbol === 'CBA.AX')
    expect(cba).toEqual({ symbol: 'CBA.AX', label: 'CBA', money: true })
  })

  it('BHP.AX and BHP held together both keep their full tickers, so they can be told apart', () => {
    const held = tapeItems(lots('BHP.AX', 'BHP', 'CBA.AX')).slice(3, -1)
    expect(held.map((i) => i.label)).toEqual(['BHP', 'BHP.AX', 'CBA'])
    expect(held.map((i) => i.symbol)).toEqual(['BHP', 'BHP.AX', 'CBA.AX'])
  })

  it('the money flag is on for holdings only (a share has a currency; an index or a rate does not)', () => {
    const items = tapeItems(lots('AAPL', 'CBA.AX'))
    expect(items.map((i) => [i.label, i.money])).toEqual([
      ['Nasdaq 100', false],
      ['S&P 500', false],
      ['ASX 200', false],
      ['AAPL', true],
      ['CBA', true],
      ['AUD/USD', false],
    ])
  })
})

describe('tapeStatus: the one word after the move', () => {
  const fresh = { stale: false, delayed: false }

  it('stale beats everything', () => {
    expect(tapeStatus({ stale: true, delayed: false }, true)).toBe('stale')
    expect(tapeStatus({ stale: true, delayed: true }, true)).toBe('stale')
    expect(tapeStatus({ stale: true, delayed: true }, false)).toBe('stale')
    expect(tapeStatus({ stale: true, delayed: false }, null)).toBe('stale')
  })

  it('a shut market beats the ASX delay', () => {
    expect(tapeStatus(fresh, false)).toBe('closed')
    expect(tapeStatus({ stale: false, delayed: true }, false)).toBe('closed')
  })

  it('delayed shows while the market is open, or when its hours are not known', () => {
    expect(tapeStatus({ stale: false, delayed: true }, true)).toBe('delayed')
    expect(tapeStatus({ stale: false, delayed: true }, null)).toBe('delayed')
  })

  it('an open market, or unknown hours, with a fresh live price says nothing', () => {
    expect(tapeStatus(fresh, true)).toBeNull()
    expect(tapeStatus(fresh, null)).toBeNull()
  })

  it('a quote with no stale flag at all counts as fresh', () => {
    expect(tapeStatus({ delayed: false }, true)).toBeNull()
    expect(tapeStatus({ delayed: false }, false)).toBe('closed')
  })
})

describe('repeats: copies of the list in each half of the track', () => {
  it('fills the width: repeats x group is never narrower than the box', () => {
    for (const [box, group] of [[1000, 300], [900, 300], [1440, 1200], [390, 2600], [2560, 410], [1, 1], [320.5, 99.9]]) {
      expect(repeats(box, group) * group).toBeGreaterThanOrEqual(box)
    }
  })

  it('uses the fewest copies that fill it', () => {
    expect(repeats(1000, 300)).toBe(4) // 3 x 300 = 900 is short; 4 x 300 = 1200 fills
    expect(repeats(900, 300)).toBe(3) // exactly full
    expect(repeats(1440, 5000)).toBe(1)
    expect(repeats(2000, 100)).toBe(20)
  })

  it('is never 0, however small the box', () => {
    expect(repeats(0.1, 300)).toBe(1)
    expect(repeats(1, 100000)).toBe(1)
  })

  it('zero or negative sizes give 1, not 0, NaN or Infinity', () => {
    expect(repeats(0, 300)).toBe(1)
    expect(repeats(1000, 0)).toBe(1)
    expect(repeats(0, 0)).toBe(1)
    expect(repeats(-500, 300)).toBe(1)
    expect(repeats(1000, -300)).toBe(1)
    expect(repeats(-1, -1)).toBe(1)
  })
})

describe('loopRate: the same speed whatever the length', () => {
  /** Pixels a second the half track really moves at this playback rate: it covers `half` px in LOOP_MS / rate. */
  const pxPerSecond = (half: number) => (half * loopRate(half) * 1000) / LOOP_MS

  it('moves at SPEED px/s for a short list and a long one', () => {
    for (const half of [320, 1000, 1440, 2400, 5000, 12345]) {
      expect(pxPerSecond(half)).toBeCloseTo(SPEED, 6)
    }
  })

  it('a track twice as wide needs half the rate; a half track of exactly one lap at SPEED is rate 1', () => {
    expect(loopRate(2400)).toBeCloseTo(loopRate(1200) / 2, 9)
    // SPEED px/s for one lap (LOOP_MS) is exactly one half track long, so the rate stays 1
    expect(loopRate(SPEED * (LOOP_MS / 1000))).toBeCloseTo(1, 9)
  })

  it('is safe for 0 and for nonsense: always a usable positive number', () => {
    for (const half of [0, -1, -1000]) {
      const r = loopRate(half)
      expect(Number.isFinite(r)).toBe(true)
      expect(r).toBeGreaterThan(0)
    }
    expect(loopRate(0)).toBe(1)
  })
})

describe('resumeAt: carry on from what is on screen after a swipe', () => {
  const HALF = 1000
  /** How far the track is moved left at time t of the loop (px). */
  const offset = (t: number, half: number) => (t / LOOP_MS) * half
  const mod = (a: number, n: number) => ((a % n) + n) % n

  it('nothing swiped: the same moment', () => {
    expect(resumeAt(0, 0, HALF)).toBe(0)
    expect(resumeAt(12_345, 0, HALF)).toBe(12_345)
  })

  it('a swipe moves the loop on by the same share of a lap', () => {
    // 500 of 1000 px is half a lap: 30 s further on
    expect(resumeAt(10_000, 500, HALF)).toBe(40_000)
    expect(resumeAt(0, 250, HALF)).toBe(15_000)
  })

  it('keeps the same picture: the offset after resuming is the old offset plus the swipe, folded into one half', () => {
    const cases: [number, number, number][] = [
      [0, 0, 1000], [10_000, 500, 1000], [59_999, 1, 1000], [30_000, 999, 1000],
      [20_000, 1234, 1500], [45_000, 4321, 2400], [1, 77, 390], [59_000, 640, 640],
    ]
    for (const [current, scrolled, half] of cases) {
      const after = resumeAt(current, scrolled, half)
      const gap = mod(offset(after, half) - (offset(current, half) + scrolled), half)
      expect(Math.min(gap, half - gap)).toBeCloseTo(0, 6) // 0 or a hair under one whole half: both are "no gap"
    }
  })

  it('wraps inside one lap: always from 0 up to, but not including, LOOP_MS', () => {
    expect(resumeAt(50_000, 500, HALF)).toBe(20_000) // 50 s + 30 s = 80 s, one lap back
    expect(resumeAt(0, 2500, HALF)).toBe(30_000) // two and a half laps of swiping
    expect(resumeAt(12_345, HALF, HALF)).toBe(12_345) // exactly one half swiped: the same picture
    for (const current of [0, 1, 29_999, 30_000, 59_999]) {
      for (const scrolled of [0, 1, 333, 999, 1000, 1001, 7777]) {
        const t = resumeAt(current, scrolled, HALF)
        expect(t).toBeGreaterThanOrEqual(0)
        expect(t).toBeLessThan(LOOP_MS)
      }
    }
  })

  it('a half of 0 (or less) is safe: the time is left alone', () => {
    expect(resumeAt(12_345, 500, 0)).toBe(12_345)
    expect(resumeAt(0, 500, 0)).toBe(0)
    expect(resumeAt(12_345, 500, -10)).toBe(12_345)
    expect(Number.isNaN(resumeAt(0, 0, 0))).toBe(false)
  })
})
