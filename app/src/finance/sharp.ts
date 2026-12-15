// Keeps the chart's canvases at the screen's full resolution. Pure checks here, so they can be tested.
//
// Safari's engine (the Mac app and iPhone) has no exact pixel size for a canvas, so the chart library measures
// it on screen. While a page grows open that measurement is of the shrunken chart, and the library never
// measures again: the small drawing stays stretched over the full size and looks fuzzy.

export interface CanvasSize { bitmap: number; css: number }

/** Is an ancestor still scaling this element? (on-screen size differs from its layout size) */
export const isScaled = (onScreen: number, layout: number): boolean => layout > 0 && Math.abs(onScreen - layout) > 1

/** Does any canvas hold fewer or more pixels than it covers on screen? Rounding may differ by one or two. */
export const isBlurry = (sizes: CanvasSize[], dpr: number): boolean => sizes.some((s) => s.css > 0 && Math.abs(s.bitmap - s.css * dpr) > 2)

/** Waits (at most 10 s) until nothing is scaling `el` and its size holds for 3 frames, then calls `done` once. Returns a cancel function. */
export function whenSettled(el: HTMLElement, done: () => void): () => void {
  let raf = 0
  let still = 0
  let last = { width: 0, height: 0 }
  const from = performance.now()
  const step = () => {
    const r = el.getBoundingClientRect()
    const moving = Math.abs(r.width - last.width) > 0.02 || Math.abs(r.height - last.height) > 0.02
    still = moving || isScaled(r.width, el.offsetWidth) || isScaled(r.height, el.offsetHeight) ? 0 : still + 1
    last = r
    if (still >= 3) return done()
    if (performance.now() - from < 10_000) raf = requestAnimationFrame(step)
  }
  raf = requestAnimationFrame(step)
  return () => cancelAnimationFrame(raf)
}

/** Every canvas but the last: that one is the empty corner between the axes, which the library leaves as it was. */
export function canvasSizes(el: HTMLElement): CanvasSize[] {
  return [...el.querySelectorAll('canvas')].slice(0, -1).flatMap((c) => [{ bitmap: c.width, css: c.offsetWidth }, { bitmap: c.height, css: c.offsetHeight }])
}
