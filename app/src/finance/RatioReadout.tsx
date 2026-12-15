// One row above a ratio chart: the hovered date ("Latest" when not hovering), then every line with its
// value, or why there is none. Every line is always listed, so a missing value never just vanishes.
import type { Line } from './Chart'
import { ratioDate, ratioReadings, type RatioReading } from './ratioLines'

const Row = ({ date, items }: { date: string; items: RatioReading[] }) => (
  <>
    <span className="num mr-3 text-mute">{date}</span>
    {items.map((r) => (
      <span key={r.label} className="mr-3">
        <span aria-hidden className="mr-1 inline-block size-1.5 rounded-full align-middle" style={{ background: r.color }} />
        <span className="text-mute">{r.label}</span>{' '}
        {'value' in r ? <span className="num text-ink">{r.value}</span> : <span className="text-faint">{r.why}</span>}
      </span>
    ))}
  </>
)

export function RatioReadout({ lines, time }: { lines: Line[]; time: number | null }) {
  // The longest row there can be (every line missing, widest date) sits invisibly in the same grid cell,
  // so the row is as tall as its worst case at any card width, and the chart below never moves.
  const worst: RatioReading[] = lines.map((l) => {
    const why = (l.gaps ?? []).reduce((a, g) => (g.why.length > a.length ? g.why : a), '')
    return why ? { label: l.label, color: l.color, why } : { label: l.label, color: l.color, value: '00.0×' }
  })
  return (
    <div className="px-3 pt-1.5 text-[11.5px] leading-4">
      <div className="grid min-h-4">
        {lines.length > 0 && (
          <>
            <p className="col-start-1 row-start-1 m-0">
              <Row date={time === null ? 'Latest' : ratioDate(time)} items={ratioReadings(lines, time)} />
            </p>
            <p aria-hidden className="invisible col-start-1 row-start-1 m-0">
              <Row date="30 Sep 2024" items={worst} />
            </p>
          </>
        )}
      </div>
    </div>
  )
}
