// "What big investors think": who really holds the share (with both dates: what day the holdings are from, and what day
// they were filed), and what investors said about it, word for word, with the link. Nothing found = says so.
import { compact, displayTicker } from '../../lib/market'
import { KIND_LABEL, kindGap, type Holder, type InvestorFile } from '../investors'
import { useShowAll, ShowAllButton } from '../ShowAll'
import { Box, Head, NoData } from '../ui'

const day = (iso: string) => {
  const month = iso.length === 7
  return new Date(`${month ? `${iso}-01` : iso}T00:00:00Z`).toLocaleDateString('en-AU', { ...(month ? {} : { day: 'numeric' }), month: 'short', year: 'numeric', timeZone: 'UTC' })
}
function changed(c: Holder['change']): string {
  if (!c) return 'Change on the quarter before: not known.'
  if (c.kind === 'new') return 'New since the quarter before.'
  if (c.kind === 'same') return 'No real change on the quarter before.'
  return `${c.kind === 'added' ? 'Added' : 'Cut'} ${Math.abs(c.pct!).toFixed(c.pct! >= 1000 ? 0 : 1)}% on the quarter before.`
}

function HolderRow({ h, period }: { h: Holder; period: string }) {
  return (
    <li className="list-none border-b border-rule/60 px-3 py-2">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <a href={h.url} target="_blank" rel="noreferrer" className="text-[13px] font-semibold text-ink hover:text-arc-hot">{h.name}</a>
        <span className="text-[11px] text-mute">{KIND_LABEL[h.kind]}</span>
      </div>
      <div className="mt-0.5 text-[12.5px] leading-snug text-ink">
        <span className="num">{h.weight.toFixed(1)}%</span> of the US shares it reports (<span className="num">US${compact(h.value)}</span>, <span className="num">{compact(h.shares)}</span> shares, one of <span className="num">{h.companies}</span> holdings). {changed(h.change)}
      </div>
      <div className="mt-0.5 text-[10.5px] text-faint">Held on {day(period)} · filed {day(h.filed)} · SEC 13F</div>
    </li>
  )
}

export function BigInvestors({ symbol, file, error, loading }: { symbol: string; file: InvestorFile | null; error: string | null; loading: boolean }) {
  const mine = file?.names[symbol]
  const holders = mine?.holders ?? []
  const rows = useShowAll(holders, 4, symbol)
  const why = !file ? (loading ? 'loading' : error ?? 'the big investors job has not run yet') : !mine ? 'the big investors job has not reached this share yet: it reads your holdings and watchlist each time it runs' : null
  const gap = holders.length ? kindGap(holders) : null
  return (
    <Box label="What big investors think">
      <Head title="What big investors think" source={file?.period ? `SEC 13F reports for ${day(file.period)} · news and investors’ letters` : 'SEC 13F reports · news and investors’ letters'} />
      {why ? <div className="p-3"><NoData reason={why} /></div> : (
        <div className="grid lg:grid-cols-2">
          <div className="min-w-0 lg:border-r lg:border-rule">
            <h4 className="m-0 px-3 pt-2.5 pb-1 text-[11.5px] font-semibold text-mute">What they hold</h4>
            {holders.length && file?.period ? (
              <>
                <ul className="m-0 p-0">{rows.shown.map((h) => <HolderRow key={h.cik} h={h} period={file.period!} />)}</ul>
                <ShowAllButton list={rows} />
              </>
            ) : <div className="px-3 pb-3"><NoData reason={mine!.why ?? file?.note ?? 'holdings not read yet'} /></div>}
            <p className="m-0 px-3 py-2 text-[11px] leading-snug text-faint">
              {gap && <>{gap} </>}{holders.length > 0 && 'These reports come out up to 45 days after the quarter ends, so a holding may have changed since. The style labels are ours.'}
              {holders.length > 0 && file?.note ? ` [NO DATA: ${file.note}]` : ''}
            </p>
          </div>
          <div className="min-w-0 border-t border-rule lg:border-t-0">
            <h4 className="m-0 px-3 pt-2.5 pb-1 text-[11.5px] font-semibold text-mute">What they said</h4>
            {mine!.quotes.length ? (
              <ul className="m-0 p-0">
                {mine!.quotes.map((q) => (
                  <li key={q.url + q.text} className="list-none border-b border-rule/60 px-3 py-2">
                    <blockquote className="m-0 text-[13px] leading-snug text-ink">“{q.text}”</blockquote>
                    <div className="mt-0.5 text-[11.5px] text-mute">{q.who}, {q.role}</div>
                    <div className="mt-0.5 text-[10.5px] text-faint"><a className="underline decoration-rule underline-offset-2 hover:text-arc-hot" href={q.url} target="_blank" rel="noreferrer">{q.source}</a> · {day(q.published)}</div>
                  </li>
                ))}
              </ul>
            ) : <p className="m-0 px-3 pb-3 text-[12.5px] text-mute">No quote found from an investor about {displayTicker(symbol)}. Nothing is made up to fill this in.</p>}
            {mine!.quotes.length > 0 && <p className="m-0 px-3 py-2 text-[11px] leading-snug text-faint">Their exact words, on that date. People who hold a share have a reason to talk it up.</p>}
          </div>
        </div>
      )}
    </Box>
  )
}
