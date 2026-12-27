// The Portfolio full page: a calm Bloomberg-style terminal. Moving stock ticker, command bar ("/" to
// jump to any ticker), benchmark chart, holdings, watchlist, insider trades; a ticker opens its stock page.
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react'
import top20Seed from '../../../jobs/top20-seed.json'
import { apiUrl } from '../lib/api'
import { useQuote, useQuotes } from '../lib/live'
import { asOfLabel, displayTicker, money, pct, price as fmtPrice, RANGES, tone, type LotResult, type RangeId } from '../lib/market'
import { useStore } from '../lib/store'
import { settingsTabNext } from '../settings/SettingsPage'
import { clearStockNext, peekStockNext, useHoldings } from './data'
import { Performance } from './Performance'
import { localMatches, mergeResults, type Hit } from './search'
import { TickerTape } from './TickerTape'
import { Box, DelayedPill, ExtLine, ExtPill, Footer, Head, LivePrice, Move, StalePill } from './ui'
import { Watchlist } from './Watchlist'
import { usePopupOpen } from '../ui/popup'
import { Widgets } from './widgets/Widgets'
import { FEATURES } from '../edition'
import { Decisions } from './DecisionJournal'
import { ComingUp } from './Calendar'
const StockPage = lazy(() => import('./StockPage'))
const EarningsPreview = lazy(() => import('./EarningsPreview'))
const PrivatePage = lazy(() => import('./PrivatePage'))
const InsiderTrades = lazy(() => import('./InsiderTrades'))

const TOP20: Hit[] = top20Seed.map((t) => ({ symbol: t.ticker, name: t.name }))
const TICKER = /^[A-Z0-9.^=-]{1,12}$/

/** Ticker or company box: type "nvda", "apple" or "comonwealth bank"; matches drop down, Enter opens one. */
export function CommandBar({ onOpen, inputRef }: { onOpen: (s: string) => void; inputRef: React.RefObject<HTMLInputElement | null> }) {
  const [v, setV] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [remote, setRemote] = useState<{ q: string; rows: Hit[] }>({ q: '', rows: [] })
  const box = useRef<HTMLFormElement>(null)
  const id = useId()
  const lots = useStore((s) => s.lots)
  const watch = useStore((s) => s.watch)
  const held = useMemo(() => [...new Set(lots.map((l) => l.ticker.toUpperCase()))], [lots])
  const quotes = useQuotes(held)
  const items = useMemo<Hit[]>(
    () => [
      ...held.map((t) => ({ symbol: t, name: quotes[t]?.quote?.name ?? null, exchange: quotes[t]?.quote?.exchange })),
      ...watch.filter((w) => w.listed && w.ticker).map((w) => ({ symbol: w.ticker!.toUpperCase(), name: w.name })),
      ...TOP20,
    ],
    [held, quotes, watch],
  )
  const q = v.trim()
  const rows = useMemo(
    () => (q.length < 2 ? [] : mergeResults(localMatches(q, items, 4), remote.q === q ? remote.rows : []).slice(0, 8)),
    [q, items, remote],
  )
  const show = open && rows.length > 0

  // company names come from the price service (Yahoo search); if it fails, the local matches stay
  useEffect(() => {
    if (q.length < 2 || q.length > 40) return
    const ac = new AbortController()
    const t = setTimeout(() => {
      fetch(apiUrl(`/api/search?q=${encodeURIComponent(q)}`), { signal: ac.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((j: { results?: Hit[] }) => setRemote({ q, rows: j.results ?? [] }))
        .catch(() => {})
    }, 250)
    return () => { clearTimeout(t); ac.abort() }
  }, [q])

  useEffect(() => {
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [])

  const go = (symbol: string) => {
    onOpen(symbol)
    setV('')
    setOpen(false)
    setActive(-1)
    inputRef.current?.blur()
  }
  const submit = () => {
    const typed = q.toUpperCase()
    // highlighted row, else a row that is exactly what was typed, else the best match, else the text as a ticker
    const row = rows[active] ?? rows.find((r) => r.symbol.toUpperCase() === typed) ?? rows[0]
    if (row) go(row.symbol)
    else if (TICKER.test(typed)) go(typed)
  }
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!rows.length) return
      e.preventDefault()
      setOpen(true)
      const n = rows.length
      setActive((a) => (e.key === 'ArrowDown' ? (a + 1) % n : (a - 1 + n) % n))
    } else if (e.key === 'Escape' && show) {
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[10px] border border-rule bg-[#08111a] px-2 py-1.5">
      <form
        ref={box}
        className="relative flex min-w-[220px] flex-1 items-center gap-2"
        onSubmit={(e) => { e.preventDefault(); submit() }}
      >
        <span className="num text-[13px] text-arc" aria-hidden>›</span>
        <input
          ref={inputRef}
          value={v}
          onChange={(e) => { setV(e.target.value); setOpen(true); setActive(-1) }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKey}
          placeholder="Ticker or company, e.g. NVDA or Commonwealth Bank"
          aria-label="Search a ticker or company (press / to focus)"
          title="Press / to focus, Enter to open"
          role="combobox"
          aria-expanded={show}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={show && active >= 0 ? `${id}-${active}` : undefined}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          className="min-w-0 flex-1 bg-transparent py-1 text-[13px] text-ink text-ellipsis placeholder:text-faint focus:outline-none"
        />
        <kbd className="num hidden rounded border border-rule-2 px-1.5 text-[10.5px] text-faint sm:inline">/</kbd>
        <button className="num rounded-[5px] bg-arc px-2 py-0.5 text-[11px] font-semibold text-[#021016] hover:bg-arc-hot">GO</button>
        <ul id={`${id}-list`} role="listbox" aria-label="Matches" hidden={!show}
          className="absolute top-full left-0 z-30 mt-1.5 w-[min(440px,calc(100vw-4rem))] overflow-hidden rounded-[10px] border border-rule bg-[#08111a] py-1 shadow-[0_12px_32px_rgba(0,0,0,0.5)]">
          {rows.map((r, i) => (
            <li key={r.symbol} id={`${id}-${i}`} role="option" aria-selected={i === active}
              onMouseEnter={() => setActive(i)} onClick={() => go(r.symbol)}
              className={`flex cursor-pointer items-baseline gap-2.5 px-2.5 py-1.5 pointer-coarse:min-h-11 pointer-coarse:items-center ${i === active ? 'bg-arc/[0.12]' : ''}`}>
              <span className="num min-w-[4.5rem] shrink-0 text-[12.5px] text-arc">{r.symbol}</span>
              <span className="min-w-0 flex-1 truncate font-sans text-[12.5px] text-ink">{r.name}</span>
              <span className="num shrink-0 text-[10.5px] text-faint">{r.exchange}</span>
            </li>
          ))}
        </ul>
      </form>
    </div>
  )
}

type Sort = 'ticker' | 'value' | 'day' | 'gain' | 'pct'

function Summary({ h }: { h: ReturnType<typeof useHoldings> }) {
  const t = h.totals
  const has = h.rows.some((r) => r.valueAud !== null)
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-2 border-b border-rule px-3 py-3">
      <div className="col-span-2">
        <div className="text-[11px] text-faint">Value (AUD, incl. currency moves)</div>
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="num text-[26px] leading-tight font-medium tracking-[-0.02em] text-ink">{has ? money(t.valueAud, 'AUD') : '—'}</span>
          {h.fresh.stale && h.fresh.oldest ? <StalePill at={h.fresh.oldest} /> : h.fresh.oldest && <span className="text-[11px] text-faint">{h.fresh.source}, oldest price {asOfLabel(h.fresh.oldest)}</span>}
        </div>
      </div>
      <div>
        <div className="text-[11px] text-faint">Today</div>
        <div className={`num text-[13px] ${tone(t.dayAud)}`}>{has ? `${money(t.dayAud, 'AUD', true)} ` : '— '}<Move value={has ? t.dayPct : null} className="text-[12px]" /></div>
      </div>
      <div>
        <div className="text-[11px] text-faint">Since bought</div>
        <div className={`num text-[13px] ${tone(t.gainAud)}`}>{has ? `${money(t.gainAud, 'AUD', true)} ` : '— '}<Move value={has ? t.pctAud : null} className="text-[12px]" /></div>
      </div>
      <div className="col-span-2 text-[11px] text-faint">
        Cost {has ? money(t.costAud, 'AUD') : '—'}
        {h.fxInfo.map(({ c, fx }) => (
          <span key={c}> · {c}→AUD {fx ? `${fx.rate.toFixed(4)} (${fx.source.split(' ')[0]}, ${fx.date})` : '…'}</span>
        ))}
        {t.excluded.length > 0 && <span className="text-warn"> · Not in totals: {t.excluded.map((e) => `${e.ticker} (${e.reason})`).join(', ')}</span>}
      </div>
    </div>
  )
}

function HoldingRow({ ticker, rows, selected, onOpen, onSelect }: { ticker: string; rows: LotResult[]; selected: boolean; onOpen: (s: string) => void; onSelect: () => void }) {
  const { quote, error } = useQuote(ticker)
  const [open, setOpen] = useState(false)
  const units = rows.reduce((s, r) => s + r.lot.units, 0)
  const sum = (k: 'valueAud' | 'gainAud' | 'costAud' | 'dayAud' | 'gain' | 'cost') => (rows.every((r) => r[k] !== null) ? rows.reduce((s, r) => s + (r[k] as number), 0) : null)
  const valueAud = sum('valueAud')
  const gainAud = sum('gainAud')
  const costAud = sum('costAud')
  const gain = sum('gain')
  const ccy = rows[0].lot.currency
  return (
    <>
      <tr aria-selected={selected} onClick={onSelect} onDoubleClick={() => onOpen(ticker)}
        className={`cursor-default border-b border-rule/60 ${selected ? 'bg-arc/[0.08]' : 'hover:bg-white/[0.03]'}`}>
        <td className="py-1.5 pr-2 pl-3 text-left">
          <button className="font-sans text-[12.5px] font-semibold text-ink hover:text-arc-hot" onClick={() => onOpen(ticker)}>{displayTicker(ticker)}</button>
          {rows.length > 1 && <button className="ml-1.5 text-[10.5px] text-faint hover:text-ink" onClick={(e) => { e.stopPropagation(); setOpen(!open) }} aria-expanded={open}>{rows.length} lots {open ? '▴' : '▾'}</button>}
          <div className="flex gap-1">{quote?.delayed && <DelayedPill />}{quote?.stale && <StalePill at={quote.asOf} />}{quote && <ExtPill q={quote} />}</div>
        </td>
        <td className="px-2 text-right">{units}</td>
        <td className="px-2 text-right">{quote ? <><LivePrice q={quote} /><ExtLine q={quote} show="price" /></> : error ? <span className="text-faint" title={error}>—</span> : '…'}</td>
        <td className="px-2 text-right"><Move value={quote?.changePct} />{quote && <ExtLine q={quote} show="move" />}</td>
        <td className="px-2 text-right text-ink">{valueAud !== null ? money(valueAud, 'AUD') : '—'}</td>
        <td className={`px-2 text-right ${tone(gainAud)}`}>{gainAud !== null ? money(gainAud, 'AUD', true) : '—'}</td>
        <td className="px-2 text-right"><Move value={gainAud !== null && costAud ? (gainAud / costAud) * 100 : null} /></td>
        <td className={`pr-3 pl-2 text-right ${tone(gain)}`}>{ccy !== 'AUD' && gain !== null ? money(gain, ccy, true) : ccy === 'AUD' ? <span className="text-faint">same</span> : '—'}</td>
      </tr>
      {open && rows.map((r) => (
        <tr key={r.lot.id} className="border-b border-rule/40 bg-white/[0.015] text-[11.5px] text-mute">
          <td className="py-1 pr-2 pl-6 text-left">{r.lot.date}</td>
          <td className="px-2 text-right">{r.lot.units}</td>
          <td className="px-2 text-right" title="Price paid per unit">@ {fmtPrice(r.lot.price, r.lot.currency)}</td>
          <td />
          <td className="px-2 text-right">{r.valueAud !== null ? money(r.valueAud, 'AUD') : '—'}</td>
          <td className={`px-2 text-right ${tone(r.gainAud)}`}>{r.gainAud !== null ? money(r.gainAud, 'AUD', true) : r.missing}</td>
          <td className="px-2 text-right"><Move value={r.pctAud} /></td>
          <td className={`pr-3 pl-2 text-right ${tone(r.gain)}`}>{r.gain !== null ? `${money(r.gain, r.lot.currency, true)} (${pct(r.pct)})` : '—'}</td>
        </tr>
      ))}
    </>
  )
}

function Holdings({ onOpen, onEdit }: { onOpen: (s: string) => void; onEdit: () => void }) {
  const h = useHoldings()
  const [sort, setSort] = useState<Sort>('value')
  const [sel, setSel] = useState(0)
  const groups = useMemo(() => {
    const m = new Map<string, LotResult[]>()
    for (const r of h.rows) m.set(r.lot.ticker.toUpperCase(), [...(m.get(r.lot.ticker.toUpperCase()) ?? []), r])
    const val = (rs: LotResult[], k: 'valueAud' | 'gainAud' | 'dayAud') => rs.reduce((s, r) => s + (r[k] ?? 0), 0)
    const list = [...m.entries()]
    const by: Record<Sort, (a: [string, LotResult[]]) => number | string> = {
      ticker: (a) => a[0],
      value: (a) => -val(a[1], 'valueAud'),
      day: (a) => -(h.quotes[a[0]]?.quote?.changePct ?? -1e9),
      gain: (a) => -val(a[1], 'gainAud'),
      pct: (a) => { const c = a[1].reduce((s, r) => s + (r.costAud ?? 0), 0); return c ? -val(a[1], 'gainAud') / c : 0 },
    }
    return list.sort((a, z) => { const x = by[sort](a); const y = by[sort](z); return x < y ? -1 : x > y ? 1 : 0 })
  }, [h.rows, h.quotes, sort])
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(groups.length - 1, s + 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)) }
    if (e.key === 'Enter' && groups[sel]) onOpen(groups[sel][0])
  }
  const th = (label: string, k?: Sort, left = false) => (
    <th scope="col" className={`px-2 py-1.5 font-medium ${left ? 'pl-3 text-left' : 'text-right'}`} aria-sort={k && sort === k ? 'descending' : undefined}>
      {k ? <button className={`${sort === k ? 'text-ink' : ''} hover:text-ink`} onClick={() => setSort(k)}>{label}{sort === k ? ' ▾' : ''}</button> : label}
    </th>
  )
  return (
    <Box label="Holdings" className="flex flex-col">
      <Head title="Holdings" source={h.rows.length ? 'Prices: Yahoo Finance · FX: Frankfurter (ECB)' : undefined}>
        {h.lots.length > 0 && <button className="text-[11.5px] text-arc-hot hover:underline" onClick={onEdit}>Edit lots</button>}
      </Head>
      {h.lots.length ? (
        <>
          <Summary h={h} />
          <div className="scroll-quiet overflow-x-auto" tabIndex={0} onKeyDown={onKey} aria-label="Holdings table, arrow keys to move, Enter to open">
            <table className="num w-full min-w-[620px] border-collapse text-[12.5px]">
              <thead className="sticky top-0 bg-[#08111a]">
                <tr className="border-b border-rule text-[10.5px] text-faint">
                  {th('Ticker', 'ticker', true)}{th('Units')}{th('Last')}{th('Day', 'day')}{th('Value A$', 'value')}{th('Gain A$', 'gain')}{th('Gain %', 'pct')}{th('Gain (own ccy)')}
                </tr>
              </thead>
              <tbody>
                {groups.map(([t, rows], i) => <HoldingRow key={t} ticker={t} rows={rows} selected={i === sel} onSelect={() => setSel(i)} onOpen={onOpen} />)}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="max-w-[46ch] space-y-3 px-3 py-4">
          <p className="m-0 text-[14px] font-medium text-ink">No holdings yet</p>
          <p className="m-0 text-[13px] leading-relaxed text-mute">Add each time you bought: ticker, units, price and date. Your value in A$, your gains and how you compare with the Nasdaq, S&P 500 and ASX 200 then show here.</p>
          <button className="btn btn-arc" onClick={onEdit}>Add holdings</button>
        </div>
      )}
    </Box>
  )
}

function PageFooter() {
  const h = useHoldings()
  return <Footer sources={`Prices: Yahoo Finance (ASX ~20 min delayed) · FX: Frankfurter/ECB · Filings: SEC EDGAR · Times in Perth (AWST)${h.fresh.newest ? ` · latest price ${asOfLabel(h.fresh.newest)}` : ''}`} />
}

export default function FinancePage({ onSettings }: { onSettings: () => void }) {
  const [range, setRange] = useState<RangeId>('1D')
  const [stock, setStock] = useState<string | null>(peekStockNext)
  useEffect(() => clearStockNext(), [])
  usePopupOpen(!!stock)
  const search = useRef<HTMLInputElement>(null)
  const editHoldings = () => { settingsTabNext('holdings'); onSettings() }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === '/') { e.preventDefault(); search.current?.focus() }
      const r = RANGES.find((x) => x.key === e.key)
      if (r && !stock) setRange(r.id)
      if (e.key === 'Escape' && stock) { e.stopPropagation(); setStock(stock.startsWith('preview:') ? stock.slice(8) : null) }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [stock])

  return (
    <div className="flex flex-col gap-3">
      <TickerTape onOpen={setStock} />
      <CommandBar onOpen={setStock} inputRef={search} />
      {stock ? (
        <Suspense fallback={<div className="h-[60vh] animate-pulse rounded-[10px] bg-white/[0.02]" aria-label="Loading the stock page" />}>
          {stock.startsWith('private:') ? <PrivatePage id={stock.slice(8)} onBack={() => setStock(null)} onOpen={setStock} />
            : stock.startsWith('preview:') ? <EarningsPreview key={stock} symbol={stock.slice(8)} onBack={() => setStock(stock.slice(8))} />
            : <StockPage symbol={stock} onBack={() => setStock(null)} onOpen={setStock} />}
        </Suspense>
      ) : (
        <>
          <div className="grid gap-3 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
            <Box label="Performance vs benchmarks" className="flex flex-col">
              <Performance range={range} setRange={setRange} onOpen={setStock} />
            </Box>
            <Holdings onOpen={setStock} onEdit={editHoldings} />
          </div>
          <Widgets ticker={null} onOpen={setStock} />
          {FEATURES.pinned && <Decisions ticker={null} onOpen={setStock} />}
          {FEATURES.calendar && <ComingUp onOpen={setStock} />}
          <Watchlist onOpen={setStock} />
          <Suspense fallback={null}>
            <InsiderTrades onOpen={setStock} />
          </Suspense>
        </>
      )}
      <PageFooter />
    </div>
  )
}
