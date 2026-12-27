// "My widgets": what the assistant pinned, on the Portfolio page and on each stock's page. He moves, resizes and
// removes them with Arrange; every change (his or the assistant's) is in History and can be undone.
import { useMemo, useRef, useState } from 'react'
import { APP_NAME, FEATURES } from '../../edition'
import { asOfLabel, displayTicker } from '../../lib/market'
import { useStore } from '../../lib/store'
import { ErrorBoundary } from '../../ui/ErrorBoundary'
import { toast } from '../../ui/Toast'
import { AskButton } from '../../chat/AskButton'
import { Box, Head } from '../ui'
import { historyOf, moveWidget, okWidget, problem, removeWidget, resizeWidget, SIZES, titleOf, undoChange, widgetsOn, type Action, type AnyWidget, type Size } from './core'
import { Draw } from './draw'
import { ExportTitle } from './export'
import { editWidgets } from './store'

// two columns on a phone, four on a computer; a chart, table or long note is never squeezed into half a phone
const SPAN: Record<Size, string> = { s: 'col-span-1', m: 'col-span-2', l: 'col-span-2 lg:col-span-4' }
const SIZE_NAME: Record<Size, string> = { s: 'Small', m: 'Medium', l: 'Wide' }
const span = (w: AnyWidget) => {
  const size = SIZES.includes(w.size as Size) ? (w.size as Size) : 'm'
  return size === 's' && w.kind !== 'figure' && w.kind !== 'note' && w.kind !== 'risk' ? 'col-span-2 lg:col-span-1' : SPAN[size]
}

const undo = (id: string | null) => ({ label: 'Undo', run: () => { if (id) editWidgets((f, who) => undoChange(f, id, who)) } })

function Broken({ w }: { w: AnyWidget }) {
  return (
    <div role="alert" className="space-y-1 px-3 py-2.5 text-[12px] leading-snug">
      <p className="m-0 text-warn">This widget can’t be drawn.</p>
      <p className="m-0 wrap-anywhere text-faint">Why: {problem(w)}. Ask {APP_NAME} to fix it, or remove it with Arrange.</p>
    </div>
  )
}

function Controls({ w, index, count, onDrag }: { w: AnyWidget; index: number; count: number; onDrag: (over: string | null, drop: boolean) => void }) {
  const title = titleOf(w)
  const move = (to: number) => editWidgets((f, who) => moveWidget(f, w.id, to, who))
  const remove = () => {
    const id = editWidgets((f, who) => removeWidget(f, w.id, who))
    if (id) toast(`Removed “${title}”`, undo(id))
  }
  const under = (e: React.PointerEvent) => document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-widget]')?.dataset.widget ?? null
  const small = 'grid h-8 min-w-8 place-items-center rounded-md border border-rule-2 px-1.5 text-[12px] text-mute hover:text-ink disabled:opacity-35 pointer-coarse:h-10 pointer-coarse:min-w-10'
  return (
    <div className="flex flex-wrap items-center gap-1.5 border-b border-rule bg-dim-arc/40 px-2 py-1.5">
      <button className={`${small} cursor-grab touch-none active:cursor-grabbing`} aria-label={`Drag ${title}`} title="Drag to another place"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); onDrag(w.id, false) }}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) onDrag(under(e), false) }}
        onPointerUp={(e) => onDrag(under(e), true)}
        onPointerCancel={() => onDrag(null, true)}>⠿</button>
      <button className={small} disabled={index === 0} onClick={() => move(index - 1)} aria-label={`Move ${title} earlier`} title="Move earlier">←</button>
      <button className={small} disabled={index === count - 1} onClick={() => move(index + 1)} aria-label={`Move ${title} later`} title="Move later">→</button>
      <span role="radiogroup" aria-label={`Size of ${title}`} className="flex">
        {SIZES.map((s) => (
          <button key={s} role="radio" aria-checked={w.size === s} aria-label={SIZE_NAME[s]} title={SIZE_NAME[s]} onClick={() => editWidgets((f, who) => resizeWidget(f, w.id, s, who))}
            className={`${small} -ml-px rounded-none first:ml-0 first:rounded-l-md last:rounded-r-md ${w.size === s ? 'bg-arc/15 text-arc-hot!' : ''}`}>{s === 'l' ? 'W' : s.toUpperCase()}</button>
        ))}
      </span>
      <button className={`${small} hover:text-down!`} onClick={remove} aria-label={`Remove ${title}`}>Remove</button>
    </div>
  )
}

const DID: Record<Action, string> = { add: 'added', change: 'changed', move: 'moved', resize: 'resized', remove: 'removed', undo: 'undid a change to' }

function History({ ticker }: { ticker: string | null }) {
  const file = useStore((s) => s.widgets)
  const [all, setAll] = useState(false)
  const rows = useMemo(() => historyOf(file, ticker), [file, ticker])
  if (!rows.length) return <p className="m-0 border-b border-rule px-3 py-2.5 text-[12.5px] text-faint">Nothing has changed yet.</p>
  return (
    <div className="border-b border-rule">
      <ul className="scroll-quiet m-0 max-h-72 overflow-y-auto p-0" aria-label="Widget history">
        {rows.slice(0, all ? undefined : 8).map(({ change: c, title, undone, waits }) => (
          <li key={c.id} className="flex list-none items-center gap-3 border-b border-rule/50 px-3 py-1 text-[12.5px] last:border-b-0">
            <span className={`min-w-0 flex-1 ${undone ? 'text-faint line-through' : 'text-mute'}`}>{c.by === 'app' ? 'You' : APP_NAME} {DID[c.action] ?? 'changed'} <span className={undone ? '' : 'text-ink'}>{title}</span></span>
            <span className="num shrink-0 text-[10.5px] text-faint">{asOfLabel(c.at)}</span>
            {undone ? <span className="w-14 shrink-0 text-center text-[11.5px] text-faint">undone</span> : (
              // a waiting one still answers a tap: it says why (a hover hint is no use on a phone)
              <button className={`w-14 shrink-0 rounded-md py-1 text-[12px] hover:bg-white/[0.05] pointer-coarse:py-2.5 ${waits ? 'text-faint' : 'text-arc-hot'}`}
                title={waits ? 'Changed again after this: undo the later change first' : 'Take back this change only'}
                onClick={() => editWidgets((f, who) => undoChange(f, c.id, who))}>Undo</button>
            )}
          </li>
        ))}
      </ul>
      {!all && rows.length > 8 && <button className="w-full py-1.5 text-[12px] text-mute hover:text-ink" onClick={() => setAll(true)}>Show all {rows.length}</button>}
    </div>
  )
}

/** ticker: null = the Portfolio page (always there); a ticker = that stock's page (only once it has had a widget). */
export function Widgets({ ticker, onOpen }: { ticker: string | null; onOpen: (t: string) => void }) {
  const file = useStore((s) => s.widgets)
  const [arrange, setArrange] = useState(false)
  const [history, setHistory] = useState(false)
  const [over, setOver] = useState<string | null>(null)
  const dragged = useRef<string | null>(null)
  const list = useMemo(() => widgetsOn(file, ticker), [file, ticker])
  const any = list.length > 0 || historyOf(file, ticker).length > 0
  if (!FEATURES.pinned || (ticker !== null && !any)) return null

  const drag = (id: string) => (target: string | null, drop: boolean) => {
    dragged.current = drop ? null : id
    setOver(drop ? null : target)
    const to = list.findIndex((w) => w.id === target)
    if (drop && to >= 0 && target !== id) editWidgets((f, who) => moveWidget(f, id, to, who))
  }
  const toggle = 'text-[11.5px] text-arc-hot hover:underline pointer-coarse:min-h-10'
  return (
    <Box label="My widgets">
      <Head title={ticker ? `My widgets · ${displayTicker(ticker)}` : 'My widgets'}>
        <span className="ml-auto flex gap-4">
          {list.length > 0 && <button className={toggle} aria-pressed={arrange} onClick={() => setArrange(!arrange)}>{arrange ? 'Done' : 'Arrange'}</button>}
          {any && <button className={toggle} aria-expanded={history} onClick={() => setHistory(!history)}>{history ? 'Hide history' : 'History'}</button>}
        </span>
      </Head>
      {history && <History ticker={ticker} />}
      {list.length ? (
        <div className="grid grid-cols-2 gap-2.5 p-2.5 lg:grid-cols-4">
          {list.map((w, i) => (
            <section key={w.id} data-widget={w.id} aria-label={titleOf(w)}
              className={`flex min-w-0 flex-col overflow-hidden rounded-[10px] border bg-[#08111a] ${span(w)} ${over && over === w.id && dragged.current !== w.id ? 'border-arc' : 'border-rule'} ${dragged.current === w.id ? 'opacity-60' : ''}`}>
              {arrange && <Controls w={w} index={i} count={list.length} onDrag={drag(w.id)} />}
              <div className="flex items-start gap-2 px-3 pt-2.5">
                <h4 className="m-0 min-w-0 flex-1 text-[13px] leading-snug font-semibold wrap-anywhere text-ink">{titleOf(w)}</h4>
                {okWidget(w) && <AskButton label="Ask" about={`the widget ${titleOf(w)}`} className="shrink-0 text-[11.5px] leading-snug text-arc-hot hover:underline pointer-coarse:-mt-2 pointer-coarse:min-h-10"
                  make={(a) => { const card = document.querySelector<HTMLElement>(`[data-widget="${w.id}"] [data-shown]`); return a.aboutWidget(w, card?.innerText ?? card?.textContent ?? '') }} />}
              </div>
              <div data-shown className="flex min-w-0 flex-1 flex-col">
                {okWidget(w) ? <ErrorBoundary compact label="This widget" key={String(w.updated)}><ExportTitle.Provider value={titleOf(w)}><Draw w={w} onOpen={onOpen} /></ExportTitle.Provider></ErrorBoundary> : <Broken w={w} />}
              </div>
            </section>
          ))}
        </div>
      ) : (
        <p className="empty m-0 px-3 py-4">No widgets here. Ask {APP_NAME} to pin one, for example “pin a one-year chart of BHP against the ASX 200”.</p>
      )}
    </Box>
  )
}
