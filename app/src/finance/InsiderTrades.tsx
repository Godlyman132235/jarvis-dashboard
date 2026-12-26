// Who bought and sold: politicians and company insiders in one list, sorted into groups. Used in three
// places with the same rows (insiders.ts): the Portfolio page, the home card (compact) and each stock page.
import { Fragment, useId, useMemo, useState, type ReactNode } from 'react'
import { asOfLabel, compact, full, num } from '../lib/market'
import { filterRows, GROUPS, groupCounts, groupOne, shortAmount, type Filter, type Group, type Row } from './insiders'
import { Box, Head, NoData } from './ui'
import { stockNext } from './data'
import { useInsiders, useMyTickers, useReasons } from './useInsiders'
import { LABEL, noneFound, reasonKey, type Reason, type ReasonsFile } from './reasons'
import Congress from './Congress'

type Tab = Group | 'all'
const TONE = { buy: 'text-up', sell: 'text-down', other: 'text-mute' }
const ARROW = { buy: '▲ ', sell: '▼ ', other: '' }

const Chip = ({ on, onClick, children, label }: { on: boolean; onClick: () => void; children: ReactNode; label?: string }) => (
  <button type="button" aria-pressed={on} aria-label={label} onClick={onClick}
    className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[12px] whitespace-nowrap pointer-coarse:py-1.5 ${on ? 'border-arc/50 bg-arc/[0.1] text-ink' : 'border-rule text-mute hover:text-ink'}`}>
    {children}
  </button>
)

/** Politicians · CEOs · ... with how many trades each has. Empty groups are left out, except the one picked. */
export function GroupTabs({ rows, value, onChange }: { rows: Row[]; value: Tab; onChange: (t: Tab) => void }) {
  const n = useMemo(() => groupCounts(rows), [rows])
  return (
    <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Who traded">
      {[{ id: 'all' as Tab, label: 'All' }, ...GROUPS].map((g) =>
        n[g.id] || g.id === 'all' || value === g.id ? (
          <Chip key={g.id} on={value === g.id} onClick={() => onChange(g.id)}>{g.label} <span className="num text-[11px] text-faint">{full(n[g.id])}</span></Chip>
        ) : null,
      )}
    </div>
  )
}

/** The size of a trade in words: exact dollars, a politician's range, or why there is none. */
function Size({ r, short = false }: { r: Row; short?: boolean }) {
  if (r.amount) return <span title="Politicians report a range, not an exact amount">{short ? shortAmount(r.amount) : r.amount}</span>
  if (r.value !== null) return <span title={`US$${full(Math.round(r.value))}`}>US${compact(r.value)}</span>
  if (r.group === 'politician') return <NoData reason="amount unreadable" />
  return short ? <span className="text-faint">{r.shares !== null ? `${compact(r.shares)} shares` : '—'}</span> : <span className="text-faint" title="The report gives no price for this line">—</span>
}

/** What was found for a trade: public facts, each with its date and link. No entry = not looked up, so nothing is said. */
function ReasonList({ list }: { list: Reason[] }) {
  return (
    <ul className="m-0 space-y-0.5 p-0">
      {list.map((x) => (
        <li key={x.url + x.text} className="list-none break-words">
          {x.text} <a className="num whitespace-nowrap text-arc-hot hover:underline" href={x.url} target="_blank" rel="noreferrer" title="Open the public source">{x.date} ↗</a>
        </li>
      ))}
    </ul>
  )
}

/** The rows that carry a reasons line: one per trade, under its last line (a stock page lists a report line by line). */
function reasonLines(rows: Row[], file: ReasonsFile | null): Map<string, Reason[]> {
  const last = new Map<string, string>()
  for (const r of rows) {
    const k = reasonKey(r)
    if (k && file?.trades[k]) last.set(k, r.key)
  }
  return new Map([...last].map(([k, row]) => [row, file!.trades[k]]))
}

/** One table for every place. `onOpen` makes tickers tappable; a stock's own page leaves the ticker out. */
export function InsiderTable({ rows, onOpen, held = false }: { rows: Row[]; onOpen?: (ticker: string) => void; held?: boolean }) {
  const th = 'px-2 py-1.5 font-medium'
  const why = reasonLines(rows, useReasons())
  const cols = 6 + (onOpen ? 1 : 0) + (held ? 1 : 0)
  return (
    <div className="scroll-quiet overflow-x-auto [container-type:inline-size]">
      <table className={`num w-full border-collapse text-[12px] ${onOpen ? 'min-w-[720px]' : 'min-w-[620px]'}`}>
        <thead className="bg-[#08111a]">
          <tr className="border-b border-rule text-[10.5px] text-faint">
            <th scope="col" className={`${th} pl-3 text-left`}>Reported</th>
            {onOpen && <th scope="col" className={`${th} text-left`}>Stock</th>}
            <th scope="col" className={`${th} text-left`}>Who</th>
            <th scope="col" className={`${th} text-left`}>Trade</th>
            <th scope="col" className={`${th} text-left`}>Traded</th>
            <th scope="col" className={`${th} text-right`}>Amount</th>
            <th scope="col" className={`${th} text-right`}>Shares × price</th>
            {held && <th scope="col" className={`${th} pr-3 text-right`}>Held after</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <Fragment key={r.key}>
            <tr className={`align-top hover:bg-white/[0.03] ${why.has(r.key) ? '' : 'border-b border-rule/50'}`}>
              <td className="py-1 pl-3 text-left whitespace-nowrap"><a href={r.url} target="_blank" rel="noreferrer" className="text-mute underline-offset-2 hover:text-arc-hot hover:underline" title="Open the official report">{r.filed}</a></td>
              {onOpen && (
                <td className="max-w-[200px] px-2 text-left">
                  {r.ticker ? <button className="text-arc-hot hover:underline" onClick={() => onOpen(r.ticker!)} aria-label={`Open ${r.ticker}`}>{r.ticker}</button> : !r.company && <NoData reason="no stock name in report" />}
                  {r.company && <span className="block truncate font-sans text-[11px] text-faint" title={r.company}>{r.company}</span>}
                </td>
              )}
              <td className="max-w-[240px] px-2 text-left font-sans">
                <span className="block truncate text-ink" title={r.who ?? undefined}>{r.who ?? <NoData reason="name unreadable" />}</span>
                <span className="block truncate text-[11px] text-faint" title={r.role ?? undefined}>{r.role ?? groupOne(r.group)}</span>
              </td>
              <td className={`px-2 text-left font-sans ${TONE[r.side]}`}>
                <span className="whitespace-nowrap"><span aria-hidden>{ARROW[r.side]}</span>{r.what}</span>
                {r.note && <span className="block max-w-[220px] text-[11px] text-faint">{r.note}</span>}
              </td>
              <td className="px-2 text-left whitespace-nowrap text-mute">{r.date ?? <NoData reason="date unreadable" />}</td>
              <td className="px-2 text-right whitespace-nowrap text-ink"><Size r={r} /></td>
              <td className="px-2 text-right whitespace-nowrap text-mute">{r.group === 'politician' ? <span className="text-faint" title="Politicians report only a dollar range">range only</span> : `${r.shares !== null ? full(Math.round(r.shares)) : '—'}${r.price !== null && r.price > 0 ? ` × ${num(r.price)}` : ''}`}</td>
              {held && <td className="pr-3 pl-2 text-right text-mute">{r.after !== null ? compact(r.after) : '—'}</td>}
            </tr>
            {why.has(r.key) && (
              <tr className="border-b border-rule/50">
                <td colSpan={cols} className="p-0">
                  {/* stays in view while a narrow screen scrolls the table sideways */}
                  <div className="sticky left-0 w-[100cqw] max-w-[760px] px-3 pb-1.5 font-sans text-[11px] normal-nums tracking-normal text-mute">
                    <span className="text-faint">{LABEL}{why.get(r.key)!.length ? '' : `: ${noneFound(r.group)}`}</span>
                    <ReasonList list={why.get(r.key)!} />
                  </div>
                </td>
              </tr>
            )}
            </Fragment>
          ))}
        </tbody>
      </table>
      {why.size > 0 && <p className="sticky left-0 m-0 w-[100cqw] px-3 py-1.5 font-sans text-[11px] normal-nums tracking-normal text-faint">Public facts, not known motives. Notes (a trading plan, tax, the filer’s own words) are from the trade report itself, filed after the trade. Company results (up to 30 days) and announcements (up to 14 days) are from before it. A committee seat is as listed on the date shown, which can be after the trade. News is mostly not checked: a headline shows only if the app still had one from before the trade, and it keeps about two days. Looked up for stocks you hold or watch and the largest other trades; no reasons line means not looked up.</p>}
    </div>
  )
}

/** Why part of the list is missing or incomplete, in plain words. Never silent. */
export function InsiderGaps({ s, group = 'all' }: { s: ReturnType<typeof useInsiders>; group?: Tab }) {
  const c = s.company, p = s.politicians
  const out: string[] = []
  if (group !== 'politician') {
    if (c.error) out.push(`company insiders: ${c.error}`)
    if (c.file?.note) out.push(`company insiders: ${c.file.note}`)
    if (c.file?.unread) out.push(`${full(c.file.unread)} company reports could not be read in the last run`)
  }
  if (s.reasonsError) out.push(`possible reasons: ${s.reasonsError}`)
  else if (s.reasons?.note) out.push(`possible reasons: ${s.reasons.note}`)
  if (group === 'all' || group === 'politician') {
    if (p.error) out.push(`politicians: ${p.error}`)
    if (p.file?.note) out.push(`politicians: ${p.file.note}`)
    if (p.file?.unread) out.push(`${full(p.file.unread)} House reports could not be read in the last run`)
    const paper = p.file?.reports.filter((r) => r.scanned).length ?? 0
    if (paper) out.push(`${full(paper)} House reports are scanned paper with no text to read; the PDFs are on the Portfolio page under Politicians → Reports and PDFs`)
  }
  const seen = [...new Set(out)]
  return seen.length ? <>{seen.map((t) => <p key={t} className="m-0">[NO DATA: {t}]</p>)}</> : null
}

const sourceLine = (s: ReturnType<typeof useInsiders>) => {
  const built = s.company.file?.built ?? s.politicians.file?.built
  return `SEC Form 4 + US House Clerk${built ? ` · updated ${asOfLabel(built)}` : ''}`
}

/** The Portfolio page's list. */
export default function InsiderTrades({ onOpen }: { onOpen: (s: string) => void }) {
  const s = useInsiders()
  const mine = useMyTickers()
  const [group, setGroup] = useState<Tab>('all')
  const [side, setSide] = useState<Filter['side']>('all')
  const [onlyMine, setOnlyMine] = useState(false)
  const [q, setQ] = useState('')
  const [n, setN] = useState(15)
  const [reports, setReports] = useState(false)
  // counts follow the other filters, so a tab never promises trades it will not show
  const base = useMemo(() => filterRows(s.all, { group: 'all', side, q, only: onlyMine ? mine : null }), [s.all, side, q, onlyMine, mine])
  const list = useMemo(() => filterRows(base, { group, side: 'all', q: '', only: null }), [base, group])
  const pick = (f: () => void) => { f(); setN(15) }
  const showReports = group === 'politician' && reports
  const from = s.company.file?.from
  return (
    <Box label="Insider trades">
      <Head title="Insider trades" source={sourceLine(s)}>
        <input className="field num h-7! w-56! py-0! text-[12px]" placeholder="Find a person or stock…" value={q} onChange={(e) => pick(() => setQ(e.target.value))} aria-label="Find a person or stock" />
      </Head>
      <div className="space-y-2 border-b border-rule px-3 py-2">
        <GroupTabs rows={base} value={group} onChange={(g) => pick(() => setGroup(g))} />
        <div className="flex flex-wrap items-center gap-1">
          <Chip on={side === 'all'} onClick={() => pick(() => setSide('all'))}>Buys and sales</Chip>
          <Chip on={side === 'buy'} onClick={() => pick(() => setSide('buy'))}>▲ Buys</Chip>
          <Chip on={side === 'sell'} onClick={() => pick(() => setSide('sell'))}>▼ Sales</Chip>
          <span aria-hidden className="mx-1 h-4 w-px bg-rule" />
          <Chip on={onlyMine} onClick={() => pick(() => setOnlyMine(!onlyMine))}>My stocks only</Chip>
          {group === 'politician' && <Chip on={reports} onClick={() => setReports(!reports)}>Reports and PDFs</Chip>}
        </div>
      </div>
      {showReports ? <Congress bare /> : list.length ? (
        <>
          <InsiderTable rows={list.slice(0, n)} onOpen={onOpen} />
          {list.length > n && <button className="min-h-9 w-full border-t border-rule text-[12px] text-mute hover:text-ink pointer-coarse:min-h-11" onClick={() => setN(n + 50)}>Show more ({full(list.length - n)} left)</button>}
        </>
      ) : s.loading && !s.all.length ? (
        <div className="space-y-2 p-3" role="status" aria-label="Loading insider trades"><div className="ghost h-3 w-2/3" /><div className="ghost h-3 w-1/2" /></div>
      ) : (
        <p className="m-0 px-3 py-3 text-[13px] text-faint">{s.all.length ? 'No trades match these filters.' : 'No trades to show yet.'}</p>
      )}
      <div className="space-y-1 border-t border-rule px-3 py-2 text-[11px] text-faint">
        <InsiderGaps s={s} group={group} />
        <p className="m-0">Company insiders{from ? ` since ${from}` : ''}: open-market buys and sales, reported within 2 business days. Politicians: US House members, last 12 months, reported up to 45 days late, as dollar ranges.</p>
        <p className="m-0">Only executives, directors and owners of 10% or more have to report, so ordinary employees’ trades are not public.</p>
        <p className="m-0">[NO DATA: US Senate reports sit behind a terms page: <a className="text-arc-hot hover:underline" href="https://efdsearch.senate.gov/search/home/" target="_blank" rel="noreferrer">efdsearch.senate.gov</a>] · [NO DATA: Australian MPs don’t disclose trades; their register lists shareholdings only]</p>
        <p className="m-0">Research only. Not financial advice.</p>
      </div>
    </Box>
  )
}

/** The home card: the same trades, one line each. A tap on a ticker opens that stock's page. `picked` = the line picked on the portfolio chart. */
export function InsiderList({ picked, onOpen }: { picked: string | null; onOpen: () => void }) {
  const s = useInsiders()
  const [group, setGroup] = useState<Tab>('all')
  const id = useId()
  const base = useMemo(() => (picked ? filterRows(s.all, { group: 'all', side: 'all', q: '', only: new Set([picked.replace(/\./g, '-')]) }) : s.all), [s.all, picked])
  const list = useMemo(() => filterRows(base, { group, side: 'all', q: '', only: null }).slice(0, 30), [base, group])
  const why = reasonLines(list, useReasons())
  return (
    <>
      <div className="pb-1"><GroupTabs rows={base} value={group} onChange={setGroup} /></div>
      <ul aria-labelledby={id} className="scroll-quiet m-0 min-h-0 flex-1 divide-y divide-rule/70 overflow-y-auto p-0">
        {list.map((r) => (
          <li key={r.key} className="list-none py-1.5">
           <div className="flex items-baseline gap-2 text-[12.5px]">
            <span className={`w-10 shrink-0 text-[11.5px] ${TONE[r.side]}`}>{r.side === 'other' ? '■' : ARROW[r.side]}{r.side === 'buy' ? 'Buy' : r.side === 'sell' ? 'Sale' : ''}</span>
            {r.ticker
              ? <button className="num w-14 shrink-0 text-left text-arc-hot hover:underline" onClick={() => { stockNext(r.ticker!); onOpen() }} title={r.company ?? undefined}>{r.ticker}</button>
              : <span className="w-14 shrink-0 truncate text-[11.5px] text-faint" title={`${r.company ?? 'Name unreadable'} (no ticker in the report)`}>{r.company ?? '—'}</span>}
            <span className="min-w-0 flex-1 truncate text-ink" title={`${r.who ?? ''}${r.role ? `, ${r.role}` : ''}`}>{r.who}<span className="text-faint"> · {r.group === 'politician' ? 'Politician' : r.role ?? groupOne(r.group)}</span></span>
            <span className="num shrink-0 text-right text-[11.5px] text-mute"><Size r={r} short /></span>
            <a className="num hidden shrink-0 text-[11px] text-faint hover:text-arc-hot sm:inline" href={r.url} target="_blank" rel="noreferrer" title="Open the official report">{r.filed.slice(5)}</a>
           </div>
           {why.has(r.key) && (why.get(r.key)!.length ? (
             <details className="pl-12 text-[11px] text-mute">
               <summary className="cursor-pointer text-faint hover:text-ink pointer-coarse:py-1">{LABEL} ({why.get(r.key)!.length})</summary>
               <ReasonList list={why.get(r.key)!} />
             </details>
           ) : <p className="m-0 pl-12 text-[11px] text-faint">{LABEL}: {noneFound(r.group)}</p>)}
          </li>
        ))}
        {!list.length && <li className="empty list-none py-4">{s.loading && !s.all.length ? 'Loading insider trades…' : picked ? `No insider trades in ${picked} on file.` : 'No insider trades to show yet.'}</li>}
      </ul>
      <div className="border-t border-rule/70 pt-1.5 text-[10.5px] text-faint" id={id}>
        {sourceLine(s)} · Research only. Not financial advice.
        {(!s.company.rows.length || !s.politicians.rows.length) && !s.loading && <InsiderGaps s={s} />}
      </div>
    </>
  )
}
