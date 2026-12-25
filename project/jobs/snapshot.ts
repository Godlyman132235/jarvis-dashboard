// Snapshot v1: one short page of Sahaj's day for Jarvis to read instead of every data file.
// Plain code, no model. Every line comes from jarvis-data; sections for unbuilt phases are left out.
import { hideAmounts } from '../api/_lib/chatPrivacy.js'
import { DAY_SHORT, todayPerth, clockPerth, weekday } from '../app/src/lib/dates'
import { isDone, scheduledOn, streak, type Habit, type HabitLog } from '../app/src/lib/habits'
import { compareTodos, dueInfo, type Todo } from '../app/src/lib/todo'
import { blocksOn, currentBlock, wall, type Block } from '../app/src/lib/schedule'

export interface RequestLite {
  id: string
  text: string
  status: 'pending' | 'done'
}

const MAX = 8

/** His own words (a to-do, a request, a block): when they are about shares, amounts and counts stay out of the snapshot.
 *  The full text is still in the app and in list_todos / list_requests. */
const own = (text: string) => (/\b(?:shares?|units?|lots?|parcels?|holdings?|portfolio|stocks?)\b/i.test(text) || /\d\s*[x×]?\s*[A-Z]{2,5}(?:\.AX)?\b/.test(text) ? hideAmounts(text) : text)

function line(t: Todo, today: string): string {
  const due = dueInfo(t, today).label
  const bits = [due, t.priority < 4 ? `P${t.priority}` : '', t.categories.map((c) => `#${c}`).join(' '), t.repeat ? `(${t.repeat})` : '']
    .filter(Boolean)
    .join(' · ')
  return `- ${own(t.title)}${bits ? ` — ${bits}` : ''} [${t.id}]`
}

function block(title: string, list: Todo[], today: string): string[] {
  if (!list.length) return []
  const out = [`${title} (${list.length}):`, ...list.slice(0, MAX).map((t) => line(t, today))]
  if (list.length > MAX) out.push(`- …and ${list.length - MAX} more`)
  return out
}

export function buildSnapshot(
  data: { todos: Todo[]; habits: Habit[]; log: HabitLog; requests: RequestLite[]; blocks?: Block[]; portfolio?: string[]; news?: string[]; world?: string[] },
  now: Date = new Date(),
): string {
  const today = todayPerth(now)
  const open = data.todos.filter((t) => !t.done).sort((a, b) => compareTodos(a, b, today))
  const overdue = open.filter((t) => t.due && t.due < today)
  const dueToday = open.filter((t) => t.due === today)
  const important = open.filter((t) => t.priority === 1 && !(t.due && t.due <= today))

  const out: string[] = [
    '# Jarvis snapshot',
    `${DAY_SHORT[weekday(today)]} ${today}, ${clockPerth(now)} Perth time. Source: jarvis-data.`,
    `written: ${now.toISOString()}`,
  ]
  if (data.blocks) {
    const t = now.getTime()
    const cur = currentBlock(data.blocks, t)
    out.push('', '## Schedule today')
    out.push(cur ? `Now: ${own(cur.title)} until ${wall(cur.end).hm}${cur.source === 'routine' ? ' (routine)' : ''}.` : 'Now: free.')
    const day = blocksOn(data.blocks, today).filter((b) => !(b.source === 'routine' && b.category === 'Rest'))
    if (!day.length) out.push('Nothing planned apart from sleep.')
    for (const b of day.slice(0, 10)) out.push(`- ${wall(b.start).hm}–${wall(b.end).hm} ${own(b.title)} (${b.category}${b.source === 'routine' ? ', routine' : ''}) [${b.id}]`)
  }
  out.push('', '## To-do')
  const lists = [...block('Overdue', overdue, today), ...block('Due today', dueToday, today), ...block('Important (P1, later)', important, today)]
  out.push(...(lists.length ? lists : ['Nothing overdue, due today or marked P1.']))
  out.push(`Open tasks in total: ${open.length}.`)

  out.push('', `## Habits today (${DAY_SHORT[weekday(today)]})`)
  const todays = data.habits.filter((h) => scheduledOn(h, today))
  if (!data.habits.length) out.push('No habits set up yet.')
  else if (!todays.length) out.push('Rest day for every habit.')
  for (const h of todays) {
    const done = isDone(data.log, today, h.id)
    out.push(`- [${done ? 'x' : ' '}] ${h.name} — streak ${streak(h, data.log, today)}d${done ? '' : h.remindAt ? `, reminder ${h.remindAt}` : ', no reminder'} [${h.id}]`)
  }

  const pending = data.requests.filter((r) => r.status === 'pending')
  if (data.portfolio?.length) out.push('', '## Portfolio (research only, not financial advice)', ...data.portfolio)
  if (data.news?.length) out.push('', '## Top news (headlines; open the app for sources and summaries)', ...data.news)
  if (data.world?.length) out.push('', '## World map', ...data.world.slice(0, 3))
  out.push('', '## Requests from the app')
  if (!pending.length) out.push('None waiting.')
  else {
    out.push(`${pending.length} waiting (say "check my requests" to do them):`)
    for (const r of pending.slice(0, 5)) {
      const text = own(r.text)
      out.push(`- ${text.length > 90 ? `${text.slice(0, 89)}…` : text} [${r.id}]`)
    }
    if (pending.length > 5) out.push(`- …and ${pending.length - 5} more`)
  }
  return out.join('\n') + '\n'
}
