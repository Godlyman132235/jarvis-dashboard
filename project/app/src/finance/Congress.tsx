// Politicians' trades: US House members' periodic transaction reports, from the House Clerk.
import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { apiUrl } from '../lib/api'
import { todayPerth } from '../lib/dates'
import { asOfLabel } from '../lib/market'
import { mostActive, parseHouseIndex, unzipXml, type Filing } from './houseIndex'
import { amountLabel, filingYear, KIND_LABEL, OWNER_LABEL, ptrPath, readPtrAnswer, type PtrAnswer } from './houseTrades'
import { Box, Head, NoData } from './ui'

type State = { filings: Filing[]; at: string } | { error: string } | null
const KEY = 'jarvis.house.v1'
let memo: { filings: Filing[]; at: string } | null = null

async function loadYear(year: number): Promise<Filing[]> {
  const res = await fetch(apiUrl(`/api/house/fd?year=${year}`), { cache: 'no-store' })
  if (!res.ok) throw new Error(`House index ${res.status}`)
  return parseHouseIndex(await unzipXml(new Uint8Array(await res.arrayBuffer())))
}

// One report's trades, read from its PDF by /api/house/ptr the first time a row is opened.
const ptrMemo = new Map<string, PtrAnswer>()

async function loadTrades(f: Filing): Promise<PtrAnswer> {
  const hit = ptrMemo.get(f.docId)
  if (hit) return hit
  const year = filingYear(f.url)
  if (year === null) throw new Error('unusual PDF link')
  const res = await fetch(apiUrl(ptrPath(year, f.docId)))
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) throw new Error((body as { error?: string } | null)?.error ?? `reader ${res.status}`)
  const a = readPtrAnswer(body)
  ptrMemo.set(f.docId, a)
  return a
}

function Trades({ f }: { f: Filing }) {
  const [s, setS] = useState<{ a: PtrAnswer } | { error: string } | null>(() => {
    const hit = ptrMemo.get(f.docId)
    return hit ? { a: hit } : null
  })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (ptrMemo.has(f.docId)) return
    let live = true
    loadTrades(f).then(
      (a) => live && setS({ a }),
      (e: Error) => live && setS({ error: e.message }),
    )
    return () => {
      live = false
    }
  }, [f, attempt])

  if (!s)
    return (
      <div className="space-y-2 px-3 py-3" role="status" aria-label="Reading the PDF">
        <div className="ghost h-3 w-2/3" />
        <div className="ghost h-3 w-1/2" />
      </div>
    )
  if ('error' in s)
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
        <NoData reason={`this report could not be read (${s.error})`} />
        <button className="text-[11px] text-mute underline hover:text-ink" onClick={() => { setS(null); setAttempt(attempt + 1) }}>Try again</button>
        <a className="text-[11px] text-arc-hot hover:underline" href={f.url} target="_blank" rel="noreferrer">Open the PDF</a>
      </div>
    )
  const { a } = s
  return (
    <div className="px-3 py-2">
      {a.scanned ? (
        <p className="m-0"><NoData reason="scanned report" /> <span className="text-[11px] text-faint">This is a paper report, a picture with no text to read. Open the PDF to see its trades.</span></p>
      ) : !a.trades.length ? (
        <p className="m-0"><NoData reason="no trade lines found in this report" /></p>
      ) : (
        <div className="scroll-quiet overflow-x-auto">
          <table className="num w-full min-w-[640px] border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-rule text-[10.5px] text-faint">
                <th scope="col" className="py-1 pr-2 text-left font-medium">Ticker</th>
                <th scope="col" className="px-2 text-left font-medium">Asset</th>
                <th scope="col" className="px-2 text-left font-medium">Trade</th>
                <th scope="col" className="px-2 text-left font-medium">Traded</th>
                <th scope="col" className="px-2 text-right font-medium">Amount (range)</th>
                <th scope="col" className="pl-2 text-left font-medium">Owner</th>
              </tr>
            </thead>
            <tbody>
              {a.trades.map((t, i) => {
                const kind = t.type ? KIND_LABEL[t.type] : null
                const amount = amountLabel(t.amount)
                const note = [t.description, t.comments].filter(Boolean).join(' · ')
                return (
                  <tr key={i} className="border-b border-rule/50 align-top">
                    <td className="py-1 pr-2 text-left text-ink">{t.ticker ?? <NoData reason="no ticker in report" />}</td>
                    <td className="px-2 text-left font-sans text-mute">
                      {t.asset ?? <NoData reason="asset name unreadable" />}
                      {t.assetType && <span className="num ml-1 text-[10.5px] text-faint" title="House asset type code">[{t.assetType}]</span>}
                      {note && <span className="block text-[11px] text-faint">{note}</span>}
                    </td>
                    <td className="px-2 text-left whitespace-nowrap">
                      {kind ? <span className={kind.tone}><span aria-hidden className="mr-0.5 text-[0.8em]">{kind.arrow}</span>{kind.word}</span> : <NoData reason={t.typeCode ? `unknown type “${t.typeCode}”` : 'type unreadable'} />}
                    </td>
                    <td className="px-2 text-left whitespace-nowrap text-mute">{t.date ?? <NoData reason="date unreadable" />}</td>
                    <td className="px-2 text-right whitespace-nowrap text-ink" title={t.amountText ?? undefined}>{amount ?? <NoData reason="amount unreadable" />}</td>
                    <td className="pl-2 text-left whitespace-nowrap text-faint">{t.owner ? OWNER_LABEL[t.owner] : <NoData reason="owner unreadable" />}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="m-0 mt-1.5 text-[10.5px] text-faint">
        Source: <a className="text-arc-hot hover:underline" href={a.source} target="_blank" rel="noreferrer">House Clerk report PDF {a.doc}</a> · read {asOfLabel(a.fetched)} · amounts are ranges the member reported, not exact dollars
      </p>
    </div>
  )
}

const Bare = ({ children, label }: { children: ReactNode; label?: string }) => <div role="group" aria-label={label}>{children}</div>

function useHouse(): (State & { stale?: boolean }) | null {
  const [s, setS] = useState<(State & { stale?: boolean }) | null>(() => {
    if (memo) return memo
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null')
      return saved ? { ...saved, stale: true } : null
    } catch {
      return null
    }
  })
  useEffect(() => {
    if (memo && Date.now() - Date.parse(memo.at) < 3 * 3600_000) return
    const y = Number(todayPerth().slice(0, 4))
    // early in the year, last year's reports still matter
    const years = Number(todayPerth().slice(5, 7)) <= 2 ? [y, y - 1] : [y]
    Promise.all(years.map(loadYear))
      .then((lists) => {
        memo = { filings: lists.flat().sort((a, b) => (a.filed < b.filed ? 1 : -1)), at: new Date().toISOString() }
        try {
          localStorage.setItem(KEY, JSON.stringify(memo))
        } catch {
          /* storage full */
        }
        setS(memo)
      })
      .catch((e) => setS((cur) => (cur && 'filings' in cur ? { ...cur, stale: true } : { error: (e as Error).message })))
  }, [])
  return s
}

/** The House's own report list. `bare` = shown inside the Insider trades box (Politicians → Reports and PDFs). */
export default function Congress({ bare = false }: { bare?: boolean }) {
  const Frame = bare ? Bare : Box
  const s = useHouse()
  const [q, setQ] = useState('')
  const [n, setN] = useState(8)
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const toggle = (id: string) =>
    setOpen((cur) => {
      const next = new Set(cur)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const list = useMemo(() => {
    if (!s || !('filings' in s)) return []
    const t = q.trim().toLowerCase()
    return t ? s.filings.filter((f) => `${f.name} ${f.district}`.toLowerCase().includes(t)) : s.filings
  }, [s, q])
  const active = useMemo(() => (s && 'filings' in s ? mostActive(s.filings, todayPerth()).slice(0, 8) : []), [s])

  return (
    <Frame label="Politicians’ reports">
      <Head title="Politicians’ reports · US House" source={s && 'filings' in s ? `House Clerk financial disclosures · fetched ${asOfLabel(s.at)}${s.stale ? ' (stale)' : ''}` : 'House Clerk financial disclosures'}>
        <input className="field num h-7! w-48! py-0! text-[12px]" placeholder="Find a member or state…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Find a member or state" />
      </Head>
      {!s ? (
        <div className="space-y-2 p-3"><div className="ghost h-3 w-2/3" /><div className="ghost h-3 w-1/2" /></div>
      ) : 'error' in s ? (
        <div className="p-3"><NoData reason={`House index unreachable: ${s.error}`} /></div>
      ) : (
        <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <div className="border-b border-rule p-3 lg:border-r lg:border-b-0">
            <p className="m-0 mb-2 text-[12px] text-mute">Most reports filed, last 90 days</p>
            <ol className="m-0 space-y-1 p-0">
              {active.map((a) => (
                <li key={a.name + a.district} className="flex list-none items-center gap-2 text-[12.5px]">
                  <button className="min-w-0 flex-1 truncate text-left text-ink hover:text-arc-hot" onClick={() => setQ(a.name.replace(/^Hon\.\s*/, ''))}>{a.name.replace(/^Hon\.\s*/, '')}</button>
                  <span className="num text-[11px] text-faint">{a.district}</span>
                  <span className="num w-6 text-right text-mute">{a.count}</span>
                </li>
              ))}
            </ol>
            <p className="m-0 mt-2 text-[11px] text-faint">Counts reports, not dollars: one report can hold many trades.</p>
          </div>
          <div className="min-w-0">
            <div className="scroll-quiet overflow-x-auto">
              <table className="num w-full min-w-[520px] border-collapse text-[12.5px]">
                <thead className="bg-[#08111a]">
                  <tr className="border-b border-rule text-[10.5px] text-faint">
                    <th scope="col" className="py-1.5 pl-3 text-left font-medium">Filed</th>
                    <th scope="col" className="px-2 text-left font-medium">Member</th>
                    <th scope="col" className="px-2 text-left font-medium">District</th>
                    <th scope="col" className="px-2 text-left font-medium">Report</th>
                    <th scope="col" className="pr-3 pl-2 text-left font-medium">Trades</th>
                  </tr>
                </thead>
                <tbody>
                  {list.slice(0, n).map((f) => {
                    const isOpen = open.has(f.docId)
                    return (
                      <Fragment key={f.docId}>
                        <tr className="border-b border-rule/60 hover:bg-white/[0.03]">
                          <td className="py-1.5 pl-3 text-left text-mute">{f.filed}</td>
                          <td className="px-2 text-left font-sans text-ink">{f.name.replace(/^Hon\.\s*/, '')}</td>
                          <td className="px-2 text-left text-faint">{f.district}</td>
                          <td className="px-2 text-left"><a className="text-arc-hot hover:underline" href={f.url} target="_blank" rel="noreferrer">PDF {f.electronic ? '' : '(scanned)'}</a></td>
                          <td className="pr-3 pl-2 text-left">
                            <button className="text-mute hover:text-ink" aria-expanded={isOpen} aria-controls={`ptr-${f.docId}`} onClick={() => toggle(f.docId)}>
                              <span aria-hidden className="mr-1 text-[0.8em]">{isOpen ? '▾' : '▸'}</span>{isOpen ? 'Hide trades' : 'Show trades'}
                            </button>
                          </td>
                        </tr>
                        {isOpen && (
                          <tr id={`ptr-${f.docId}`} className="border-b border-rule/60 bg-white/[0.02]">
                            <td colSpan={5} className="p-0"><Trades f={f} /></td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                  {!list.length && <tr><td colSpan={5} className="px-3 py-3 font-sans text-[13px] text-faint">No reports match “{q}”.</td></tr>}
                </tbody>
              </table>
            </div>
            {list.length > n && <button className="w-full border-t border-rule py-1.5 text-[12px] text-mute hover:text-ink" onClick={() => setN(n + 50)}>Show more ({list.length - n} left)</button>}
          </div>
        </div>
      )}
      <div className="space-y-1 border-t border-rule px-3 py-2 text-[11px] text-faint">
        <p className="m-0">House members must report each trade over US$1,000 within 45 days. Amounts are only given as ranges (like $1,001–$15,000), so any “portfolio growth” can only be an estimate from those ranges.</p>
        <p className="m-0">Open “Show trades” to read a report’s ticker, buy/sell, date and amount range straight from its PDF; a line that can’t be read says so, and the PDF link is always the source.</p>
      </div>
    </Frame>
  )
}
