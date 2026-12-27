// The "risk" widgets on screen. Each has one line saying what its figure means. The sums are in finance/risk.ts.
import { displayTicker, money, pct } from '../../lib/market'
import { CRISES, type CrashRow, type Left, type Recent, type Stress, type Together } from '../risk'
import { StalePill } from '../ui'
import { PORTFOLIO, type Measure, type SettingsOf } from './core'
import { ExportButton, type Cell } from './export'
import { useRisk } from './useRisk'

export const MEASURE_NAME: Record<Measure, string> = {
  volatility: 'Volatility',
  drawdown: 'Worst fall from a peak',
  var: 'A bad day (VaR)',
  stress: 'Crash test',
  together: 'Moves together',
}
const MEANS: Record<Measure, [mine: string, one: string]> = {
  volatility: ['How much your holdings swing in a year: bigger means a bumpier ride, up as well as down.', 'How much it swings in a year: bigger means a bumpier ride, up as well as down.'],
  drawdown: ['The biggest drop from a high to a later low: what buying at the worst moment felt like.', 'The biggest drop from a high to a later low: what buying at the worst moment felt like.'],
  var: ['On 1 trading day in 20 your holdings fell more than this. It is not the most you can lose.', 'On 1 trading day in 20 it fell more than this. It is not the most you can lose.'],
  stress: ['How far what you hold today would have dropped in three past crashes. The next one will differ.', 'How far it dropped in three past crashes. The next one will differ.'],
  together: ['1 means two rise and fall as one (less spread of risk), 0 means no link, below 0 means opposite ways.', ''],
}

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const aud = (dollars: number) => money(Math.round(dollars) * 100, 'AUD').replace(/\.00$/, '')
const percent = (fraction: number) => pct(fraction * 100, 1).replace('+', '')
const named = (left: Left[]) => left.map((l) => `${displayTicker(l.symbol)} (${l.why})`).join(', ')
/** "covers 82% of your holdings by value", when some are left out. */
const counted = (covers: number | null) => (covers === null || covers >= 0.9995 ? '' : ` The figure covers ${Math.round(covers * 100)}% of your holdings by value.`)

function One({ r, mine }: { r: Recent; mine: boolean }) {
  const fall = r.measure !== 'volatility'
  return (
    <div className="px-3 pt-2.5">
      <div className={`num text-[clamp(22px,7vw,32px)] leading-none font-medium tracking-[-0.02em] whitespace-nowrap ${fall && r.value < 0 ? 'text-down' : 'text-ink'}`}>
        {r.measure === 'volatility' ? <>±{percent(r.value)} <span className="text-[13px] text-mute">a year</span></> : <>{r.value < 0 && <span aria-hidden className="mr-1 text-[0.6em]">▼</span>}{percent(r.value)}</>}
      </div>
      {mine && r.measure === 'var' && r.value < 0 && <p className="num m-0 mt-1 text-[13px] text-ink">About {aud(-r.value * r.now)} on {aud(r.now)} (value at the last close).</p>}
      {mine && r.measure === 'drawdown' && r.value < 0 && <p className="num m-0 mt-1 text-[13px] text-ink">The same fall today would be about {aud(-r.value * r.now)}.</p>}
      {r.measure === 'drawdown' && <p className="num m-0 mt-1 text-[12px] text-mute">{r.value < 0 ? `From a high on ${day(r.peak!)} to a low on ${day(r.low!)}.` : 'It never fell below an earlier high.'}</p>}
    </div>
  )
}

function oneNotes(r: Recent): string[] {
  return [
    `${r.moves.toLocaleString('en-AU')} daily moves, ${day(r.from)} to ${day(r.to)}.`,
    ...(r.rolled.length ? [`Counted on the days shares trade: weekend moves in ${r.rolled.map(displayTicker).join(', ')} are part of the next day’s move.`] : []),
    ...(r.short ? [`Starts later than usual: ${displayTicker(r.short)} has no earlier prices.`] : []),
    ...(r.left.length ? [`Left out: ${named(r.left)}.${counted(r.covers)}`] : []),
  ]
}

function Crash({ row, mine }: { row: CrashRow; mine: boolean }) {
  const c = CRISES.find((x) => x.id === row.id)!
  const stood = [...new Set(row.standIns.map((s) => s.name))].map((name) => {
    const who = row.standIns.filter((s) => s.name === name).map((s) => displayTicker(s.for))
    return mine ? `The ${name} stands in for ${who.join(', ')} (not listed then).` : `Not listed then: this is the ${name} standing in, not ${who.join(', ')}.`
  })
  return (
    <li className="list-none border-b border-rule/50 px-3 py-1.5 last:border-b-0">
      <div className="flex items-baseline gap-2">
        <span className="min-w-0 flex-1 text-[12.5px] text-ink">{c.label}</span>
        {row.value === null ? <span className="num text-[11px] text-faint">no data</span> : (
          <span className={`num text-[16px] font-medium whitespace-nowrap ${row.value < 0 ? 'text-down' : 'text-ink'}`}>{row.value < 0 && <span aria-hidden className="mr-1 text-[0.7em]">▼</span>}{percent(row.value)}</span>
        )}
      </div>
      <p className="num m-0 flex justify-between gap-2 text-[10.5px] text-faint">
        <span>{day(c.from)} to {day(c.to)}</span>
        {mine && row.value !== null && row.value < 0 && <span className="whitespace-nowrap text-mute">about −{aud(-row.value * row.now)}</span>}
      </p>
      {row.why && <p className="m-0 text-[11px] leading-snug text-faint">[NO DATA: {row.why}]</p>}
      {stood.map((s) => <p key={s} className="m-0 text-[11px] leading-snug text-warn">{s}</p>)}
      {!row.why && row.left.length > 0 && <p className="m-0 text-[11px] leading-snug text-warn">Left out: {named(row.left)}.{counted(row.covers)}</p>}
    </li>
  )
}

const Crashes = ({ r, mine }: { r: Stress; mine: boolean }) => <ul className="m-0 mt-1 p-0">{r.rows.map((row) => <Crash key={row.id} row={row} mine={mine} />)}</ul>

/** The most and least alike pair, in words: easier than reading the table on a phone. */
export function pairs(r: Together): string | null {
  const all: { a: string; b: string; v: number }[] = []
  r.symbols.forEach((a, i) => r.symbols.forEach((b, j) => {
    const v = r.cells[i][j]
    if (j > i && v !== null) all.push({ a, b, v })
  }))
  if (!all.length) return null
  all.sort((x, y) => y.v - x.v)
  const say = (p: { a: string; b: string; v: number }) => `${displayTicker(p.a)} and ${displayTicker(p.b)} (${two(p.v)})`
  return all.length === 1 ? `${say(all[0])}.` : `Most alike: ${say(all[0])}. Least alike: ${say(all.at(-1)!)}.`
}
const two = (v: number) => v.toFixed(2).replace('-', '−')

function Matrix({ r }: { r: Together }) {
  const words = pairs(r)
  return (
    <>
      <div className="scroll-quiet mt-1.5 overflow-x-auto" tabIndex={0} role="group" aria-label="How your holdings move together">
        <table className="num w-full border-collapse text-[11.5px]">
          <thead>
            <tr>
              <td className="sticky left-0 bg-[#08111a]" />
              {r.symbols.map((s) => <th key={s} scope="col" className="px-1 py-1 text-center text-[10.5px] font-medium whitespace-nowrap text-faint">{displayTicker(s)}</th>)}
            </tr>
          </thead>
          <tbody>
            {r.symbols.map((s, i) => (
              <tr key={s}>
                <th scope="row" className="sticky left-0 bg-[#08111a] py-1 pr-2 pl-3 text-left font-sans font-semibold whitespace-nowrap text-ink">{displayTicker(s)}</th>
                {r.symbols.map((t, j) => {
                  const v = r.cells[i][j]
                  // stronger colour = closer together (arc) or more opposite (warn); the number says which too
                  const tint = i === j || v === null ? undefined : { background: `color-mix(in srgb, var(--color-${v < 0 ? 'warn' : 'arc'}) ${Math.round(Math.abs(v) * 45)}%, transparent)` }
                  return (
                    <td key={t} className="min-w-12 border border-[#08111a] px-1 py-1 text-center text-ink" style={tint} title={i !== j && v === null ? 'under 6 months of prices in common' : undefined}>
                      {i === j ? <span className="text-faint">·</span> : v === null ? <span className="text-faint">—</span> : two(v)}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {words && <p className="m-0 px-3 pt-1.5 text-[12px] leading-snug text-ink">{words}</p>}
    </>
  )
}

/** The figures on screen as a table, for the spreadsheet. `mine` = his holdings, so A$ amounts go in too. */
export function riskRows(r: Recent | Stress | Together, mine: boolean): Cell[][] {
  const pc = (fraction: number) => Number((fraction * 100).toFixed(2))
  if (r.measure === 'together') return [['Weekly moves together', ...r.symbols.map(displayTicker)], ...r.symbols.map((s, i) => [displayTicker(s), ...r.cells[i]])]
  if (r.measure === 'stress') {
    return [
      ['Crash', 'From', 'To', 'Worst fall (%)', ...(mine ? ['About (A$)'] : []), 'Notes'],
      ...r.rows.map((row) => {
        const c = CRISES.find((x) => x.id === row.id)!
        const notes = [row.why && `NO DATA: ${row.why}`, ...row.standIns.map((s) => `${s.name} stands in for ${displayTicker(s.for)}`), row.left.length ? `Left out: ${named(row.left)}` : null]
        return [c.label, c.from, c.to, row.value === null ? null : pc(row.value), ...(mine ? [row.value === null ? null : Math.round(Math.min(0, row.value) * row.now)] : []), notes.filter(Boolean).join('; ')]
      }),
    ]
  }
  return [
    ['Figure', 'Value'],
    [`${MEASURE_NAME[r.measure]} (%${r.measure === 'volatility' ? ' a year' : ''})`, pc(r.value)],
    ...(r.peak && r.value < 0 ? [['High on', r.peak], ['Low on', r.low]] : []),
    ['Prices from', r.from],
    ['Prices to', r.to],
    ['Daily moves', r.moves],
    ...(mine ? [['Value at the last close (A$)', Math.round(r.now)]] : []),
  ]
}

export function RiskWidget({ s }: { s: SettingsOf['risk'] }) {
  const a = useRisk(s)
  const mine = s.symbol === PORTFOLIO
  const r = a.risk
  const notes = !r ? [] : [
    ...(r.measure === 'together'
      ? [
          'Weekly moves over up to 3 years, each in its own currency.',
          ...(r.left.length ? [`Left out: ${named(r.left)}.`] : []),
          ...(a.more ? [`Shows 12 holdings; ${a.more} more left out.`] : []),
        ]
      : [
          ...(r.measure === 'stress' ? ['Each figure is the worst fall from a high between those dates.'] : oneNotes(r)),
          mine ? 'Your holdings as they are today, in A$ at each day’s rate, as if held all along.' : 'In its own currency.',
        ]),
  ]
  return (
    <>
      <p className="m-0 px-3 pt-1 text-[12px] text-mute">{mine ? (s.measure === 'together' ? 'Your holdings' : 'My portfolio') : displayTicker(s.symbol)} · {MEASURE_NAME[s.measure]}</p>
      <p className="m-0 px-3 pt-0.5 text-[12.5px] leading-snug text-ink">{MEANS[s.measure][mine ? 0 : 1]}</p>
      {r ? (
        r.measure === 'together' ? <Matrix r={r} /> : r.measure === 'stress' ? <Crashes r={r} mine={mine} /> : <One r={r} mine={mine} />
      ) : (
        <div className="px-3 pt-2.5">{a.why === 'loading' ? <span className="ghost block h-8 w-28" aria-label="Loading" /> : <p className="num m-0 text-[12px] text-faint">[NO DATA: {a.why}]</p>}</div>
      )}
      <div className="mt-auto space-y-0.5 px-3 pt-2 pb-2.5 text-[10.5px] leading-[15px] text-faint">
        {r && (
          <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>Yahoo Finance daily closes{mine && r.measure !== 'together' ? ' + Frankfurter (ECB) rates' : ''}, to {day(r.asOf)}</span>
            {a.stale && <StalePill at={`${r.asOf}T00:00:00Z`} />}
          </p>
        )}
        {notes.map((n) => <p key={n} className="m-0">{n}</p>)}
        <p className="m-0">Research only. Not financial advice.</p>
        {r && <ExportButton rows={() => riskRows(r, mine)} about={[`Share: ${mine ? 'My portfolio' : displayTicker(s.symbol)} · ${MEASURE_NAME[s.measure]}`, `Yahoo Finance daily closes${mine && r.measure !== 'together' ? ' + Frankfurter (ECB) rates' : ''}, to ${r.asOf}`, a.stale && 'Stale: the prices could not be refreshed', ...notes]} />}
      </div>
    </>
  )
}
