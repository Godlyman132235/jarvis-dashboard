// "My decisions": on a stock's page (add and look back) and, once there are any, on the Portfolio page.
import { useState } from 'react'
import { todayPerth } from '../lib/dates'
import { useQuote } from '../lib/live'
import { asOfLabel, displayTicker, price as fmtPrice, type Quote } from '../lib/market'
import { saveDecision, useStore } from '../lib/store'
import { ACTIONS, MAX_REASON, moveSince, type Action, type Decision } from './decisions'
import { Box, Head, Move } from './ui'

const small = 'text-[11.5px] text-arc-hot hover:underline pointer-coarse:min-h-10'

function Row({ d, onOpen }: { d: Decision; onOpen?: (t: string) => void }) {
  const { quote } = useQuote(d.ticker)
  const [editing, setEditing] = useState(false)
  const [later, setLater] = useState(d.later)
  const [sure, setSure] = useState(false)
  const move = moveSince(d, quote)
  return (
    <li className="list-none border-b border-rule/50 px-3 py-2 text-[12.5px] last:border-b-0">
      <p className="m-0 flex flex-wrap items-baseline gap-x-2">
        {onOpen && <button className="num font-semibold text-arc-hot hover:underline" onClick={() => onOpen(d.ticker)}>{displayTicker(d.ticker)}</button>}
        <span className="font-semibold text-ink">{ACTIONS[d.action]}</span>
        <span className="num text-[11px] text-faint">{d.day}</span>
      </p>
      <p className="m-0 mt-0.5 whitespace-pre-wrap text-mute wrap-anywhere">{d.reason}</p>
      <p className="num m-0 mt-1 text-[11px] text-faint">
        {d.price ? `Price then ${fmtPrice(d.price.value, d.price.currency)} (${asOfLabel(d.price.at)})` : 'Price then: [NO DATA: not written down that day]'}
        {move !== null && quote && <> · now {fmtPrice(quote.price, quote.currency ?? d.price!.currency)} ({asOfLabel(quote.asOf)}) <Move value={move} /></>}
        {d.price && move === null && ' · now: [NO DATA: no price]'}
        {d.price && ' · Yahoo Finance'}
      </p>
      {d.later && !editing && <p className="m-0 mt-1 border-l-2 border-arc pl-2 whitespace-pre-wrap text-ink wrap-anywhere">Looking back: {d.later}</p>}
      {editing && (
        <form className="mt-1.5 space-y-1.5" onSubmit={(e) => { e.preventDefault(); saveDecision(d.id, { later: later.trim() }); setEditing(false) }}>
          <textarea className="field min-h-16 text-[13px]" aria-label="Looking back" placeholder="What happened? Would you do it again?" maxLength={MAX_REASON} value={later} onChange={(e) => setLater(e.target.value)} />
          <button className="btn text-[12px]">Save</button>
        </form>
      )}
      <p className="m-0 mt-1 flex gap-4">
        <button className={small} aria-expanded={editing} onClick={() => { setLater(d.later); setEditing(!editing) }}>{editing ? 'Cancel' : d.later ? 'Change the look back' : 'Look back'}</button>
        {sure ? (
          <>
            <button className={small} onClick={() => setSure(false)}>Keep it</button>
            <button className={`${small} text-down!`} onClick={() => saveDecision(d.id, { removed: true })}>Yes, remove</button>
          </>
        ) : (
          <button className={small} onClick={() => setSure(true)}>Remove</button>
        )}
      </p>
    </li>
  )
}

function AddForm({ ticker, quote, onDone }: { ticker: string; quote: Quote | null; onDone: () => void }) {
  const [action, setAction] = useState<Action>('buy')
  const [day, setDay] = useState(todayPerth())
  const [reason, setReason] = useState('')
  const save = (e: React.FormEvent) => {
    e.preventDefault()
    if (!reason.trim() || !day) return
    // the price of another day isn't known here, and a stale one would mislead
    const price = day === todayPerth() && quote && !quote.stale && !quote.suspect && quote.currency ? { value: quote.price, currency: quote.currency, at: quote.asOf } : null
    saveDecision(null, { ticker, action, day, reason: reason.trim(), price })
    onDone()
  }
  return (
    <form aria-label="New decision" className="space-y-2 border-b border-rule px-3 py-2.5" onSubmit={save}>
      <div className="flex flex-wrap gap-2">
        <select className="field w-auto! text-[13px]" aria-label="What you decided" value={action} onChange={(e) => setAction(e.target.value as Action)}>
          {Object.entries(ACTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <input type="date" className="field w-auto! text-[13px]" aria-label="Day" value={day} max={todayPerth()} onChange={(e) => setDay(e.target.value)} />
      </div>
      <textarea className="field min-h-20 text-[13px]" aria-label="Why" placeholder="Why? What would change your mind?" maxLength={MAX_REASON} value={reason} onChange={(e) => setReason(e.target.value)} />
      <button className="btn btn-arc text-[12.5px]" disabled={!reason.trim()}>Save decision</button>
    </form>
  )
}

/** ticker null = the Portfolio page: every decision, and nothing at all while there are none. */
export function Decisions({ ticker, quote = null, onOpen }: { ticker: string | null; quote?: Quote | null; onOpen?: (t: string) => void }) {
  const all = useStore((s) => s.decisions)
  const [adding, setAdding] = useState(false)
  const list = all.filter((d) => !d.removed && (ticker === null || d.ticker === ticker)).sort((a, b) => b.day.localeCompare(a.day) || b.created.localeCompare(a.created))
  if (ticker === null && !list.length) return null
  return (
    <Box label="My decisions">
      <Head title={ticker ? `My decisions · ${displayTicker(ticker)}` : 'My decisions'}>
        {ticker && <button className={`${small} ml-auto`} aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? 'Cancel' : 'Write one down'}</button>}
      </Head>
      {adding && ticker && <AddForm ticker={ticker} quote={quote} onDone={() => setAdding(false)} />}
      {list.length ? (
        <ul className="m-0 p-0">{list.map((d) => <Row key={d.id} d={d} onOpen={ticker === null ? onOpen : undefined} />)}</ul>
      ) : (
        !adding && <p className="empty m-0 px-3 py-3">Nothing written down yet. Save why you bought, sold or passed, and look back later.</p>
      )}
    </Box>
  )
}
