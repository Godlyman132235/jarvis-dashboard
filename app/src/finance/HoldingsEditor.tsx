// Settings → Holdings: add, edit and delete lots (one row per buy).
import { useState } from 'react'
import { todayPerth } from '../lib/dates'
import { useQuote } from '../lib/live'
import { currencyOf, exchangeOf, money, type Lot } from '../lib/market'
import { deleteLot, restoreLot, upsertLot, useStore } from '../lib/store'
import { Plus, Trash } from '../ui/icons'
import { toast } from '../ui/Toast'

type Draft = { id?: string; ticker: string; date: string; units: string; price: string; fees: string; currency: string; note: string }
const empty = (): Draft => ({ ticker: '', date: todayPerth(), units: '', price: '', fees: '0', currency: '', note: '' })
const TICKER = /^[A-Z0-9.^-]{1,12}$/

/** Plain-words problems with a draft, or null when it can be saved. */
export function lotProblem(d: Draft, today = todayPerth()): string | null {
  const t = d.ticker.trim().toUpperCase()
  if (!TICKER.test(t)) return 'Type a ticker, like AAPL or BHP.AX (ASX tickers end in .AX).'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date) || d.date > today) return 'The buy date must be today or earlier.'
  const units = Number(d.units)
  if (!(units > 0)) return 'Units must be more than 0.'
  const price = Number(d.price)
  if (!(price > 0)) return 'Price per unit must be more than 0.'
  if (!(Number(d.fees) >= 0)) return 'Fees must be 0 or more.'
  return null
}

function TickerName({ ticker }: { ticker: string }) {
  const { quote, error } = useQuote(ticker)
  if (quote) return <span className="truncate text-[11.5px] text-mute">{quote.name} · {quote.exchange} · {quote.currency}</span>
  if (error) return <span className="text-[11.5px] text-down">Couldn’t find {ticker}: {error}</span>
  return <span className="text-[11.5px] text-faint">Checking {ticker}…</span>
}

export function HoldingsEditor() {
  const lots = useStore((s) => s.lots)
  const [d, setD] = useState<Draft>(empty)
  const [checked, setChecked] = useState('')
  const problem = lotProblem(d)
  const ticker = d.ticker.trim().toUpperCase()
  const currency = d.currency || (ticker ? currencyOf(ticker) : 'AUD')

  const save = () => {
    if (problem) return
    const lot = upsertLot({
      id: d.id,
      ticker,
      exchange: exchangeOf(ticker),
      date: d.date,
      units: Number(d.units),
      price: Number(d.price),
      fees: Number(d.fees || 0),
      currency,
      source: 'manual',
      note: d.note.trim() || null,
    })
    toast(d.id ? `Saved ${lot.ticker} lot` : `Added ${lot.units} × ${lot.ticker}`)
    setD(empty())
    setChecked('')
  }
  const edit = (l: Lot) => setD({ id: l.id, ticker: l.ticker, date: l.date, units: String(l.units), price: String(l.price), fees: String(l.fees), currency: l.currency, note: l.note ?? '' })
  const remove = (l: Lot) => {
    const prev = deleteLot(l.id)
    if (prev) toast(`Deleted ${l.units} × ${l.ticker}`, { label: 'Undo', run: () => restoreLot(prev) })
  }

  const sorted = [...lots].sort((a, b) => a.ticker.localeCompare(b.ticker) || a.date.localeCompare(b.date))
  return (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-lg border border-rule">
        <table className="num w-full min-w-[560px] border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b border-rule text-[11px] text-faint">
              {['Ticker', 'Bought', 'Units', 'Price', 'Fees', 'Cost', ''].map((h, i) => (
                <th key={h || i} scope="col" className={`px-2.5 py-1.5 font-medium ${i === 0 || i === 1 ? 'text-left' : 'text-right'}`}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((l) => (
              <tr key={l.id} className={`border-b border-rule/60 last:border-0 hover:bg-white/[0.03] ${d.id === l.id ? 'bg-ember/[0.07]' : ''}`}>
                <td className="px-2.5 py-1.5 text-left font-sans font-medium text-ink">{l.ticker}</td>
                <td className="px-2.5 py-1.5 text-left text-mute">{l.date}</td>
                <td className="px-2.5 py-1.5 text-right">{l.units}</td>
                <td className="px-2.5 py-1.5 text-right">{money(Math.round(l.price * 100), l.currency)}</td>
                <td className="px-2.5 py-1.5 text-right text-mute">{money(Math.round(l.fees * 100), l.currency)}</td>
                <td className="px-2.5 py-1.5 text-right">{money(Math.round((l.units * l.price + l.fees) * 100), l.currency)}</td>
                <td className="px-1.5 py-1 text-right whitespace-nowrap">
                  <button className="btn btn-quiet min-h-7! px-2! text-[12px]" onClick={() => edit(l)} aria-label={`Edit ${l.ticker} lot bought ${l.date}`}>Edit</button>
                  <button className="btn btn-quiet min-h-7! px-2! hover:text-down!" onClick={() => remove(l)} aria-label={`Delete ${l.ticker} lot bought ${l.date}`}><Trash className="h-3.5 w-3.5" /></button>
                </td>
              </tr>
            ))}
            {!lots.length && (
              <tr><td colSpan={7} className="px-3 py-4 text-left font-sans text-[13px] text-faint">No holdings yet. Add your first buy below: one row for each time you bought.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <form className="rounded-lg border border-rule bg-white/[0.02] p-3" onSubmit={(e) => { e.preventDefault(); save() }} aria-label={d.id ? 'Edit lot' : 'Add a lot'}>
        <p className="m-0 mb-2 text-[13px] font-medium">{d.id ? `Edit ${d.ticker} lot` : 'Add a buy'}</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1.2fr_1.2fr_0.9fr_1fr_0.8fr]">
          <label className="text-[11.5px] text-mute">Ticker
            <input className="field num mt-1 uppercase" value={d.ticker} placeholder="AAPL or BHP.AX" autoCapitalize="characters" spellCheck={false}
              onChange={(e) => setD({ ...d, ticker: e.target.value, currency: '' })} onBlur={() => setChecked(ticker)} />
          </label>
          <label className="text-[11.5px] text-mute">Bought on
            <input type="date" className="field num mt-1" value={d.date} max={todayPerth()} onChange={(e) => setD({ ...d, date: e.target.value })} />
          </label>
          <label className="text-[11.5px] text-mute">Units
            <input inputMode="decimal" className="field num mt-1" value={d.units} placeholder="10" onChange={(e) => setD({ ...d, units: e.target.value })} />
          </label>
          <label className="text-[11.5px] text-mute">Price each ({currency})
            <input inputMode="decimal" className="field num mt-1" value={d.price} placeholder="0.00" onChange={(e) => setD({ ...d, price: e.target.value })} />
          </label>
          <label className="text-[11.5px] text-mute">Fees ({currency})
            <input inputMode="decimal" className="field num mt-1" value={d.fees} onChange={(e) => setD({ ...d, fees: e.target.value })} />
          </label>
        </div>
        <div className="mt-2 flex min-h-5 items-center gap-2">
          {checked && TICKER.test(checked) && <TickerName ticker={checked} />}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button className="btn btn-ember" disabled={!!problem} aria-disabled={!!problem}><Plus /> {d.id ? 'Save lot' : 'Add lot'}</button>
          {d.id && <button type="button" className="btn btn-quiet" onClick={() => setD(empty())}>Cancel</button>}
          {problem && (d.ticker || d.units || d.price) && <span className="text-[12px] text-faint">{problem}</span>}
        </div>
        <p className="m-0 mt-2 text-[11.5px] text-faint">Cost = units × price + fees. US lots are converted to AUD at the rate on the day you bought, so gains in AUD include currency moves.</p>
      </form>
    </div>
  )
}
