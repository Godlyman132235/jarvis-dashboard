// How Chart draws a line that has gaps: the points are split into unbroken runs (one chart series
// each), so nothing is ever drawn across a date where the line has no value. Pure, so it can be tested.

/**
 * `data` ascending by time. A new run starts wherever a gap date falls between two points.
 * `blanks` = the gap dates (ascending, deduped, minus any date that has a real point): the chart gets
 * them as value-less points so the crosshair can stop there. No `gaps` = one run, `data` itself.
 */
export function splitRuns<T extends { time: number }>(data: T[], gaps?: { time: number }[]): { runs: T[][]; blanks: number[] } {
  if (!gaps) return { runs: [data], blanks: [] }
  const have = new Set(data.map((p) => p.time))
  const blanks = [...new Set(gaps.map((g) => g.time))].filter((t) => !have.has(t)).sort((a, b) => a - b)
  if (!blanks.length) return { runs: [data], blanks }
  const runs: T[][] = [[]]
  let g = 0
  for (const p of data) {
    const run = runs[runs.length - 1]
    const prev = run[run.length - 1]
    if (prev) {
      while (g < blanks.length && blanks[g] <= prev.time) g++
      if (g < blanks.length && blanks[g] < p.time) runs.push([])
    }
    runs[runs.length - 1].push(p)
  }
  return { runs, blanks }
}
