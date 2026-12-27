// A private company on the watchlist (no stock-market listing, so no price): sector, IPO status,
// headlines that name it, and funding from SEC Form D filings (the form US companies file when
// they raise money privately). Valuations are only ever shown from news, with who reported them.
import { useMemo } from 'react'
import { useApi } from '../lib/live'
import { asOfLabel } from '../lib/market'
import { useStore } from '../lib/store'
import { INDUSTRIES } from '../lib/watchlist'
import { useNews } from '../news/data'
import { Headlines } from './analyst'
import { shortName, storiesFor } from './headlines'
import { ShowAllButton, useShowAll } from './ShowAll'
import { Box, Head, NoData } from './ui'
import { APP_NAME } from '../edition'
import { AskButton } from '../chat/AskButton'

interface FormD {
  rows: { name: string; cik: string; date: string; form: string | null; location: string | null; url: string | null; vehicle: boolean }[]
  total: number
  source: string
  asOf: string
}

const VALUATION = /\b(valu(ed|ation)|raises?|raised|funding|series [a-h]\b|round)\b/i

export default function PrivatePage({ id, onBack, onOpen }: { id: string; onBack: () => void; onOpen: (s: string) => void }) {
  const w = useStore((s) => s.watch.find((x) => x.id === id))
  const name = w ? shortName(w.name) : ''
  // Form D search uses the fuller legal name ("Anduril Industries"), headlines the short one ("Anduril")
  const legal = w ? w.name.replace(/[,.]?\s+(inc|incorporated|corp|corporation|ltd|limited|plc)\.?$/i, '').trim() : ''
  const fd = useApi<FormD>(legal.length >= 3 ? `/api/sec/formd?q=${encodeURIComponent(legal)}` : null, 6 * 3600_000)
  const news = useNews()
  const mine = useMemo(() => (w ? storiesFor(news.stories, { name: w.name }) : []), [news.stories, w])
  const money = useMemo(() => (w ? storiesFor(news.stories, { name: w.name }, 50).filter((s) => s.articles.some((a) => VALUATION.test(a.headline))).slice(0, 6) : []), [news.stories, w])
  const own = fd.data?.rows.filter((r) => !r.vehicle) ?? []
  const funds = fd.data?.rows.filter((r) => r.vehicle) ?? []
  const filings = useShowAll([...own, ...funds].slice(0, 12), 8, id)
  if (!w) return <div className="p-3"><button className="btn btn-quiet min-h-8! text-[12.5px]" onClick={onBack}>← Portfolio</button> <NoData reason="this company is no longer on the watchlist" /></div>
  const ipoLive = !!w.ipo && /filed|priced|listed|expected/i.test(w.ipo)
  void onOpen

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-x-5 gap-y-2">
        <button className="btn btn-quiet min-h-8! text-[12.5px]" onClick={onBack} title="Esc">← Portfolio</button>
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <h3 className="m-0 font-sans text-[24px] leading-none font-semibold tracking-[-0.02em]">{w.name}</h3>
            <span className="rounded-[4px] border border-rule-2 px-1 text-[10px] text-faint">private</span>
          </div>
          <AskButton make={(a) => a.aboutPrivate(w)} about={w.name} className="btn mt-1.5 min-h-8! text-[12.5px]" />
          <div className="mt-1 text-[11.5px] text-faint">{INDUSTRIES.find((i) => i.id === w.industry)?.label} · {w.tier} · no stock-market listing, so no live price</div>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Box label="Company">
          <Head title="Company" source={w.researched ? `Watchlist research · ${w.researched}` : 'Watchlist'} />
          <div className="grid grid-cols-1 text-[12.5px]">
            <div className="border-b border-rule/60 px-3 py-1.5"><div className="text-[10.5px] text-faint">Sector (watchlist industry)</div><div className="text-ink">{INDUSTRIES.find((i) => i.id === w.industry)?.label}</div></div>
            <div className="border-b border-rule/60 px-3 py-1.5" title="An IPO (initial public offering) is when a private company first sells shares on a stock market.">
              <div className="text-[10.5px] text-faint">IPO status (listing on a stock market)</div>
              <div className={ipoLive ? 'text-arc-hot' : 'text-ink'}>{w.ipo ?? 'no filing found'}</div>
            </div>
            <div className="px-3 py-1.5"><div className="text-[10.5px] text-faint">Why it is on the list</div><div className="text-mute">{w.note ?? w.source}</div></div>
          </div>
        </Box>

        <Box label="Funding">
          <Head title="Funding · SEC Form D" source={fd.data ? `${fd.data.source} · fetched ${asOfLabel(fd.data.asOf)}` : 'SEC EDGAR'} />
          <p className="m-0 border-b border-rule px-3 py-1.5 text-[11px] text-faint">Form D = the notice a US company files after raising money privately. Many hits are investment funds set up to buy its shares, shown apart. Non-US companies don't file these.</p>
          {fd.data ? (
            fd.data.rows.length ? (
              <>
                <ul className="m-0 p-0">
                  {filings.shown.map((r) => (
                    <li key={`${r.cik}-${r.date}-${r.form}`} className="flex list-none items-center gap-3 border-b border-rule/50 px-3 py-1 text-[12px]">
                      <span className="num w-20 shrink-0 text-mute">{r.date}</span>
                      <span className="num w-10 shrink-0 font-semibold text-ink">{r.form}</span>
                      {r.url ? <a className="min-w-0 flex-1 truncate text-mute hover:text-arc-hot" href={r.url} target="_blank" rel="noreferrer">{r.name}</a> : <span className="min-w-0 flex-1 truncate text-mute">{r.name}</span>}
                      <span className={`shrink-0 rounded-[4px] border px-1 text-[10px] ${r.vehicle ? 'border-rule-2 text-faint' : 'border-arc/40 text-arc-hot'}`}>{r.vehicle ? 'fund buying in' : 'company filing'}</span>
                    </li>
                  ))}
                </ul>
                <ShowAllButton list={filings} />
              </>
            ) : <div className="p-3"><NoData reason={`no Form D filing mentions "${legal}" (normal for non-US companies)`} /></div>
          ) : <div className="p-3">{fd.loading ? <span className="ghost inline-block h-3 w-32" /> : <NoData reason={fd.error ?? 'SEC search did not answer'} />}</div>}
          <p className="m-0 border-t border-rule px-3 py-2 text-[11px] text-faint">Amounts raised are inside each filing (open the link). {APP_NAME} does not estimate a valuation.</p>
        </Box>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Headlines stories={mine} outlets={news.outlets} builtAt={news.meta?.built ?? null} error={news.error} title={`Headlines naming ${name}`} />
        <Box label="Funding and valuation in the news">
          <Head title="Funding and valuation in the news" source={`${APP_NAME} news headlines · as reported, not checked`} />
          {money.length ? (
            <ul className="m-0 p-0">
              {money.map((s) => (
                <li key={s.id} className="list-none border-b border-rule/60 px-3 py-1.5 text-[12.5px]">
                  <a className="text-ink hover:text-arc-hot" href={s.articles[0].url} target="_blank" rel="noreferrer">{s.title}</a>
                  <div className="text-[10.5px] text-faint">reported by {[...new Set(s.articles.map((a) => news.outlets.get(a.outlet)?.name ?? a.outlet))].join(', ')} · {s.last.slice(0, 10)}</div>
                </li>
              ))}
            </ul>
          ) : <div className="p-3 text-[12px] text-mute">No recent {APP_NAME} headline about its funding or valuation.</div>}
        </Box>
      </div>
    </div>
  )
}
