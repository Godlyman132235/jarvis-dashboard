// Stock page, analyst sections (Step 6): next earnings chip, dividend / earnings / analysts box,
// headlines with a bearish↔bullish bar, sector context with peers, bull case vs bear case.
// Every number names its source and date; a missing one says why ([NO DATA: …]).
import { useState, type ReactNode } from 'react'
import { useApi, useQuote } from '../lib/live'
import { asOfLabel, displayTicker, num, tone } from '../lib/market'
import { addRequest, useStore } from '../lib/store'
import { neutralPick, type Outlet, type Story } from '../news/core'
import { ago, SentimentBar } from '../news/ui'
import type { Benchmark, Point } from './bullbear'
import type { Force } from './drivers'
import { daysUntil, type NextEarnings, type ResearchName } from './stockResearch'
import { Box, Head, Move, NoData } from './ui'
import { APP_NAME, FEATURES } from '../edition'

export interface Dividends {
  currency: string | null
  trailing12: number | null
  count12: number
  last: { date: string; amount: number } | null
  payments: { date: string; amount: number }[]
  source: string
  asOf: string
}

const day = (iso: string) => new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/** One labelled figure with its source line under it. */
function Row({ label, value, sub, help, wrap = false }: { label: string; value: ReactNode; sub?: ReactNode; help?: string; wrap?: boolean }) {
  return (
    <div className="min-w-0 border-b border-rule/60 px-3 py-1.5" title={help}>
      <div className="text-[10.5px] text-faint">{label}</div>
      <div className={`num text-[13px] text-ink ${wrap ? '' : 'truncate'}`}>{value}</div>
      {sub && <div className="truncate text-[10px] text-faint">{sub}</div>}
    </div>
  )
}

/** Header chip: "Earnings in 12 days · 28 Jan". */
export function EarningsChip({ e }: { e: NextEarnings | null | undefined }) {
  if (!e) return null
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Perth' })
  const d = daysUntil(e.reportDate, today)
  if (d < 0) return null
  return (
    <span className="num inline-flex items-center gap-1 rounded-[4px] border border-arc/40 bg-arc/10 px-1.5 text-[10.5px] leading-[17px] text-arc-hot"
      title={`Next results report (US date), ${e.source}, fetched ${asOfLabel(e.fetched)}`}>
      Earnings {d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`} · {day(e.reportDate)}
    </span>
  )
}

/** Dividend, earnings and analysts: the numbers that change slowly, from the daily research file. */
export function ResearchNumbers({ symbol, r, why, div, price, currency }: { symbol: string; r: ResearchName | undefined; why: string | null; div: { data: Dividends | null; error: string | null; loading: boolean }; price: number | null; currency: string | null }) {
  const ov = r?.overview
  const e = r?.earnings
  const sameCcy = div.data && currency && div.data.currency === currency
  const yld = div.data?.trailing12 && price && sameCcy ? (div.data.trailing12 / price) * 100 : null
  const avSub = ov ? `Alpha Vantage · fetched ${asOfLabel(ov.fetched)}` : undefined
  const av = (v: ReactNode | null, missing = 'not reported') => (ov ? (v ?? <NoData reason={missing} />) : <NoData reason={why ?? 'no data'} />)
  const cur = currency === 'AUD' ? 'A$' : currency === 'USD' ? 'US$' : ''
  const upside = ov?.targetPrice && price && currency === (ov.currency ?? 'USD') ? (ov.targetPrice / price - 1) * 100 : null
  const rt = ov?.ratings
  const nAnalysts = rt ? rt.strongBuy + rt.buy + rt.hold + rt.sell + rt.strongSell : 0
  return (
    <Box label="Dividend, earnings and analysts">
      <Head title="Dividend, earnings and analysts" source={avSub ?? div.data?.source.split(' (')[0]} />
      <div className="grid grid-cols-2">
        <Row label="Dividend yield (last 12 months)" help="Cash dividends paid per share in the last 12 months ÷ today's price. Before tax; Australian franking credits not included."
          value={yld !== null ? `${yld.toFixed(2)}%` : div.loading ? <span className="ghost inline-block h-3 w-16" /> : div.data && div.data.trailing12 === null ? 'none paid' : div.data && !sameCcy ? <NoData reason="dividend currency differs from price" /> : <NoData reason={div.error ?? 'no dividend data'} />}
          sub={div.data?.trailing12 ? `${cur}${num(div.data.trailing12, 3)} a share, ${div.data.count12} payment${div.data.count12 === 1 ? '' : 's'} · Yahoo` : undefined} />
        <Row label="Last dividend" value={div.data?.last ? `${cur}${num(div.data.last.amount, 3)}` : '—'} sub={div.data?.last ? `paid ${day(div.data.last.date)} · Yahoo` : undefined} />
        <Row label="Next earnings report" help="The day the company publishes its results. Prices often move a lot that day."
          value={symbol.endsWith('.AX') ? <NoData reason="not available free for ASX" /> : e ? day(e.reportDate) : e === null ? 'none listed in the next 3 months' : <NoData reason={why ?? 'research job has not fetched it yet'} />}
          sub={e ? `${e.source}${e.fiscalDateEnding ? ` · quarter to ${day(e.fiscalDateEnding)}` : ''}` : undefined} />
        <Row label="Expected EPS for that report" help="Analysts' average guess of profit per share for the coming report. A forecast, not a fact."
          value={e?.estimate != null ? `${e.currency === 'USD' || !e.currency ? 'US$' : ''}${num(e.estimate)}` : e ? <NoData reason="no estimate published" /> : '—'}
          sub={e?.estimate != null ? 'analysts’ average · Alpha Vantage' : undefined} />
        <Row label="EPS (last 12 months)" help="Earnings per share: the company's profit for the last 12 months divided by its number of shares." value={av(ov?.eps != null ? `US$${num(ov.eps)}` : null)} sub={ov?.latestQuarter ? `to ${day(ov.latestQuarter)}` : undefined} />
        <Row label="Forward P/E" help="Price ÷ next year's expected profit per share (uses analysts' forecasts)." value={av(ov?.peForward != null ? `${ov.peForward.toFixed(1)}×` : null)} sub={ov?.peForward != null ? 'uses analysts’ forecasts' : undefined} />
        <Row label="PEG ratio" help="P/E divided by expected profit growth. Around 1 means the price is in line with growth; well above 1 means you pay more for each bit of growth." value={av(ov?.peg != null ? ov.peg.toFixed(2) : null)} />
        <Row label="Beta" help="How much the price has swung compared with the whole market. 1 = the same; 1.5 = half as much again; under 1 = steadier." value={av(ov?.beta != null ? ov.beta.toFixed(2) : null)} />
        <Row label="Analysts’ average target" help="Where analysts guess the price will be in about 12 months. A forecast, not advice."
          value={av(ov?.targetPrice != null ? <>US${num(ov.targetPrice)} {upside !== null && <Move value={upside} className="text-[11px]" />}</> : null, 'no analyst coverage')}
          sub={upside !== null ? 'vs today’s price' : undefined} />
        <Row wrap label="Analyst ratings" help="How many analysts rate it strong buy / buy / hold / sell / strong sell. Shown as data only."
          value={av(rt && nAnalysts ? <span><span className="text-up">{rt.strongBuy + rt.buy} buy</span> · {rt.hold} hold · <span className="text-down">{rt.sell + rt.strongSell} sell</span></span> : null, 'no ratings')}
          sub={nAnalysts ? `${nAnalysts} analysts` : undefined} />
      </div>
    </Box>
  )
}

/** Headlines that mention this company, newest first, each with its bearish↔bullish bar. */
export function Headlines({ stories, outlets, builtAt, error, title = 'Latest headlines' }: { stories: Story[]; outlets: Map<string, Outlet>; builtAt: string | null; error: string | null; title?: string }) {
  return (
    <Box label="Latest headlines">
      <Head title={title} source={builtAt ? `${APP_NAME} news · built ${asOfLabel(builtAt)} · bars: Claude’s read, else word check` : `${APP_NAME} news`} />
      {stories.length ? (
        <ul className="m-0 p-0">
          {stories.map((s) => {
            const a = neutralPick(s.articles, outlets) ?? s.articles[0]
            const n = new Set(s.articles.map((x) => x.outlet)).size
            return (
              <li key={s.id} className="list-none border-b border-rule/60 px-3 py-2">
                <a href={a.url} target="_blank" rel="noreferrer" className="block text-[13px] leading-snug text-ink hover:text-arc-hot">{s.title}</a>
                <div className="mt-0.5 text-[10.5px] text-faint">{outlets.get(a.outlet)?.name ?? a.outlet}{n > 1 ? ` + ${n - 1} more` : ''} · {ago(s.last)}</div>
                <div className="mt-1"><SentimentBar story={s} outlets={outlets} /></div>
              </li>
            )
          })}
        </ul>
      ) : (
        <div className="p-3 text-[12px] text-mute">{error ? <NoData reason={error} /> : `No ${APP_NAME} news story has mentioned it in the last few days.`}</div>
      )}
    </Box>
  )
}

function oneYear(points: { t: number; c: number }[] | undefined): number | null {
  if (!points || points.length < 2 || !(points[0].c > 0)) return null
  return (points.at(-1)!.c / points[0].c - 1) * 100
}

function PeerRow({ t, name, pe, onOpen }: { t: string; name: string; pe: number | null; onOpen: (s: string) => void }) {
  const y = useApi<{ points: { t: number; c: number }[] }>(`/api/chart?s=${encodeURIComponent(t)}&range=1y`, 60 * 60_000)
  const { quote } = useQuote(t)
  return (
    <tr className="border-b border-rule/50 hover:bg-white/[0.03]">
      <td className="py-1 pl-3 text-left"><button className="font-sans text-[12.5px] font-semibold text-ink hover:text-arc-hot" onClick={() => onOpen(t)}>{displayTicker(t)}</button> <span className="text-[11px] text-faint">{name}</span></td>
      <td className="px-2 text-right"><Move value={quote?.changePct} /></td>
      <td className="px-2 text-right"><Move value={oneYear(y.data?.points)} /></td>
      <td className="pr-3 pl-2 text-right">{pe !== null ? `${pe.toFixed(1)}×` : <span className="text-faint">—</span>}</td>
    </tr>
  )
}

/** The stock against its sector benchmark over a year, plus watchlist peers in the same industry. */
export function SectorContext({ symbol, bench, sectorLine, move1y, benchMove, benchAsOf, benchLoading, peers, peOf, onOpen }: {
  symbol: string; bench: Benchmark; sectorLine: string | null; move1y: number | null; benchMove: number | null; benchAsOf: string | null; benchLoading: boolean
  peers: { t: string; name: string }[]; peOf: (t: string) => number | null; onOpen: (s: string) => void
}) {
  const gap = move1y !== null && benchMove !== null ? move1y - benchMove : null
  return (
    <Box label="Sector context">
      <Head title="Sector context" source={`Yahoo Finance 1-year closes${benchAsOf ? ` · ${asOfLabel(benchAsOf)}` : ''}`} />
      <div className="px-3 py-2 text-[12.5px]">
        {sectorLine && <div className="mb-1 text-mute">{sectorLine}</div>}
        <div className="grid grid-cols-3 gap-2">
          <div><div className="text-[10.5px] text-faint">{displayTicker(symbol)}, 1 year</div><div className="num text-[14px]"><Move value={move1y} /></div></div>
          <div><div className="truncate text-[10.5px] text-faint" title={bench.label}>{bench.label}</div><div className="num text-[14px]">{benchMove !== null ? <Move value={benchMove} /> : benchLoading ? <span className="ghost inline-block h-3 w-14" /> : <NoData reason="benchmark not answering" />}</div></div>
          <div><div className="text-[10.5px] text-faint">Difference</div><div className={`num text-[14px] ${tone(gap)}`}>{gap !== null ? `${gap > 0 ? '+' : gap < 0 ? '−' : ''}${Math.abs(gap).toFixed(1)} pts` : '—'}</div></div>
        </div>
        <div className="mt-1 text-[10.5px] text-faint">Why this benchmark: {bench.why}.</div>
      </div>
      {peers.length > 0 ? (
        <div className="scroll-quiet overflow-x-auto">
          <table className="num w-full min-w-[380px] border-collapse text-[12px]">
            <thead><tr className="border-y border-rule text-[10.5px] text-faint"><th scope="col" className="py-1.5 pl-3 text-left font-medium">Peers on your watchlist</th><th scope="col" className="px-2 text-right font-medium">Today</th><th scope="col" className="px-2 text-right font-medium">1 year</th><th scope="col" className="pr-3 pl-2 text-right font-medium" title="Trailing P/E from Alpha Vantage (US names only)">P/E</th></tr></thead>
            <tbody>{peers.map((p) => <PeerRow key={p.t} t={p.t} name={p.name} pe={peOf(p.t)} onOpen={onOpen} />)}</tbody>
          </table>
        </div>
      ) : <p className="m-0 border-t border-rule px-3 py-2 text-[11.5px] text-faint">No other watchlist names in this industry.</p>}
    </Box>
  )
}

const stamp = (iso: string) => (iso.length > 10 ? asOfLabel(iso) : day(iso))

function Points({ pts, forces, side }: { pts: Point[]; forces: Force[]; side: 'bull' | 'bear' }) {
  const bull = side === 'bull'
  return (
    <div className="min-w-0">
      <div className={`mb-1 flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.06em] uppercase ${bull ? 'text-up' : 'text-down'}`}>{bull ? '▲ Bull case' : '▼ Bear case'} <span className="font-normal text-faint normal-case">({pts.length})</span></div>
      {pts.length ? (
        <ul className="m-0 space-y-1.5 p-0">
          {pts.map((p) => (
            <li key={p.id} className={`list-none border-l-2 pl-2 ${bull ? 'border-up/50' : 'border-down/50'}`}>
              <div className="text-[12.5px] leading-snug text-ink">{p.text}</div>
              <div className="text-[10px] text-faint">{p.source}{p.asOf ? ` · ${stamp(p.asOf)}` : ''}</div>
            </li>
          ))}
        </ul>
      ) : <p className="m-0 text-[12px] text-faint">No {bull ? 'bull' : 'bear'} point is backed by the data we have. Nothing is made up to fill this side.</p>}
      <h4 className="mt-3 mb-1 text-[11.5px] font-semibold text-mute">Driving forces</h4>
      {forces.length ? (
        <ul className="m-0 space-y-1.5 p-0">
          {forces.map((f) => (
            <li key={f.id} className={`list-none border-l-2 border-dashed pl-2 ${bull ? 'border-up/50' : 'border-down/50'}`}>
              <div className="text-[12.5px] leading-snug text-ink"><strong className="font-semibold">{f.label}:</strong> {f.url ? <a className="hover:text-arc-hot" href={f.url} target="_blank" rel="noreferrer">{f.text}</a> : f.text}</div>
              <div className="text-[10px] text-faint">{f.source} · {stamp(f.asOf)}</div>
            </li>
          ))}
        </ul>
      ) : <p className="m-0 text-[12px] text-faint">No outside price or recent headline we can source pushes this way.</p>}
    </div>
  )
}

/** Bull vs bear, side by side on wide screens, one under the other on the phone. */
export function BullBearBox({ symbol, name, bull, bear, skipped, forces }: { symbol: string; name: string | null; bull: Point[]; bear: Point[]; skipped: string[]; forces: Force[] }) {
  const requests = useStore((s) => s.requests)
  const [sent, setSent] = useState(false)
  const label = `${displayTicker(symbol)}${name ? ` (${name})` : ''}`
  const already = requests.some((r) => r.status === 'pending' && r.text.startsWith(`Bull vs bear write-up: ${label}`))
  const ask = () => {
    if (addRequest(`Bull vs bear write-up: ${label}. Research, not advice: give a balanced bull case and bear case from free sources (SEC filings, company results, Jarvis news), every number with its source and date, no buy/sell words. Save it as a card.`)) setSent(true)
  }
  return (
    <Box label="Bull case vs bear case">
      <Head title="Bull case vs bear case" source={`Built by ${APP_NAME} from the numbers on this page · research, not advice`} />
      <div className="@container"><div className="grid gap-4 px-3 py-2.5 @xl:grid-cols-2">
        <Points pts={bull} forces={forces.filter((f) => f.side === 'bull')} side="bull" />
        <Points pts={bear} forces={forces.filter((f) => f.side === 'bear')} side="bear" />
      </div></div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-rule px-3 py-2">
        {FEATURES.ask && <button className="btn min-h-8! text-[12px]" onClick={ask} disabled={sent || already}>{sent || already ? 'Asked Jarvis ✓ (answer arrives as a card)' : 'Ask Jarvis for a written bull/bear case'}</button>}
        <span className="text-[10.5px] text-faint">Each point is one measured fact. Facts near the middle go on neither side.{skipped.length ? ` Not checked (no data): ${skipped.join(', ')}.` : ''}</span>
      </div>
    </Box>
  )
}

