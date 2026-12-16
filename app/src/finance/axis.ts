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

/** All the scale's labels together, with only the decimals they need: +2%, 0%, −2% or +0.5%, 0.0%, −0.5%. */
export function percentTicks(values: readonly number[]): string[] {
  const whole = (dp: number) => values.every((v) => Math.abs(v * 10 ** dp - Math.round(v * 10 ** dp)) < 1e-6)
  const dp = whole(0) ? 0 : whole(1) ? 1 : 2
  return values.map((v) => {
    const n = Math.abs(v).toFixed(dp)
    return `${Number(n) === 0 ? '' : v > 0 ? '+' : '−'}${n}%`
  })
}
