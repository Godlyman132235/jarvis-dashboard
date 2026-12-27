import { lazy, Suspense, useState } from 'react'
import { FEATURES } from '../edition'
import { SentAttached } from './Attachments'
import { isOnline, PORTFOLIO_SOURCE, whenPerth, type Answer, type Message, type Source } from './core'
import { Formatted, SafeLink } from './format'
import { Proposals } from './ProposalCard'

/** pin.ts needs the widgets code, so it is loaded on the tap. */
const pins = () => import('./pin')

const YourAmounts = lazy(() => import('./YourAmounts'))

/** One question or answer. A question is shown exactly as typed; an answer goes through our own formatter. */
export function MessageView({ m }: { m: Message }) {
  const [open, setOpen] = useState(false)
  if (m.role === 'assistant') return <AnswerView m={m} open={open} onToggle={() => setOpen((o) => !o)} />
  return (
    <li className="ml-auto w-fit max-w-[88%] min-w-0 list-none">
      <h3 className="sr-only">You asked</h3>
      <p className="m-0 rounded-[10px] rounded-br-[3px] border border-rule-2 bg-dim-arc px-3.5 py-2.5 whitespace-pre-wrap text-ink wrap-anywhere">{m.text}</p>
      {m.attached && <SentAttached list={m.attached} onPin={FEATURES.pinned ? (a) => void pins().then((p) => p.pinTable(a)) : undefined} />}
      <p className="num m-0 mt-1 text-right text-[11px] text-faint">{m.device}, {whenPerth(m.at, true)}</p>
    </li>
  )
}

export function Sources({ sources }: { sources: Source[] }) {
  if (!sources.length) return null
  return (
    <div className="mt-3 border-t border-rule pt-2">
      <h4 className="m-0 text-[12px] font-medium text-mute">Sources</h4>
      <ul className="m-0 mt-1 space-y-0.5 p-0 text-[12px] text-mute">
        {sources.map((s, i) => (
          <li key={i} className="list-none">
            {s.url ? <SafeLink url={s.url}>{s.name}</SafeLink> : s.name}
            <span className="num text-[11px] text-faint">, {whenPerth(s.at, true)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The short answer and its sources; the full explanation only after More (Sahaj, 25 Dec 2026). */
export function AnswerView({ m, open, onToggle }: { m: Answer; open: boolean; onToggle: () => void }) {
  const full = `full-${m.id}`
  return (
    <li className="list-none">
      <h3 className="sr-only">Answer</h3>
      <div className="text-ink wrap-anywhere"><Formatted text={m.text} /></div>
      {isOnline(m.model) && m.sources.some((s) => s.name === PORTFOLIO_SOURCE) && <Suspense><YourAmounts /></Suspense>}
      <Sources sources={m.sources} />
      {m.full && (
        <>
          <button type="button" className="btn mt-3 text-[13px]" aria-expanded={open} aria-controls={open ? full : undefined} onClick={onToggle}>{open ? 'Less' : 'More'}</button>
          {open && <div id={full} className="mt-3 text-ink wrap-anywhere"><Formatted text={m.full} /></div>}
        </>
      )}
      <Proposals answer={m.id} />
      <div className="mt-2 flex flex-wrap items-center gap-x-3">
        <p className="num m-0 text-[11px] text-faint">{m.model}, {whenPerth(m.at, true)}</p>
        {FEATURES.pinned && (
          <button type="button" className="text-[11.5px] text-arc-hot hover:underline pointer-coarse:min-h-10" onClick={() => void pins().then((p) => p.pinAnswer(m.id))}>Pin as widget</button>
        )}
      </div>
    </li>
  )
}
