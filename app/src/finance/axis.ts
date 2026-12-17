// The percent scale beside a chart: whole numbers (+2%, 0%, −2%) whenever the lines move enough for them.

/** Gap between scale labels: whole per cents from a 2-point spread up, finer only when whole ones would leave the scale empty. */
export function percentStep(lines: { data: { value: number }[] }[]): number {
  let lo = Infinity
  let hi = -Infinity
  for (const l of lines) for (const p of l.data) {
    if (p.value < lo) lo = p.value
    if (p.value > hi) hi = p.value
  }
  const spread = hi - lo
  if (!(spread >= 0)) return 1 // no points
  return spread >= 2 ? 1 : spread >= 1 ? 0.5 : spread >= 0.2 ? 0.1 : 0.01
}

/**
 * All the scale's labels together, with only the decimals they need: +2%, 0%, −2% or +0.5%, 0.0%, −0.5%.
 * On a whole-number scale (step 1) the chart may still draw a line at 2.5: that line gets no label.
 */
export function percentTicks(values: readonly number[], step = 0.01): string[] {
  const whole = (dp: number) => values.every((v) => Math.abs(v * 10 ** dp - Math.round(v * 10 ** dp)) < 1e-6)
  const dp = step >= 1 || whole(0) ? 0 : whole(1) ? 1 : 2
  const labels = values.map((v) => {
    if (step >= 1 && Math.abs(v - Math.round(v)) > 1e-6) return ''
    const n = Math.abs(v).toFixed(dp)
    return `${Number(n) === 0 ? '' : v > 0 ? '+' : '−'}${n}%`
  })
  // the chart draws labels from the left, so "0%" (no sign) sat a character out of line: pad to one width (the font is
  // monospaced) and the digits and % signs stand in one column
  const wide = Math.max(0, ...labels.map((l) => l.length))
  return labels.map((l) => (l ? l.padStart(wide, '\u00a0') : l))
}

/** The scale's ends moved out to the next label, so the top and bottom labels are there and fit whole. */
export function percentRange(min: number, max: number, step: number): { minValue: number; maxValue: number } {
  // the tiny nudge keeps 2.0000000001 from asking for a whole extra step
  const lo = Math.floor(min / step + 1e-6) * step
  const hi = Math.ceil(max / step - 1e-6) * step
  return { minValue: lo, maxValue: hi > lo ? hi : lo + step }
}

/**
 * Width to keep for the percent scale, in px, so it is already wide enough for the tags that appear under the cursor
 * ("−1.27%" is wider than "+3%"). Without it the scale grows on hover and pushes the whole graph sideways.
 */
export function percentScaleWidth(lines: { data: { value: number }[] }[]): number {
  let chars = 6 // "−0.00%"
  for (const l of lines) for (const p of l.data) chars = Math.max(chars, Math.abs(p.value).toFixed(2).length + 2)
  return Math.ceil(chars * 6.6) + 22 // 11px IBM Plex Mono, plus the tag's own padding
}
