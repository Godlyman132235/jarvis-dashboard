// Watchlist by industry. Listed rows show live price, day move and where the price sits in
// its 52-week range; private companies are news-only rows with their IPO status and who said so.
import { useMemo, useState } from 'react'
import { useQuote } from '../lib/live'
import { displayTicker } from '../lib/market'
import { addWatchRows, deleteWatch, upsertWatch, useStore } from '../lib/store'
import { INDUSTRIES, watchId, type Industry, type WatchItem } from '../lib/watchlist'
import { Trash } from '../ui/icons'
import { toast } from '../ui/Toast'
import { ShowAllButton, useShowAll } from './ShowAll'
import { Box, DelayedPill, ExtLine, ExtPill, Head, LivePrice, Move, StalePill } from './ui'

/** Only web links (a synced file could hold anything). */
const webUrl = (u?: string | null) => (u && /^https?:\/\//i.test(u) ? u : null)

function Range52({ low, high, last }: { low: number | null; high: number | null; last: number }) {
  if (low === null || high === null || high <= low) return <span className="text-faint">—</span>
  const at = Math.min(1, Math.max(0, (last - low) / (high - low)))
  return (
    <span className="inline-flex items-center gap-1.5" title={`52-week low ${low} · high ${high} (Yahoo Finance)`}>
      <span className="num text-[10.5px] text-faint">{low.toFixed(low < 10 ? 2 : 0)}</span>
      <span className="relative h-[3px] w-16 rounded-full bg-rule-2">
        <span className="absolute top-1/2 h-2 w-[2px] -translate-y-1/2 rounded-full bg-ink" style={{ left: `calc(${at * 100}% - 1px)` }} />
      </span>
      <span className="num text-[10.5px] text-faint">{high.toFixed(high < 10 ? 2 : 0)}</span>
    </span>
  )
}

function ListedRow({ w, onOpen }: { w: WatchItem; onOpen: (s: string) => void }) {
  const { quote, error } = useQuote(w.ticker!.toUpperCase())
  return (
    <tr className="group border-b border-rule/60 hover:bg-white/[0.03]">
      <td className="py-1.5 pr-2 pl-3 text-left">
        <button className="font-sans text-[12.5px] font-semibold text-ink hover:text-arc-hot" onClick={() => onOpen(w.ticker!.toUpperCase())}>{displayTicker(w.ticker!)}</button>
      </td>
      <td className="max-w-[220px] truncate px-2 text-left font-sans text-[12.5px] text-mute" title={w.note ?? undefined}>{w.name}</td>
      <td className="px-2 text-right">{quote ? <><LivePrice q={quote} /><ExtLine q={quote} show="price" /></> : error ? <span className="text-faint" title={error}>—</span> : '…'}</td>
      <td className="px-2 text-right"><Move value={quote?.changePct} />{quote && <ExtLine q={quote} show="move" />}</td>
      <td className="hidden px-2 text-right md:table-cell">{quote && <Range52 low={quote.low52} high={quote.high52} last={quote.price} />}</td>
      <td className="px-2 text-left">
        <span className="flex gap-1">
          <span className={`rounded-[4px] px-1 text-[10px] leading-[15px] ${w.tier === 'major' ? 'border border-rule-2 text-mute' : 'border border-arc/40 text-arc-hot'}`}>{w.tier}</span>
          {quote?.delayed && <DelayedPill />}
          {quote?.stale && <StalePill at={quote.asOf} />}
          {quote && <ExtPill q={quote} />}
        </span>
      </td>
      <td className="hidden max-w-[260px] truncate px-2 text-left font-sans text-[11px] text-faint lg:table-cell" title={w.source}>
        {webUrl(w.sourceUrl) ? <a className="hover:text-ink" href={webUrl(w.sourceUrl)!} target="_blank" rel="noreferrer">{w.source}</a> : w.source}
      </td>
      <td className="pr-2 text-right">
        <button className="btn btn-quiet min-h-6! px-1.5! opacity-0 group-hover:opacity-100 focus:opacity-100 pointer-coarse:opacity-100 hover:text-down!" aria-label={`Remove ${w.name} from the watchlist`}
          onClick={() => { deleteWatch(w.id); toast(`Removed ${w.name}`, { label: 'Undo', run: () => upsertWatch(w) }) }}><Trash className="h-3 w-3" /></button>
      </td>
    </tr>
  )
}

function PrivateRow({ w, onOpen }: { w: WatchItem; onOpen: (s: string) => void }) {
  return (
    <tr className="group border-b border-rule/60 hover:bg-white/[0.03]">
      <td className="py-1.5 pr-2 pl-3 text-left"><span className="rounded-[4px] border border-rule-2 px-1 text-[10px] text-faint">private</span></td>
      <td className="px-2 text-left font-sans text-[12.5px]"><button className="text-left text-ink hover:text-arc-hot" onClick={() => onOpen(`private:${w.id}`)}>{w.name}</button></td>
      <td colSpan={3} className="px-2 text-left font-sans text-[11.5px] text-mute">
        <span className={w.ipo && /filed|priced|listed|expected/i.test(w.ipo) ? 'text-arc-hot' : ''}>IPO: {w.ipo ?? 'no filing found'}</span>
        <span className="text-faint"> · news only (no live price)</span>
      </td>
      <td className="px-2 text-left"><span className={`rounded-[4px] px-1 text-[10px] leading-[15px] ${w.tier === 'major' ? 'border border-rule-2 text-mute' : 'border border-arc/40 text-arc-hot'}`}>{w.tier}</span></td>
      <td className="hidden max-w-[260px] truncate px-2 text-left font-sans text-[11px] text-faint lg:table-cell" title={w.source}>
        {webUrl(w.sourceUrl) ? <a className="hover:text-ink" href={webUrl(w.sourceUrl)!} target="_blank" rel="noreferrer">{w.source}</a> : w.source}
      </td>
      <td className="pr-2 text-right">
        <button className="btn btn-quiet min-h-6! px-1.5! opacity-0 group-hover:opacity-100 focus:opacity-100 pointer-coarse:opacity-100 hover:text-down!" aria-label={`Remove ${w.name} from the watchlist`}
          onClick={() => { deleteWatch(w.id); toast(`Removed ${w.name}`, { label: 'Undo', run: () => upsertWatch(w) }) }}><Trash className="h-3 w-3" /></button>
      </td>
    </tr>
  )
}

function AddRow({ industry }: { industry: Industry }) {
  const [f, setF] = useState({ ticker: '', name: '', tier: 'major' as 'major' | 'emerging', source: '' })
  return (
    <form className="flex flex-wrap items-center gap-2 border-t border-rule px-3 py-2" onSubmit={(e) => {
      e.preventDefault()
      const name = f.name.trim()
      const ticker = f.ticker.trim().toUpperCase() || null
      if (!name || !f.source.trim()) return
      upsertWatch({ id: watchId(ticker, name), ticker, name, industry, listed: !!ticker, tier: f.tier, note: null, source: f.source.trim(), ipo: ticker ? null : 'no filing found', researched: null })
      toast(`Added ${name}`)
      setF({ ...f, ticker: '', name: '', source: '' })
    }}>
      <input className="field num w-28! text-[12.5px] uppercase" placeholder="Ticker" value={f.ticker} onChange={(e) => setF({ ...f, ticker: e.target.value })} aria-label="Ticker (leave empty for a private company)" />
      <input className="field w-44! text-[12.5px]" placeholder="Company name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Company name" />
      <select className="field w-auto! text-[12.5px]" value={f.tier} onChange={(e) => setF({ ...f, tier: e.target.value as 'major' | 'emerging' })} aria-label="Major or emerging">
        <option value="major">Major</option><option value="emerging">Emerging</option>
      </select>
      <input className="field min-w-40 flex-1 text-[12.5px]" placeholder="Source: who says it belongs here" value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })} aria-label="Source" />
      <button className="btn min-h-8! text-[12.5px]">Add to watchlist</button>
      <span className="w-full text-[11px] text-faint">Leave the ticker empty for a private company: it shows as a news-only row.</span>
    </form>
  )
}

export function Watchlist({ onOpen }: { onOpen: (s: string) => void }) {
  const watch = useStore((s) => s.watch)
  const [ind, setInd] = useState<Industry>('defence')
  const counts = useMemo(() => Object.fromEntries(INDUSTRIES.map((i) => [i.id, watch.filter((w) => w.industry === i.id).length])), [watch])
  const rows = watch.filter((w) => w.industry === ind).sort((a, b) => (a.tier === b.tier ? Number(b.listed) - Number(a.listed) || a.name.localeCompare(b.name) : a.tier === 'major' ? -1 : 1))
  const list = useShowAll(rows, 10, ind)
  const researched = watch.map((w) => w.researched).filter(Boolean).sort().at(-1)
  const loadResearch = async () => {
    const { RESEARCH } = await import('./research')
    const n = addWatchRows(RESEARCH)
    toast(n ? `Added ${n} researched companies` : 'Everything from the research list is already here')
  }
  return (
    <Box label="Watchlist">
      <Head title="Watchlist" source={researched ? `Research run ${researched} · refresh every 3 months` : undefined}>
        <div className="scroll-quiet flex min-w-0 items-center gap-0.5 overflow-x-auto" role="tablist" aria-label="Industry">
          {INDUSTRIES.map((i) => (
            <button key={i.id} role="tab" aria-selected={ind === i.id} onClick={() => setInd(i.id)}
              className={`shrink-0 rounded-[5px] px-2 py-0.5 text-[12px] ${ind === i.id ? 'bg-white/[0.07] text-ink' : 'text-mute hover:text-ink'}`}>
              {i.label} <span className="num text-[10.5px] text-faint">{counts[i.id]}</span>
            </button>
          ))}
        </div>
      </Head>
      {watch.length === 0 ? (
        <div className="space-y-2 px-3 py-4">
          <p className="m-0 text-[13.5px] text-ink">Your watchlist is empty. Load the research list: 5 major and 3 emerging companies per industry, each with its source.</p>
          <button className="btn btn-arc" onClick={loadResearch}>Load research list</button>
        </div>
      ) : (
        <div className="scroll-quiet overflow-x-auto">
          <table className="num w-full min-w-[640px] border-collapse text-[12.5px]">
            <thead className="bg-[#08111a]">
              <tr className="border-b border-rule text-[10.5px] text-faint">
                <th scope="col" className="py-1.5 pl-3 text-left font-medium">Ticker</th>
                <th scope="col" className="px-2 text-left font-medium">Name</th>
                <th scope="col" className="px-2 text-right font-medium">Last</th>
                <th scope="col" className="px-2 text-right font-medium">Day</th>
                <th scope="col" className="hidden px-2 text-right font-medium md:table-cell">52-week range</th>
                <th scope="col" className="px-2 text-left font-medium">Tier</th>
                <th scope="col" className="hidden px-2 text-left font-medium lg:table-cell">Source</th>
                <th scope="col"><span className="sr-only">Remove</span></th>
              </tr>
            </thead>
            <tbody>
              {list.shown.map((w) => (w.listed && w.ticker ? <ListedRow key={w.id} w={w} onOpen={onOpen} /> : <PrivateRow key={w.id} w={w} onOpen={onOpen} />))}
              {!rows.length && <tr><td colSpan={8} className="px-3 py-3 text-left font-sans text-[13px] text-faint">Nothing in {INDUSTRIES.find((i) => i.id === ind)!.label} yet. Add a company below.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
      <ShowAllButton list={list} />
      {watch.length > 0 && (
        <div className="flex items-center justify-between gap-2 border-t border-rule px-3 py-1.5">
          <span className="text-[11px] text-faint">Click a ticker for its stock page.</span>
          <button className="text-[11.5px] text-arc-hot hover:underline" onClick={loadResearch}>Add missing research rows</button>
        </div>
      )}
      <AddRow industry={ind} />
    </Box>
  )
}
