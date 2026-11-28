// Politicians' trades: US House members' periodic transaction reports, from the House Clerk.
import { useEffect, useMemo, useState } from 'react'
import { apiUrl } from '../lib/api'
import { todayPerth } from '../lib/dates'
import { asOfLabel } from '../lib/market'
import { mostActive, parseHouseIndex, unzipXml, type Filing } from './houseIndex'
import { Box, Head, NoData } from './ui'

type State = { filings: Filing[]; at: string } | { error: string } | null
const KEY = 'jarvis.house.v1'
let memo: { filings: Filing[]; at: string } | null = null

async function loadYear(year: number): Promise<Filing[]> {
  const res = await fetch(apiUrl(`/api/house/fd?year=${year}`), { cache: 'no-store' })
  if (!res.ok) throw new Error(`House index ${res.status}`)
  return parseHouseIndex(await unzipXml(new Uint8Array(await res.arrayBuffer())))
}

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

export default function Congress(_: { onOpen: (s: string) => void }) {
  const s = useHouse()
  const [q, setQ] = useState('')
  const [n, setN] = useState(25)
  const list = useMemo(() => {
    if (!s || !('filings' in s)) return []
    const t = q.trim().toLowerCase()
    return t ? s.filings.filter((f) => `${f.name} ${f.district}`.toLowerCase().includes(t)) : s.filings
  }, [s, q])
  const active = useMemo(() => (s && 'filings' in s ? mostActive(s.filings, todayPerth()).slice(0, 8) : []), [s])

  return (
    <Box label="Politicians’ trades">
      <Head title="Politicians’ trades · US House" source={s && 'filings' in s ? `House Clerk financial disclosures · fetched ${asOfLabel(s.at)}${s.stale ? ' (stale)' : ''}` : 'House Clerk financial disclosures'}>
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
                  <button className="min-w-0 flex-1 truncate text-left text-ink hover:text-ember-hot" onClick={() => setQ(a.name.replace(/^Hon\.\s*/, ''))}>{a.name.replace(/^Hon\.\s*/, '')}</button>
                  <span className="num text-[11px] text-faint">{a.district}</span>
                  <span className="num w-6 text-right text-mute">{a.count}</span>
                </li>
              ))}
            </ol>
            <p className="m-0 mt-2 text-[11px] text-faint">Counts reports, not dollars: one report can hold many trades.</p>
          </div>
          <div className="min-w-0">
            <div className="scroll-quiet max-h-[340px] overflow-auto">
              <table className="num w-full min-w-[520px] border-collapse text-[12.5px]">
                <thead className="sticky top-0 bg-[#0f1017]">
                  <tr className="border-b border-rule text-[10.5px] text-faint">
                    <th scope="col" className="py-1.5 pl-3 text-left font-medium">Filed</th>
                    <th scope="col" className="px-2 text-left font-medium">Member</th>
                    <th scope="col" className="px-2 text-left font-medium">District</th>
                    <th scope="col" className="px-2 text-left font-medium">Report</th>
                    <th scope="col" className="pr-3 pl-2 text-left font-medium">Trades</th>
                  </tr>
                </thead>
                <tbody>
                  {list.slice(0, n).map((f) => (
                    <tr key={f.docId} className="border-b border-rule/60 hover:bg-white/[0.03]">
                      <td className="py-1.5 pl-3 text-left text-mute">{f.filed}</td>
                      <td className="px-2 text-left font-sans text-ink">{f.name.replace(/^Hon\.\s*/, '')}</td>
                      <td className="px-2 text-left text-faint">{f.district}</td>
                      <td className="px-2 text-left"><a className="text-ember-hot hover:underline" href={f.url} target="_blank" rel="noreferrer">PDF {f.electronic ? '' : '(scanned)'}</a></td>
                      <td className="pr-3 pl-2 text-left"><NoData reason="inside the PDF" /></td>
                    </tr>
                  ))}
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
        <p className="m-0">[NO DATA: ticker, buy/sell and amount lines need a PDF reader added to the app] · [NO DATA: Senate reports sit behind a terms page on efdsearch.senate.gov] · [NO DATA: Australian MPs don’t disclose trades; their register lists shareholdings only]</p>
      </div>
    </Box>
  )
}
