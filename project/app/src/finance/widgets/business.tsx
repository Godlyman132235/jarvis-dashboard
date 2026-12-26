// The "business" widgets on screen: long-run yearly accounts, a quality score with every part and figure shown, who has
// been buying (the company's own people, big investors), and rivals side by side. The sums are in finance/business.ts.
import { useRef, useState } from 'react'
import { asOfLabel, ccySymbol, displayTicker, pct } from '../../lib/market'
import { SafeLink } from '../../chat/format'
import { extras, FIELD_NAME, FIELDS, millions, partFigures, partLines, qualityScore, scoreWords, writePart, yearRanges, yearsWithData, type Business, type Part } from '../business'
import { groupLines, type LiveRow } from '../insiders'
import { KIND_LABEL, type Holder, type InvestorFile } from '../investors'
import { isUSListing } from '../stockResearch'
import { StalePill } from '../ui'
import { MAX_RIVALS, changeWidget, type BusinessMeasure, type SettingsOf } from './core'
import { ExportButton, type Cell } from './export'
import { editWidgets } from './store'
import { useInvestors } from '../view'
import { useBusiness, useInsiderReports, type InsiderReports, type Loaded } from './useBusiness'

type Settings = SettingsOf['business']

const NAME: Record<BusinessMeasure, string> = { statements: 'Long-run accounts', score: 'Quality score', buying: 'Insider and fund buying', rivals: 'Quality side by side' }
const MEANS: Record<BusinessMeasure, string> = {
  statements: 'What the company sold, earned, owned and owed, year by year.',
  score: 'Nine yes-or-no checks on whether the business got stronger last year (the Piotroski F-score).',
  buying: 'Whether the company’s own people, or well-known investors, have been buying.',
  rivals: 'The same nine checks on the company and its rivals.',
}

const day = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const monthYear = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const unit = (ccy: string | null) => `${ccySymbol(ccy).trim()} millions`
const share = (x: number | null) => (x === null ? 'no data' : pct(x * 100, 1).replace('+', ''))

function Mark({ pass }: { pass: boolean | null }) {
  const [sign, colour] = pass === null ? ['—', 'text-faint'] : pass ? ['✓', 'text-up'] : ['✗', 'text-down']
  const word = passWord(pass)
  return <span role="img" aria-label={word} title={word} className={`font-semibold ${colour}`}>{sign}</span>
}
const passWord = (pass: boolean | null) => (pass === null ? 'not checked' : pass ? 'passed' : 'failed')
const inMillions = (v: number | undefined) => (v === undefined ? 'no data' : Number((v / 1e6).toFixed(3)))
const Waiting = ({ why }: { why: string }) => <div className="px-3 pt-2.5">{why === 'loading' ? <span className="ghost block h-8 w-28" aria-label="Loading" /> : <p className="num m-0 text-[12px] text-faint">[NO DATA: {why}]</p>}</div>

function Foot({ b, stale, notes, rows }: { b?: Business | null; stale?: boolean; notes: (string | null | undefined | false)[]; rows?: () => Cell[][] }) {
  return (
    <div className="mt-auto space-y-0.5 px-3 pt-2.5 pb-2.5 text-[10.5px] leading-[15px] text-faint">
      {b && <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-0.5"><span>{b.source} · fetched {asOfLabel(b.asOf)}</span>{stale && <StalePill at={b.asOf} />}</p>}
      {notes.map((n) => n && <p key={n} className="m-0">{n}</p>)}
      <p className="m-0">Research only. Not financial advice.</p>
      {rows && <ExportButton rows={rows} about={[b && `${b.source} · fetched ${asOfLabel(b.asOf)}${stale ? ' (stale)' : ''}`, ...notes]} />}
    </div>
  )
}
/** Why there are only a few years. */
const fewNote = (l: Loaded) => l.business?.source.startsWith('Yahoo') && [l.note, 'Yahoo’s free accounts give only the last four years.'].filter(Boolean).join(' ')

// ---------- long-run accounts ----------

export function Statements({ l }: { l: Loaded }) {
  const b = l.business
  if (!b) return <><Waiting why={l.why ?? 'no accounts'} /><Foot notes={[l.note]} /></>
  const have = yearsWithData(b)
  const newest = [...b.years].reverse()
  const rows = FIELDS.filter((f) => f !== 'shares')
  const gaps = b.years.filter((y) => y.end === null).map((y) => y.year)
  return (
    <>
      <p className="num m-0 px-3 pt-2 text-[13px] text-ink">{have.length} {have.length === 1 ? 'year' : 'years'} of accounts, {have[0]?.year} to {have.at(-1)?.year} · {unit(b.currency)}</p>
      <div className="scroll-quiet mt-1.5 overflow-x-auto" tabIndex={0} role="group" aria-label="Yearly accounts, newest year first">
        <table className="num w-full border-collapse text-[12.5px] whitespace-nowrap">
          <thead>
            <tr className="border-b border-rule text-[10.5px] text-faint">
              <th scope="col" className="sticky left-0 bg-[#08111a] py-1.5 pr-2 pl-3 text-left font-sans font-medium">Year to</th>
              {newest.map((y) => <th key={y.year} scope="col" className="px-2 text-right font-medium last:pr-3">{y.end ? monthYear(y.end) : y.year}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((f) => (
              <tr key={f} className="border-b border-rule/50">
                <th scope="row" className="sticky left-0 bg-[#08111a] py-1.5 pr-2 pl-3 text-left font-sans font-medium text-mute">{FIELD_NAME[f]}</th>
                {newest.map((y) => {
                  const v = y[f]
                  return <td key={y.year} className="px-2 text-right text-ink last:pr-3">{v === undefined ? <span className="text-faint" title={`No ${FIELD_NAME[f].toLowerCase()} for ${y.year} in this source`}>—</span> : millions(v)}</td>
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Foot b={b} stale={l.stale} rows={() => [[`${displayTicker(l.symbol)}, ${unit(b.currency)}: year to`, ...newest.map((y) => y.end ?? y.year)], ...rows.map((f) => [FIELD_NAME[f], ...newest.map((y) => inMillions(y[f]))])]} notes={['— = the source has no figure for that year.', gaps.length > 0 && `Nothing at all for ${yearRanges(gaps)}.`, !!b.salesAdded?.length && `Sales for ${yearRanges(b.salesAdded)} is gross profit plus cost of sales: those reports give no total under a usual name.`, fewNote(l)]} />
    </>
  )
}

// ---------- the score ----------

function PartRow({ p }: { p: Part }) {
  return (
    <li className="flex list-none gap-2.5 border-b border-rule/50 px-3 py-2 last:border-b-0">
      <span className="w-4 shrink-0 text-center text-[14px] leading-[18px]"><Mark pass={p.pass} /></span>
      <div className="min-w-0 flex-1">
        <p className="m-0 flex flex-wrap items-baseline justify-between gap-x-3 text-[12.5px] leading-[18px]"><span className="font-medium text-ink">{p.name}</span><span className="num text-ink">{partFigures(p)}</span></p>
        <p className="m-0 text-[11.5px] leading-[15px] text-mute">{p.rule}</p>
        <p className="num m-0 text-[10.5px] leading-[15px] text-faint">
          {p.used.map((u) => `${FIELD_NAME[u.field]} ${u.year ?? '(year before)'}: ${u.value === undefined ? 'no data' : u.field === 'shares' ? writePart(u.value, 'shares') : millions(u.value)}`).join(' · ')}
        </p>
      </div>
    </li>
  )
}

export function Score({ l }: { l: Loaded }) {
  const b = l.business
  if (!b) return <><Waiting why={l.why ?? 'no accounts'} /><Foot notes={[l.note]} /></>
  const s = qualityScore(b)
  const end = b.years.at(-1)!.end!
  const missing = s.parts.length - s.checked
  return (
    <>
      {s.refused ? <p className="m-0 px-3 pt-2.5 text-[13px] leading-snug text-warn">No score. {s.refused}</p> : (
        <>
          <p className="num m-0 px-3 pt-2 text-[clamp(20px,6vw,28px)] leading-tight font-medium text-ink">{scoreWords(s)}</p>
          <p className="m-0 px-3 text-[12px] leading-snug text-mute">checks passed for the year to {day(end)}, against the year before.{missing > 0 && ` ${missing} ${missing === 1 ? 'has' : 'have'} no data and ${missing === 1 ? 'is' : 'are'} not counted.`}</p>
          <p className="m-0 px-3 pt-0.5 text-[12px] leading-snug text-faint">8 or 9 is usually read as strong, 0 to 2 as weak. Money in {unit(b.currency)}.</p>
          <ul className="m-0 mt-2 border-t border-rule p-0">{s.parts.map((p) => <PartRow key={p.id} p={p} />)}</ul>
        </>
      )}
      <Foot b={b} stale={l.stale} rows={s.refused ? undefined : () => [[`${displayTicker(l.symbol)}: check`, 'Result', 'Rule', 'Figures'], ...s.parts.map((p) => [p.name, passWord(p.pass), p.rule, partFigures(p)]), ['Passed', scoreWords(s), `Year to ${day(end)}`]]} notes={['It says whether the business got better, not whether the share price is right. Not meant for banks, insurers or property trusts.', s.parts.some((p) => p.id === 'shares' && p.pass === false) && 'A rise in shares can be a share split or shares given to staff, not only money raised.', fewNote(l)]} />
    </>
  )
}

// ---------- buying ----------

/** One person's buys or sales from one report become one line, newest first. */
export function insiderTrades(rows: LiveRow[]) {
  const reports = new Map<string, LiveRow[]>()
  for (const r of rows) {
    const k = `${r.url}|${r.owner}`
    reports.set(k, [...(reports.get(k) ?? []), r])
  }
  return [...reports.values()]
    .flatMap((lines) => groupLines(lines).map((t) => ({ ...t, who: lines[0].owner ?? 'Name not given', role: lines[0].role, url: lines[0].url })))
    .sort((a, b) => b.date.localeCompare(a.date))
}

const usd = (x: number) => `US$${x >= 1e9 ? `${(x / 1e9).toFixed(1)}b` : x >= 1e6 ? `${(x / 1e6).toFixed(1)}m` : Math.round(x).toLocaleString('en-AU')}`
const SHOWN = 6

export interface InsiderState {
  data: InsiderReports | null
  error: string | null
}

function Insiders({ symbol, state }: { symbol: string; state: InsiderState | null }) {
  const head = <p className="m-0 px-3 pt-2.5 text-[12px] font-semibold text-ink">The company’s own people</p>
  if (!isUSListing(symbol)) return <>{head}<p className="num m-0 px-3 pt-1 text-[12px] text-faint">[NO DATA: insiders’ trades are free only for US companies]</p></>
  const data = state?.data
  if (!data) return <>{head}<Waiting why={state?.error ?? 'loading'} /></>
  const trades = insiderTrades(data.rows)
  const filed = data.rows.map((r) => r.filed).sort()
  return (
    <>
      {head}
      <p className="m-0 px-3 pt-0.5 text-[11px] leading-snug text-faint">
        From its last {data.read ?? 0} insider reports to the SEC{filed.length ? `, filed ${day(filed[0])} to ${day(filed.at(-1)!)}` : ''}. Buys and sales on the open market only: share awards and option exercises are left out.
        {!!data.unread && ` ${data.unread} more couldn’t be read, so these may be short.`}
      </p>
      {(['buy', 'sell'] as const).map((side) => {
        const list = trades.filter((t) => t.side === side)
        const priced = list.filter((t) => t.value !== null)
        const total = priced.reduce((s, t) => s + t.value!, 0)
        const people = new Set(list.map((t) => t.who)).size
        const unpriced = list.length - priced.length
        return (
          <div key={side} className="px-3 pt-1.5">
            <p className="num m-0 text-[13px] text-ink">
              <span className={side === 'buy' ? 'text-up' : 'text-down'}>{side === 'buy' ? 'Bought' : 'Sold'}</span>{' '}
              {!list.length ? 'none in these reports' : `${priced.length ? `${usd(total)} · ` : ''}${list.length} ${list.length === 1 ? 'trade' : 'trades'} by ${people} ${people === 1 ? 'person' : 'people'}${unpriced ? ` (${unpriced} with no price, not in a total)` : ''}`}
            </p>
            <ul className="m-0 p-0">
              {list.slice(0, SHOWN).map((t, i) => (
                <li key={i} className="num flex list-none flex-wrap justify-between gap-x-3 border-b border-rule/40 py-1 text-[11.5px] last:border-b-0">
                  <span className="min-w-0 wrap-anywhere text-mute"><SafeLink url={t.url}>{t.who}</SafeLink>{t.role ? `, ${t.role}` : ''}</span>
                  <span className="text-ink">{day(t.date)} · {t.value === null ? 'price not given' : usd(t.value)}</span>
                </li>
              ))}
            </ul>
            {list.length > SHOWN && <p className="m-0 text-[11px] text-faint">and {list.length - SHOWN} more</p>}
          </div>
        )
      })}
    </>
  )
}

const moved = (h: Holder) => (!h.change ? 'no comparison' : h.change.kind === 'new' ? 'new' : h.change.kind === 'same' ? 'unchanged' : `${h.change.kind === 'added' ? 'added' : 'cut'} ${Math.abs(h.change.pct ?? 0)}%`)
const ORDER = ['new', 'added', 'cut', 'same']
const order = (h: Holder) => (h.change ? ORDER.indexOf(h.change.kind) : ORDER.length)

export interface FundState {
  file: InvestorFile | null
  error: string | null
}

function Funds({ symbol, state: { file, error } }: { symbol: string; state: FundState }) {
  const n = file?.names[symbol]
  const why = !file ? error ?? 'loading' : !n ? 'the job only looks at shares you hold or watch, and this one isn’t in its last run' : !n.holders.length ? n.why ?? file.note ?? 'no big investor found holding it' : null
  const holders = n?.holders ?? []
  const count = (kind: string) => holders.filter((h) => h.change?.kind === kind).length
  return (
    <div className="mt-2.5 border-t border-rule pt-2">
      <p className="m-0 px-3 text-[12px] font-semibold text-ink">Big investors</p>
      {why ? (why === 'loading' ? <Waiting why={why} /> : <p className="num m-0 px-3 pt-1 text-[12px] text-faint">[NO DATA: {why}]</p>) : (
        <div className="px-3">
          <p className="num m-0 pt-0.5 text-[13px] text-ink">Of {holders.length} shown that hold it: {count('new')} new, {count('added')} added, {count('cut')} cut</p>
          <p className="m-0 text-[11px] leading-snug text-faint">{file!.period ? `What they held on ${day(file!.period)}, against the quarter before. ` : ''}Reports arrive up to 45 days late, and only a handful of managers are shown, not every fund.</p>
          <ul className="m-0 p-0">
            {[...holders].sort((a, b) => order(a) - order(b)).map((h) => (
              <li key={h.cik} className="num flex list-none flex-wrap justify-between gap-x-3 border-b border-rule/40 py-1 text-[11.5px] last:border-b-0">
                <span className="min-w-0 wrap-anywhere text-mute"><SafeLink url={h.url}>{h.name}</SafeLink> · {KIND_LABEL[h.kind]}</span>
                <span className="text-ink">{moved(h)} · {usd(h.value)} · filed {day(h.filed)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** Every trade and holder on screen (and those folded under "and more"), for the spreadsheet. */
export function buyingRows(symbol: string, insiders: InsiderState | null, funds: FundState): Cell[][] {
  const data = isUSListing(symbol) ? insiders?.data : null
  const holders = funds.file?.names[symbol]?.holders ?? []
  return [
    ...(data ? [['The company’s own people'], ['Bought or sold', 'Date', 'Person', 'Role', 'Value (US$)', 'Report'], ...insiderTrades(data.rows).map((t) => [t.side === 'buy' ? 'Bought' : 'Sold', t.date, t.who, t.role, t.value === null ? 'price not given' : Math.round(t.value), t.url])] : []),
    ...(data && holders.length ? [[]] : []),
    ...(holders.length ? [['Big investors'], ['Investor', 'Kind', 'Change', 'Value (US$)', 'Filed', 'Report'], ...holders.map((h) => [h.name, KIND_LABEL[h.kind], moved(h), Math.round(h.value), h.filed, h.url])] : []),
  ]
}

export function BuyingView({ symbol, insiders, funds }: { symbol: string; insiders: InsiderState | null; funds: FundState }) {
  return (
    <>
      <Insiders symbol={symbol} state={insiders} />
      <Funds symbol={symbol} state={funds} />
      <Foot rows={insiders?.data || funds.file?.names[symbol]?.holders.length ? () => buyingRows(symbol, insiders, funds) : undefined} notes={[insiders?.data && `Insiders: SEC EDGAR Form 4 · fetched ${asOfLabel(insiders.data.asOf)}`, funds.file && `Big investors: SEC 13F reports · gathered ${asOfLabel(funds.file.built)}`, 'People sell for many reasons (tax, a house); a buy with their own money says more.']} />
    </>
  )
}
function Buying({ symbol }: { symbol: string }) {
  return <BuyingView symbol={symbol} insiders={useInsiderReports(symbol)} funds={useInvestors()} />
}

// ---------- side by side ----------

/** The rivals box: saves when he leaves it or presses Enter. Escape puts back what was there. */
function RivalsBox({ value, onSave }: { value: string; onSave: (text: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const cancel = useRef(false)
  return (
    <input className="field num w-full min-w-0 px-2! py-1! text-[13px] pointer-coarse:min-h-10 pointer-coarse:text-[16px]" aria-label="Rivals, tickers with commas between" autoComplete="off" autoCapitalize="characters" spellCheck={false}
      value={draft ?? value} onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key !== 'Escape') return
        e.stopPropagation()
        cancel.current = true
        e.currentTarget.blur()
      }}
      onBlur={() => {
        if (!cancel.current && draft !== null && draft.trim() !== value) onSave(draft.trim())
        cancel.current = false
        setDraft(null)
      }} />
  )
}

export function Rivals({ id, s, all }: { id: string; s: Settings; all: Loaded[] }) {
  const cols = all.map((l) => ({ l, b: l.business, s: l.business && qualityScore(l.business), x: l.business && extras(l.business) }))
  const setRivals = (text: string) => {
    const list = [...new Set(text.toUpperCase().split(/[\s,]+/).filter(Boolean))]
    void editWidgets((f, who) => changeWidget(f, id, { settings: { rivals: list.length ? list : undefined } }, who))
  }
  type Col = (typeof cols)[number]
  const row = (label: string, cell: (c: Col) => React.ReactNode, strong = false) => (
    <tr key={label} className="border-b border-rule/50 align-top">
      <th scope="row" className="sticky left-0 w-24 min-w-24 max-w-28 bg-[#08111a] py-1.5 pr-2 pl-3 text-left font-sans text-[11.5px] leading-[15px] font-medium whitespace-normal text-mute">{label}</th>
      {cols.map((c, i) => <td key={c.l.symbol} className={`px-2 py-1.5 text-right last:pr-3 ${strong ? 'text-[15px] font-medium' : ''} ${i === 0 ? 'bg-arc/10' : ''}`}>{c.b ? cell(c) : <span className="text-faint">{c.l.why === 'loading' ? '…' : '—'}</span>}</td>)}
    </tr>
  )
  const parts = cols.find((c) => c.s)?.s?.parts ?? []
  const oldest = cols.flatMap((c) => c.b?.asOf ?? []).sort()[0]
  const sheet = (): Cell[][] => {
    const each = (label: string, cell: (c: Col) => Cell) => [label, ...cols.map((c) => (c.b ? cell(c) : `NO DATA: ${c.l.why}`))]
    const pc = (x: number | null | undefined) => (x === null || x === undefined ? 'no data' : Number((x * 100).toFixed(2)))
    return [
      ['Check', ...cols.map((c) => displayTicker(c.l.symbol))],
      each('Passed', (c) => (c.s!.refused ? 'not scored' : `${c.s!.points} of ${c.s!.checked}`)),
      ...parts.map((p, k) => each(p.name, (c) => (c.s!.refused ? 'not scored' : `${passWord(c.s!.parts[k].pass)}: ${partFigures(c.s!.parts[k])}`))),
      each('Net margin (%)', (c) => pc(c.x!.netMargin)),
      each('Sales growth a year (%)', (c) => pc(c.x!.growth?.rate)),
    ]
  }
  return (
    <>
      <div className="scroll-quiet mt-1.5 overflow-x-auto" tabIndex={0} role="group" aria-label="Quality checks side by side">
        <table className="num w-full border-collapse text-[12px] whitespace-nowrap text-ink">
          <thead>
            <tr className="border-b border-rule text-[11.5px]">
              <th scope="col" className="sticky left-0 bg-[#08111a] py-1.5 pr-2 pl-3 text-left font-sans text-[10.5px] font-medium text-faint">Check</th>
              {cols.map((c) => <th key={c.l.symbol} scope="col" className="px-2 text-right font-sans font-semibold last:pr-3">{displayTicker(c.l.symbol)}</th>)}
            </tr>
          </thead>
          <tbody>
            {row('Passed', (c) => (c.s!.refused ? <span className="text-[11px] text-faint">not scored</span> : <>{c.s!.points} of {c.s!.checked}</>), true)}
            {parts.map((p, k) => row(p.name, (c) => (
              <>
                {c.s!.refused ? <span className="text-faint">—</span> : <Mark pass={c.s!.parts[k].pass} />}
                {partLines(c.s!.parts[k]).map((line) => <span key={line} className="block text-[10.5px] leading-[14px] text-mute">{line}</span>)}
              </>
            )))}
            {row('Net margin', (c) => share(c.x!.netMargin))}
            {row('Sales growth a year', (c) => (c.x!.growth ? <>{share(c.x!.growth.rate)}<span className="block text-[10.5px] leading-[14px] text-mute">over {c.x!.growth.years} {c.x!.growth.years === 1 ? 'year' : 'years'}</span></> : <span className="text-faint">no data</span>))}
            {row('Year to', (c) => (c.b!.years.at(-1)?.end ? monthYear(c.b!.years.at(-1)!.end!) : '—'))}
            {row('Money in millions of', (c) => c.b!.currency ?? '—')}
            {row('Accounts from', (c) => (c.b!.source.startsWith('SEC') ? 'SEC' : 'Yahoo'))}
          </tbody>
        </table>
      </div>
      {parts.length > 0 && <p className="m-0 px-3 pt-1.5 text-[11px] leading-snug text-faint">✓ passed · ✗ failed · — not checked. What earns each point: {parts.map((p) => `${p.name.toLowerCase()} = ${p.rule.toLowerCase()}`).join('; ')}.</p>}
      {cols.map((c) => !c.b && c.l.why !== 'loading' && <p key={c.l.symbol} className="m-0 px-3 pt-1 text-[11px] leading-snug text-faint">{displayTicker(c.l.symbol)}: [NO DATA: {c.l.why}]</p>)}
      {cols.map((c) => c.s?.refused && <p key={c.l.symbol} className="m-0 px-3 pt-1 text-[11px] leading-snug text-warn">{displayTicker(c.l.symbol)}: {c.s.refused}</p>)}
      <div className="px-3 pt-2">
        <p className="m-0 mb-0.5 text-[11.5px] text-ink">Rivals <span className="text-faint">(up to {MAX_RIVALS} tickers, similar size and business)</span></p>
        <RivalsBox value={(s.rivals ?? []).join(', ')} onSave={setRivals} />
      </div>
      <Foot rows={cols.some((c) => c.b) ? sheet : undefined} notes={[oldest && `Accounts from SEC EDGAR or Yahoo Finance, oldest fetched ${asOfLabel(oldest)}.`, cols.some((c) => c.l.stale) && 'Some accounts could not be refreshed: the last good copy is shown.', !s.rivals?.length && 'No rivals yet: add 3 or 4 above.']} />
    </>
  )
}

// ---------- the widget ----------

function FromAccounts({ id, s }: { id: string; s: Settings }) {
  const all = useBusiness(s)
  return s.measure === 'statements' ? <Statements l={all[0]} /> : s.measure === 'score' ? <Score l={all[0]} /> : <Rivals id={id} s={s} all={all} />
}

export function BusinessWidget({ id, s }: { id: string; s: Settings }) {
  return (
    <>
      <p className="m-0 px-3 pt-1 text-[12px] text-mute">{displayTicker(s.symbol)} · {NAME[s.measure]}</p>
      <p className="m-0 px-3 pt-0.5 text-[12.5px] leading-snug text-ink">{MEANS[s.measure]}</p>
      {s.measure === 'buying' ? <Buying symbol={s.symbol} /> : <FromAccounts id={id} s={s} />}
    </>
  )
}
