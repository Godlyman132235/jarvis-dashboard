// How each kind of pinned widget is drawn ("risk" is in risk.tsx, "value" in value.tsx, "business" in business.tsx,
// "trend" in trend.tsx). Each view with a table has an "Export" button (export.tsx).
// Ten kinds, all built here: a record only fills in their settings.
import { arrow, asOfLabel, displayTicker, pct, tone } from '../../lib/market'
import { Formatted, SafeLink } from '../../chat/format'
import { Chart } from '../Chart'
import { Move, StalePill } from '../ui'
import type { Cell } from './export'
import { METRICS, PORTFOLIO, type Metric, type SettingsOf, type Widget } from './core'
import { gaps, provenance, write, type Fig } from './figures'
import { BusinessWidget } from './business'
import { RiskWidget } from './risk'
import { ValueWidget } from './value'
import { ExportButton, textTables } from './export'
import { TrendWidget } from './trend'
import { useFigures, useLines, useSymbols } from './useFigures'

const name = (s: string) => (s === PORTFOLIO ? 'My portfolio' : displayTicker(s))
const signed = (m: Metric) => METRICS[m].unit === 'move'
const dayOf = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const UNIT: Record<string, string> = { move: ' (%)', percent: ' (%)', price: ' (own currency)', usd: ' (US$)', aud: ' (A$)', ratio: '', count: '' }
/** A column name that says what the bare number under it is. */
const heading = (m: Metric) => `${METRICS[m].label.replace(' (AUD)', '')}${UNIT[METRICS[m].unit]}`
/** The Perth day of a price, for a spreadsheet. */
const when = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 8 * 3600_000).toISOString().slice(0, 10) : '')
const about = (f: Fig) => [f.source, f.detail, f.asOf && asOfLabel(f.asOf), f.stale && 'last good value: it could not be refreshed'].filter(Boolean).join(' · ')

/** Small print under a widget: source and time, then why anything is missing. */
function Foot({ source, stale, notes = [], rows }: { source: string; stale?: string | null; notes?: string[]; rows?: () => Cell[][] }) {
  return (
    <div className="mt-auto space-y-0.5 px-3 pt-2 pb-2.5 text-[10.5px] leading-[15px] text-faint">
      {(source || stale) && <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">{source && <span>{source}</span>}{stale && <StalePill at={stale} />}</p>}
      {notes.map((n) => <p key={n} className="m-0">{n}</p>)}
      {rows && <ExportButton rows={rows} about={[source, stale && `Stale: last good value from ${asOfLabel(stale)}`, ...notes]} />}
    </div>
  )
}
const Prose = ({ text }: { text: string }) => <div className="px-3 pt-2.5 pb-1 text-[13.5px] leading-relaxed wrap-anywhere text-ink"><Formatted text={text} /></div>

function Note({ s }: { s: SettingsOf['note'] }) {
  const tables = textTables(s.text)
  return <div className="pb-2.5"><Prose text={s.text} />{tables.length > 0 && <div className="px-3"><ExportButton rows={() => tables} /></div>}</div>
}

function Research({ s }: { s: SettingsOf['research'] }) {
  return (
    <>
      <Prose text={s.text} />
      <div className="px-3 pt-1">
        <p className="m-0 text-[11px] text-mute">Sources</p>
        <ol className="m-0 list-decimal space-y-0.5 pl-4 text-[11.5px] text-faint">
          {s.sources.map((x, i) => <li key={i}><SafeLink url={x.url}>{x.name}</SafeLink> · read {dayOf(x.accessed)}</li>)}
        </ol>
      </div>
      <Foot source="Research only. Not financial advice." rows={textTables(s.text).length ? () => [...textTables(s.text), [], ['Source', 'Web address', 'Read'], ...s.sources.map((x) => [x.name, x.url, x.accessed])] : undefined} />
    </>
  )
}

function FigureView({ s }: { s: SettingsOf['figure'] }) {
  const f = useFigures([s.symbol], [s.metric])(s.symbol, s.metric)
  const waiting = f.value === null && f.why === 'loading'
  return (
    <>
      <div className="px-3 pt-2.5">
        {f.value !== null
          ? <div className={`num text-[clamp(22px,7vw,32px)] leading-none font-medium tracking-[-0.02em] whitespace-nowrap ${signed(s.metric) ? tone(f.value) : 'text-ink'}`}>
              {signed(s.metric) && <span aria-hidden className="mr-1 text-[0.6em]">{arrow(f.value)}</span>}{write(s.metric, f)}
            </div>
          : waiting ? <span className="ghost block h-8 w-28" aria-label="Loading" /> : <p className="num m-0 text-[12px] text-faint">[NO DATA: {f.why}]</p>}
        <p className="m-0 mt-1.5 text-[12px] text-mute">{name(s.symbol)} · {METRICS[s.metric].label.toLowerCase().replace('p/e', 'P/E').replace('aud', 'AUD')}{f.detail ? ` · ${f.detail}` : ''}</p>
      </div>
      <Foot source={provenance([f]).text} stale={f.stale ? f.asOf : null} rows={f.value === null ? undefined : () => [['Share', 'Figure', 'Value', 'As at', 'Source', 'Detail'], [name(s.symbol), heading(s.metric), f.value, when(f.asOf), f.source, f.detail]]} />
    </>
  )
}

const cutNote = (more: number) => (more ? [`Shows 12 holdings; ${more} more left out.`] : [])

function Columns({ s, onOpen }: { s: SettingsOf['columns']; onOpen: (t: string) => void }) {
  const { symbols, more } = useSymbols(s.symbols)
  const read = useFigures(symbols, [s.metric])
  const rows = symbols.map((symbol) => ({ symbol, metric: s.metric, fig: read(symbol, s.metric) }))
  if (!rows.length) return <Foot source="" notes={['[NO DATA: no holdings yet]']} />
  const values = rows.map((r) => r.fig.value ?? 0)
  const [top, low] = [Math.max(0, ...values), Math.min(0, ...values)]
  const span = top - low || 1
  const p = provenance(rows.map((r) => r.fig))
  const HIGH = 130 // px for the bars; labels sit outside them
  const zero = (top / span) * HIGH
  return (
    <>
      <p className="m-0 px-3 pt-2 text-[12px] text-mute">{METRICS[s.metric].label}</p>
      <div className="scroll-quiet overflow-x-auto px-3" tabIndex={0} role="group" aria-label={`Columns: ${METRICS[s.metric].label}`}>
        <ul className="m-0 grid p-0" style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(52px, 1fr))` }}>
          {rows.map(({ symbol, fig }) => {
            const v = fig.value
            const up = (v ?? 0) >= 0
            const h = v === null ? 0 : Math.max(2, (Math.abs(v) / span) * HIGH)
            return (
              <li key={symbol} className="flex list-none flex-col items-center" title={v === null ? `[NO DATA: ${fig.why}]` : `${symbol}: ${write(s.metric, fig)} · ${about(fig)}`}>
                <div className="relative w-full" style={{ height: HIGH + 40 }}>
                  <div aria-hidden className="absolute inset-x-0 border-t border-rule-2" style={{ top: 20 + zero }} />
                  {v !== null && (
                    <div aria-hidden className={`absolute left-1/2 w-[min(28px,60%)] -translate-x-1/2 ${up ? 'rounded-t-[4px]' : 'rounded-b-[4px]'} ${signed(s.metric) ? (up ? 'bg-up' : 'bg-down') : 'bg-arc'} ${fig.stale ? 'opacity-50' : ''}`}
                      style={up ? { height: h, top: 20 + zero - h } : { height: h, top: 20 + zero }} />
                  )}
                  <span className="num absolute inset-x-0 text-center text-[10.5px] leading-4 whitespace-nowrap text-ink" style={{ top: up ? 20 + zero - h - 18 : 20 + zero + h + 2 }}>
                    {v === null ? <span className="text-faint">no data</span> : signed(s.metric) ? pct(v, 1) : write(s.metric, fig)}
                  </span>
                </div>
                <button className="max-w-full truncate pb-1 text-[11.5px] font-medium text-mute hover:text-arc-hot" onClick={() => onOpen(symbol)}>{displayTicker(symbol)}</button>
                {fig.stale && <span className="num text-[10px] text-warn">stale</span>}
              </li>
            )
          })}
        </ul>
      </div>
      <Foot source={p.text} stale={p.stale ? p.oldest : null} notes={[...gaps(rows).map((g) => `[NO DATA: ${g}]`), ...cutNote(more)]}
        rows={() => [['Share', heading(s.metric), 'As at', 'Note'], ...rows.map(({ symbol, fig }) => [displayTicker(symbol), fig.value ?? `[NO DATA: ${fig.why}]`, when(fig.asOf), fig.stale ? 'stale' : ''])]} />
    </>
  )
}

function TableView({ s, onOpen }: { s: SettingsOf['table']; onOpen: (t: string) => void }) {
  const { symbols, more } = useSymbols(s.symbols)
  const read = useFigures(symbols, s.metrics)
  const cells = symbols.flatMap((symbol) => s.metrics.map((metric) => ({ symbol, metric, fig: read(symbol, metric) })))
  if (!symbols.length) return <Foot source="" notes={['[NO DATA: no holdings yet]']} />
  const p = provenance(cells.map((c) => c.fig))
  return (
    <>
      <div className="scroll-quiet overflow-x-auto" tabIndex={0} role="group" aria-label="Table">
        <table className="num w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b border-rule text-[10.5px] text-faint">
              <th scope="col" className="sticky left-0 bg-[#08111a] py-1.5 pr-2 pl-3 text-left font-medium">Ticker</th>
              {s.metrics.map((m) => <th key={m} scope="col" className="px-2 text-right font-medium whitespace-nowrap last:pr-3">{METRICS[m].label}</th>)}
            </tr>
          </thead>
          <tbody>
            {symbols.map((t) => (
              <tr key={t} className="border-b border-rule/50">
                <th scope="row" className="sticky left-0 bg-[#08111a] py-1.5 pr-2 pl-3 text-left font-sans font-semibold">
                  <button className="text-ink hover:text-arc-hot" onClick={() => onOpen(t)}>{displayTicker(t)}</button>
                </th>
                {s.metrics.map((m) => {
                  const f = read(t, m)
                  return (
                    <td key={m} className="px-2 text-right whitespace-nowrap last:pr-3" title={f.value === null ? `[NO DATA: ${f.why}]` : about(f)}>
                      {f.value === null ? <span className="text-faint">{f.why === 'loading' ? '…' : '—'}</span> : signed(m) ? <Move value={f.value} /> : write(m, f)}
                      {f.stale && <span className="ml-1 text-[10px] text-warn">stale</span>}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Foot source={p.text} stale={p.stale ? p.oldest : null} notes={[...gaps(cells).map((g) => `[NO DATA: ${g}]`), ...cutNote(more)]}
        rows={() => [['Share', ...s.metrics.map(heading)], ...symbols.map((t) => [displayTicker(t), ...s.metrics.map((m) => { const f = read(t, m); return f.value ?? `[NO DATA: ${f.why}]` })])]} />
    </>
  )
}

/** One row for each day (or time, for 1D and 5D) any line has a price; dates and times are Perth's. */
export function lineRows(lines: { label: string; data: { time: number; value: number }[] }[], { range, show }: Pick<SettingsOf['line'], 'range' | 'show'>): Cell[][] {
  const intraday = range === '1D' || range === '5D'
  const stamp = (t: number) => {
    const local = new Date((t + 8 * 3600) * 1000).toISOString()
    return intraday ? `${local.slice(0, 10)} ${local.slice(11, 16)}` : local.slice(0, 10)
  }
  const by = lines.map((l) => new Map(l.data.map((p) => [stamp(p.time), p.value])))
  return [
    [intraday ? 'Date (Perth)' : 'Date', ...(intraday ? ['Time (Perth)'] : []), ...lines.map((l) => `${l.label} (${show === 'percent' ? '% change' : 'price'})`)],
    ...[...new Set(by.flatMap((m) => [...m.keys()]))].sort().map((k) => [...k.split(' '), ...by.map((m) => m.get(k))]),
  ]
}

function LineView({ s }: { s: SettingsOf['line'] }) {
  const d = useLines(s)
  const stale = d.stale.map((x) => x.asOf).sort()[0] ?? null
  const day = (t: number) => dayOf(new Date(t * 1000).toISOString())
  return (
    <>
      <ul className="m-0 flex flex-wrap gap-x-3 gap-y-0.5 px-3 pt-2">
        {d.lines.map((l) => {
          const last = l.data.at(-1)
          const move = s.show === 'percent' ? last?.value : last && l.data[0].value ? (last.value / l.data[0].value - 1) * 100 : null
          return (
            <li key={l.id} className="flex list-none items-center gap-1.5 text-[11.5px]">
              <span aria-hidden className="h-0.5 w-3 rounded-full" style={{ background: l.color }} />
              <span className="text-mute">{l.label}</span>
              <Move value={move} />
            </li>
          )
        })}
      </ul>
      <div className="relative px-1 pt-1">
        <Chart lines={d.lines} mode={s.show} height={200} intraday={s.range === '1D' || s.range === '5D'} endLabels={false} guideLabels={false} />
        {!d.lines.length && <div className="absolute inset-0 grid place-items-center">{d.loading ? <span className="ghost h-3 w-32" /> : <span className="num text-[11px] text-faint">[NO DATA: {d.missing[0]?.why ?? 'no prices'}]</span>}</div>}
      </div>
      <Foot
        source={[`${s.range === '1D' ? 'Today' : s.range} · ${s.show === 'percent' ? '% change' : `price${d.lines[0]?.ccy ? `, ${d.lines[0].ccy}` : ''}`}`, d.source, d.oldest && `${d.lines.length > 1 ? 'oldest ' : ''}${asOfLabel(d.oldest)}`].filter(Boolean).join(' · ')}
        stale={stale}
        rows={d.lines.length ? () => lineRows(d.lines, s) : undefined}
        notes={[
          ...d.missing.map((m) => `[NO DATA: ${m.symbol}: ${m.why}]`),
          ...d.late.map((l) => `${displayTicker(l.symbol)} starts ${day(l.from)}: no earlier prices.`),
        ]}
      />
    </>
  )
}

export function Draw({ w, onOpen }: { w: Widget; onOpen: (t: string) => void }) {
  switch (w.kind) {
    case 'note': return <Note s={w.settings} />
    case 'research': return <Research s={w.settings} />
    case 'figure': return <FigureView s={w.settings} />
    case 'columns': return <Columns s={w.settings} onOpen={onOpen} />
    case 'table': return <TableView s={w.settings} onOpen={onOpen} />
    case 'line': return <LineView s={w.settings} />
    case 'risk': return <RiskWidget s={w.settings} />
    case 'value': return <ValueWidget id={w.id} s={w.settings} />
    case 'business': return <BusinessWidget id={w.id} s={w.settings} />
    case 'trend': return <TrendWidget s={w.settings} />
  }
}

