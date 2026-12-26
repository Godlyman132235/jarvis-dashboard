// Changes the assistant suggests in a chat, and the plain code that carries them out after a tap on OK.
// The assistant never changes anything itself. What the page shows is worked out here, from the very values
// that will be written and from his own data, never from words the assistant wrote about it.
// Kept on this device only: the buttons are on the Mac where the question was asked, so nothing is done twice.
import { useSyncExternalStore } from 'react'
import { cardId, checkCard, renderCard, type Card } from '../lib/cards'
import { prettyTime, shortDate, timeRange, todayPerth, weekday, DAY_SHORT } from '../lib/dates'
import { findOccurrence, ms, toPerthIso, wall, type Block } from '../lib/schedule'
import { addBlock, createTodo, deleteBlock, deleteHabit, deleteTodo, deleteWatch, getState, upsertWatch } from '../lib/store'
import { createText } from '../lib/sync'
import { INDUSTRIES, watchId, type Industry } from '../lib/watchlist'
import type { Change } from './protocol'
import { onMac, tell } from './wire'

export interface Proposal {
  /** id of the answer it came with */
  answer: string
  /** p1, p2… within that answer */
  id: string
  change: Change
  /** 'sure' = a delete that was tapped once and asks again; 'doing' = being saved right now */
  state: 'waiting' | 'sure' | 'doing' | 'done' | 'no'
  /** why it could not be done; it can be tapped again */
  failed?: string
  at: string
}

const KEY = 'jarvis.proposals.v1'
const KEEP = 200
/** A second tap sooner than this is a double-click, not a yes. */
export const SURE_AFTER = 700
const PER_ANSWER = 20

type All = Record<string, Proposal>
const keyOf = (p: Pick<Proposal, 'answer' | 'id'>) => `${p.answer}/${p.id}`

function read(): All {
  try {
    const x: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return x && typeof x === 'object' && !Array.isArray(x) ? (x as All) : {}
  } catch {
    return {}
  }
}
let all: All = typeof localStorage === 'undefined' ? {} : read()
const listeners = new Set<() => void>()

/** Joined with what another window may have stored since. False when it could not be stored. */
function save(p: Proposal): boolean {
  all = Object.fromEntries(
    Object.entries({ ...all, ...read(), [keyOf(p)]: p })
      .sort(([, a], [, b]) => (a.at < b.at ? 1 : -1))
      .slice(0, KEEP),
  )
  let stored = true
  try {
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    stored = false
  }
  listeners.forEach((l) => l())
  return stored
}

const get = (key: string): Proposal | undefined => read()[key] ?? all[key]

/** A new suggestion. False = refused (too many in one answer). One that is already known stays as it is. */
export function addProposal(answer: string, id: string, change: Change): boolean {
  if (get(keyOf({ answer, id }))) return true
  if (Object.values(all).filter((p) => p.answer === answer).length >= PER_ANSWER) return false
  save({ answer, id, change, state: 'waiting', at: new Date().toISOString() })
  return true
}

export function useProposals(answer: string): Proposal[] {
  const now = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => void listeners.delete(l)
    },
    () => all,
    () => all,
  )
  return Object.values(now)
    .filter((p) => p.answer === answer)
    .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
}

// ---------- what it is, in words, and doing it ----------

export interface Plan {
  /** what OK does */
  title: string
  /** everything else that will be written, or that is about to go */
  details: string[]
  /** the text of a card, to read before OK */
  body?: string
  /** throws with a reason when it can't be done */
  run: () => void | Promise<void>
}

/** "today", "Fri 26 Dec"; another year is named. */
const dayOf = (d: string) => (d === todayPerth() ? 'today' : `${DAY_SHORT[weekday(d)]} ${shortDate(d)}${d.slice(0, 4) === todayPerth().slice(0, 4) ? '' : ` ${d.slice(0, 4)}`}`)
const span = (b: Pick<Block, 'start' | 'end'>) => {
  const [a, z] = [wall(b.start), wall(b.end)]
  return a.date === z.date ? `${dayOf(a.date)}, ${timeRange(a.hm, z.hm)}` : `${dayOf(a.date)}, ${prettyTime(a.hm)} to ${dayOf(z.date)}, ${prettyTime(z.hm)}`
}
const DAY = 24 * 60 * 60_000

/** What this suggestion would do right now, or why it can't be done. */
export function planOf(p: Pick<Proposal, 'answer' | 'id' | 'change' | 'at'>): Plan | { cant: string } {
  const c = p.change
  const s = getState()
  if (c.kind === 'watchlist') {
    const id = watchId(c.ticker, c.name)
    const what = c.ticker ? `${c.ticker}, ${c.name}` : c.name
    if (s.watch.some((w) => w.id === id)) return { cant: `${what} is already on your watchlist.` }
    return {
      title: `Add ${what} to your watchlist`,
      details: [`Under ${INDUSTRIES.find((i) => i.id === c.industry)!.label}${c.ticker ? '' : ', as a private company'}`, c.tier === 'major' ? 'Marked as major: one of the largest names in its industry' : 'Marked as emerging: listed since 2019, or smaller than US$10B', `Source: ${c.source}${c.sourceUrl ? ` (${c.sourceUrl})` : ''}`],
      run: () =>
        void upsertWatch({ id, ticker: c.ticker, name: c.name, industry: c.industry as Industry, listed: !!c.ticker, tier: c.tier, note: null, source: c.source, sourceUrl: c.sourceUrl ?? null, ipo: null, researched: null }),
    }
  }
  if (c.kind === 'todo') {
    const title = c.title.trim()
    if (!title) return { cant: 'The to-do has no name.' }
    const known = s.settings.categories.map((x) => x.name)
    const categories = known.filter((k) => c.categories?.some((x) => x.toLowerCase() === k.toLowerCase()))
    const due = c.due ?? (c.dueTime ? todayPerth() : null)
    return {
      title: `Add the to-do “${title}”`,
      details: [
        due ? `Due ${dayOf(due)}${c.dueTime ? `, ${prettyTime(c.dueTime)}` : ''}` : 'No due date',
        ...(c.priority && c.priority < 4 ? [`Priority ${c.priority}`] : []),
        ...(categories.length ? [`In ${categories.join(', ')}`] : []),
        ...(c.desc ? [`Note: ${c.desc}`] : []),
      ],
      run: () => {
        const t = createTodo({ title, desc: c.desc ?? '', due, dueTime: c.dueTime ?? null, priority: c.priority ?? 4, categories, labels: [], repeat: null }, { exact: true })
        if (!t) throw new Error('The to-do could not be added.')
      },
    }
  }
  if (c.kind === 'block') {
    const category = s.schedCats.find((x) => x.name.toLowerCase() === c.category.toLowerCase())?.name
    if (!category) return { cant: `Your schedule has no category called “${c.category}”.` }
    const long = ms(c.end) - ms(c.start)
    if (long <= 0 || long > DAY) return { cant: 'The times of this block don’t work: it must end after it starts, within 24 hours.' }
    const [start, end] = [toPerthIso(ms(c.start)), toPerthIso(ms(c.end))]
    return {
      title: `Add “${c.title}” to your schedule`,
      details: [span({ start, end }), `In ${category}`, ...(c.note ? [`Note: ${c.note}`] : [])],
      run: () => void addBlock({ title: c.title, category, start, end, note: c.note ?? null, source: 'jarvis' }),
    }
  }
  if (c.kind === 'card') {
    const card: Card = { ...c.card, author: 'roamies' }
    const wrong = checkCard(card)
    if (wrong.length) return { cant: `This card can’t be saved: ${wrong.join('; ')}.` }
    // the same suggestion always makes the same file, so trying again can't make a second one
    const id = `${cardId(new Date(p.at), card.title)}-${p.answer.slice(-6)}${p.id}`
    const sources = card.sources?.map((x) => x.name).join(', ')
    const { chart } = card
    return {
      title: `Save the card “${card.title}”`,
      details: [
        `A ${card.kind} card for ${card.panel}${card.ticker ? `, about ${card.ticker}` : ''}`,
        ...(sources ? [`Sources: ${sources}`] : []),
        ...(chart ? [`Chart: ${chart.type}, ${chart.series.map((x) => x.name).join(', ')}, ${chart.x.length} points`] : []),
        ...(card.confidence ? [`Confidence: ${card.confidence}`] : []),
      ],
      body: card.body,
      run: () => createText(`cards/${id}.md`, renderCard(card, id, p.at)),
    }
  }
  // delete: named from his own data, so the assistant can't call it something else
  if (c.item === 'todo') {
    const t = s.todos.find((x) => x.id === c.id)
    if (!t) return { cant: 'That to-do isn’t there any more.' }
    return { title: `Delete the to-do “${t.title}”`, details: [t.due ? `Due ${dayOf(t.due)}` : 'No due date'], run: () => void deleteTodo(t.id) }
  }
  if (c.item === 'habit') {
    const h = s.habits.find((x) => x.id === c.id)
    if (!h) return { cant: 'That habit isn’t there any more.' }
    return { title: `Delete the habit “${h.name}”`, details: [`On ${h.days.map((d) => DAY_SHORT[d]).join(', ')}`, 'Its ticks and streak go with it'], run: () => deleteHabit(h.id) }
  }
  if (c.item === 'watchlist') {
    const w = s.watch.find((x) => x.id === c.id)
    if (!w) return { cant: 'That company isn’t on your watchlist any more.' }
    return { title: `Remove ${w.ticker ? `${w.ticker}, ` : ''}${w.name} from your watchlist`, details: [], run: () => deleteWatch(w.id) }
  }
  const occ = findOccurrence(s.blocks, c.id)
  const b = occ?.master ?? s.blocks.find((x) => x.id === c.id)
  if (!b) return { cant: 'That block isn’t on your schedule any more.' }
  if (b.repeat && !occ) return { cant: `“${b.title}” repeats. Delete a whole series on the Schedule page.` }
  return {
    title: `Delete “${b.title}” from your schedule`,
    details: [span(occ ?? b), ...(occ ? ['Only this one; the others stay'] : [])],
    run: () => void deleteBlock(c.id),
  }
}

// ---------- the buttons ----------

const sureSince = new Map<string, number>()

/** OK. Does it once; a delete only asks again, and is done by the second tap. */
export async function accept(key: string): Promise<void> {
  all = { ...all, ...read() } // another window may have done it already
  listeners.forEach((l) => l())
  const p = all[key]
  if (!p || (p.state !== 'waiting' && p.state !== 'sure')) return
  if (p.change.kind === 'delete') {
    if (p.state === 'waiting') {
      sureSince.set(key, Date.now())
      save({ ...p, state: 'sure', failed: undefined })
      return
    }
    if (Date.now() - (sureSince.get(key) ?? 0) < SURE_AFTER) return
  }
  const back = (failed: string) => void save({ ...p, state: 'waiting', failed })
  const plan = planOf(p)
  if ('cant' in plan) return back(plan.cant)
  // marked first: if the app dies halfway it is not done a second time
  if (!save({ ...p, state: 'doing', failed: undefined })) return back('This device’s storage is full, so Jarvis can’t keep track of it. Nothing was changed.')
  try {
    await plan.run()
  } catch (e) {
    back(e instanceof Error ? e.message : 'It could not be done.')
    return report(p, 'failed')
  }
  save({ ...p, state: 'done', failed: undefined })
  report(p, 'done')
}

/** No, or "Keep it" when a delete asks again. */
export function decline(key: string): void {
  const p = get(key)
  if (!p || (p.state !== 'waiting' && p.state !== 'sure')) return
  save({ ...p, state: 'no', failed: undefined })
  report(p, 'no')
}

/** Let the assistant know, so it doesn't suggest it again. Nothing depends on it getting there. */
function report(p: Proposal, result: 'done' | 'no' | 'failed') {
  if (onMac()) void tell({ type: 'ok', answer: p.answer, proposal: p.id, result })
}
