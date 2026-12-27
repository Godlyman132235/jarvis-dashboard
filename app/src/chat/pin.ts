// "Pin as widget": an answer, with where its figures came from, kept as a widget on the Portfolio page or a
// stock's page (finance/widgets/). Nothing is added to the answer's words or sources.
import { addWidget, isTicker, PORTFOLIO, undoChange, type NewWidget } from '../finance/widgets/core'
import { editWidgets } from '../finance/widgets/store'
import { todayPerth } from '../lib/dates'
import { displayTicker } from '../lib/market'
import { newId } from '../lib/todo'
import { toast } from '../ui/Toast'
import { whenPerth, type Answer, type Attached, type Question, type Source } from './core'
import { getChats } from './store'

const TEXT = 8000
const NOTE = 2000
const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 40).trimEnd()}… (cut: the chat has all of it)`)
const web = (u: string | undefined): u is string => !!u && /^https?:\/\/[^\s]+$/.test(u)

/** The widget for one answer: a research note when a source has a web address, else a text note naming them. */
export function answerWidget(id: string, title: string, q: Question | undefined, a: Answer): NewWidget {
  const sources: Source[] = []
  for (const s of [...a.sources, ...(q?.attached?.flatMap((x) => x.sources) ?? [])]) {
    if (!sources.some((x) => x.name === s.name && (x.url === s.url || !s.url))) sources.push(s)
  }
  const linked = sources.filter((s) => web(s.url)).slice(0, 20)
  const rest = sources.filter((s) => !linked.includes(s))
  const named = rest.map((s) => `${s.name}, ${whenPerth(s.at, true)}`).join('; ')
  const answer = [a.text, a.full].filter(Boolean).join('\n\n')
  const symbols = [...new Set(q?.attached?.flatMap((x) => x.symbols ?? []) ?? [])]
  const base = { id, title: title.trim().slice(0, 80) || 'Answer', size: 'l' as const, ticker: symbols.length === 1 && isTicker(symbols[0]) && symbols[0] !== PORTFOLIO ? symbols[0] : null }
  if (linked.length) {
    const tail = named ? `\n\nAlso used: ${named.slice(0, 1500)}` : ''
    return {
      ...base,
      kind: 'research',
      settings: { text: `${cut(answer, TEXT - tail.length)}${tail}`, sources: linked.map((s) => ({ name: s.name, url: s.url!, accessed: todayPerth(new Date(a.at)) })) },
    }
  }
  const tail = named ? `\n\nSources: ${named.slice(0, 600)}` : '\n\nNo source was given with this answer.'
  return { ...base, kind: 'note', settings: { text: `${cut(answer, NOTE - tail.length)}${tail}` } }
}

function add(widget: NewWidget): void {
  const done = editWidgets((f, who) => addWidget(f, widget, who))
  if (!done) return // the reason was said in a toast
  const where = widget.ticker ? `the ${displayTicker(widget.ticker)} page` : 'the Portfolio page'
  toast(`Pinned to ${where}.`, { label: 'Undo', run: () => void editWidgets((f, who) => undoChange(f, done, who)) })
}

export function pinAnswer(answerId: string): void {
  const { files, index } = getChats()
  for (const { file } of Object.values(files)) {
    const at = file.messages.findIndex((m) => m.id === answerId)
    const a = file.messages[at]
    if (a?.role !== 'assistant') continue
    const q = file.messages.slice(0, at).findLast((m): m is Question => m.role === 'user')
    const title = index.chats.find((c) => c.id === file.id)?.title ?? 'Answer'
    return add(answerWidget(newId('w'), title, q, a))
  }
}

/** A comparison as a table that stays up to date (not the figures of the moment). */
export function pinTable(a: Attached): void {
  if (!a.symbols?.length) return
  add({ id: newId('w'), ticker: null, kind: 'table', title: a.label.slice(0, 80), size: 'l', settings: { symbols: a.symbols, metrics: ['price', 'day', 'marketCap', 'pe', 'ps', 'netMargin', 'debtToEquity'] } })
}
