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

export interface Company {
  ticker: string | null
  name?: string | null
}

const TRADING = /\b(?:shares?|units?|lots?|parcels?|holdings?|hold|held|own|owned|portfolio|stocks?|stake|position|buy|buys|buying|bought|sell|sells|selling|sold|purchased?|invest\w*|trades?|traded|trading|dividends?|brokerage|cost base|profits?|gains?|net worth)\b/i
/** "7331 AAPL", "AAPL: 7331", "twelve NVDA"; a year after capitals ("WACE 2027") is not a count */
const NEAR_TICKER = /(?:\d|\b(?:[Oo]ne|[Tt]wo|[Tt]hree|[Ff]our|[Ff]ive|[Ss]ix|[Ss]even|[Ee]ight|[Nn]ine|[Tt]en|[Ee]leven|[Tt]welve|[a-zA-Z]+teen|[a-zA-Z]+ty(?:[ -][a-z]+)?|[Dd]ozen|[Hh]undred|[Tt]housand)\s)\s*(?:[x×]|of)?\s*[A-Z]{2,5}(?:\.AX)?\b|\b[A-Z]{2,5}(?:\.AX)?\b[\s,:x×@-]*(?:A|US)?\$?(?!(?:19|20)\d\d\b)\d/
/** "7331 at 123.45", "20 tsla @ 300", "5 tesla at $300" */
const TRADE = /\d\s*(?:[x×]|of)?\s*(?:[a-z.]+\s*){0,2}(?:@|\bat\s+(?=(?:A|US)?\$|\d+\.\d))/i
const PLAIN = /^(?:the|a|an|bank|national|general|american|first|united|new|global|international|commonwealth|australian|western|southern|northern|royal|advanced|applied)$/i
/** Tickers and first names that are everyday words ("the excursion cost $50"): the ticker counts in capitals or right beside a bare number, the name with its second word */
const EVERYDAY = /^(?:cost|live|ant|cop|hood|shield|rocket|now|all|low|open|snow|shop|net|key|cat|are|for|can|has|well|big|car|fun|run|play|fast|wish|team|path|gold|bill|block|target|gap|square|walt|eli)$/i
const escape = (t: string) => t.replace(/[.*+?^$()|{}[\]\\/]/g, '\\$&')

/** Finds his held and watched companies in a text, by ticker or by name, in any case. */
function companyFinder(companies: Company[]): (text: string) => boolean {
  const words = new Set<string>()
  const short = new Set<string>() // one or two letters: only in capitals or beside a number
  const capitals = new Set<string>()
  for (const c of companies) {
    const base = (c.ticker ?? '').replace(/\.[A-Z]{1,3}$/i, '')
    if (base) (EVERYDAY.test(base) ? capitals : base.length > 2 ? words : short).add(base.toUpperCase())
    const name = (c.name ?? '').split(/[\s,]+/).filter(Boolean)
    const known = PLAIN.test(name[0] ?? '') || EVERYDAY.test(name[0] ?? '') ? name.slice(0, 2).join(' ') : (name[0] ?? '')
    if (known.length > 2 && !PLAIN.test(known) && !EVERYDAY.test(known)) words.add(known.toUpperCase())
  }
  const any = [...words].map(escape).join('|')
  const few = [...short].map(escape).join('|')
  const caps = [...short, ...capitals].map(escape).join('|')
  const common = [...capitals].map(escape).join('|')
  const tests = [
    ...(any ? [new RegExp(`(?<![\\p{L}\\p{N}])(?:${any})(?![\\p{L}\\p{N}])`, 'iu')] : []),
    ...(caps ? [new RegExp(`(?<![\\p{L}\\p{N}])(?:${caps})(?![\\p{L}\\p{N}])`, 'u')] : []),
    ...(few ? [new RegExp(`\\d\\s*(?:[x×]|of)?\\s*(?:${few})(?![\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}])(?:${few})[\\s,:x×@-]*\\$?\\d`, 'iu')] : []),
    ...(common ? [new RegExp(`\\d\\s*(?:[x×]|of)?\\s*(?:${common})(?![\\p{L}\\p{N}])|(?<![\\p{L}\\p{N}])(?:${common})[\\s,:x×]*\\d`, 'iu')] : []),
  ]
  return (text) => tests.some((t) => t.test(text))
}

/** His own words (a to-do, a request, a block, a habit): when they could be about shares, amounts and counts stay out
 *  of the snapshot. The full text is still in the app and in list_todos / list_requests. "Pay $50 for the excursion" stays. */
function ownWords(companies: Company[]): (text: string) => string {
  const named = companyFinder(companies)
  return (text) => (TRADING.test(text) || NEAR_TICKER.test(text) || TRADE.test(text) || named(text) ? hideAmounts(text) : text)
}

type Own = (text: string) => string

function line(t: Todo, today: string, own: Own): string {
  const due = dueInfo(t, today).label
  const bits = [due, t.priority < 4 ? `P${t.priority}` : '', t.categories.map((c) => `#${c}`).join(' '), t.repeat ? `(${t.repeat})` : '']
    .filter(Boolean)
    .join(' · ')
  return `- ${own(t.title)}${bits ? ` — ${bits}` : ''} [${t.id}]`
}

function block(title: string, list: Todo[], today: string, own: Own): string[] {
  if (!list.length) return []
  const out = [`${title} (${list.length}):`, ...list.slice(0, MAX).map((t) => line(t, today, own))]
  if (list.length > MAX) out.push(`- …and ${list.length - MAX} more`)
  return out
}

export function buildSnapshot(
  data: { todos: Todo[]; habits: Habit[]; log: HabitLog; requests: RequestLite[]; blocks?: Block[]; portfolio?: string[]; news?: string[]; world?: string[]; companies?: Company[] },
  now: Date = new Date(),
): string {
  const today = todayPerth(now)
  const own = ownWords(data.companies ?? [])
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
  const lists = [...block('Overdue', overdue, today, own), ...block('Due today', dueToday, today, own), ...block('Important (P1, later)', important, today, own)]
  out.push(...(lists.length ? lists : ['Nothing overdue, due today or marked P1.']))
  out.push(`Open tasks in total: ${open.length}.`)

  out.push('', `## Habits today (${DAY_SHORT[weekday(today)]})`)
  const todays = data.habits.filter((h) => scheduledOn(h, today))
  if (!data.habits.length) out.push('No habits set up yet.')
  else if (!todays.length) out.push('Rest day for every habit.')
  for (const h of todays) {
    const done = isDone(data.log, today, h.id)
    out.push(`- [${done ? 'x' : ' '}] ${own(h.name)} — streak ${streak(h, data.log, today)}d${done ? '' : h.remindAt ? `, reminder ${h.remindAt}` : ', no reminder'} [${h.id}]`)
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
