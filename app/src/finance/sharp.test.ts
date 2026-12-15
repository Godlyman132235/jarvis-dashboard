import { describe, expect, it } from 'vitest'
import { isBlurry, isScaled } from './sharp'

describe('chart sharpness', () => {
  it('spots a drawing measured while the page was still growing open', () => {
    // measured in the Mac app's engine: 2746 px drawn, 1412 CSS px wide on a 2x screen
    expect(isBlurry([{ bitmap: 2746, css: 1412 }], 2)).toBe(true)
  })
  it('accepts full resolution, with rounding', () => {
    expect(isBlurry([{ bitmap: 2824, css: 1412 }, { bitmap: 703, css: 352 }], 2)).toBe(false)
    expect(isBlurry([{ bitmap: 1001, css: 333.4 }], 3)).toBe(false)
  })
  it('ignores hidden canvases', () => expect(isBlurry([{ bitmap: 300, css: 0 }], 2)).toBe(false))
  it('knows when an ancestor is still scaling the chart', () => {
    expect(isScaled(1373, 1412)).toBe(true)
    expect(isScaled(1411.6, 1412)).toBe(false)
  })
})
