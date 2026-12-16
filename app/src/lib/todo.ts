import { IS_JARVIS } from '../edition'
import { addDays, addMonths, DAY_SHORT, diffDays, monthIndex, prettyTime, shortDate, weekday } from './dates'

export type Priority = 1 | 2 | 3 | 4

export interface Subtask {
  id: string
  title: string
  done: boolean
}

/** Shape of one item in jarvis-data todos/items.json (schemas/todos.items.schema.json). */
export interface Todo {
  id: string
  title: string
  desc: string | null
  due: string | null
  dueTime: string | null
  priority: Priority
  categories: string[]
  labels: string[]
  section: string | null
  repeat: string | null
  subtasks: Subtask[]
  done: boolean
  doneAt: string | null
  created: string
  updated: string
  /** Discord reminder (phase-7 "Reminders"): missing = at dueTime if set; null = none */
  remind?: TodoRemind | null
}

/** A clock time on the due date, or minutes before dueTime; `every` = repeat until done (minutes). */
export type TodoRemind = ({ time: string } | { before: number }) & { every?: RepeatEvery | null }
export type RepeatEvery = 15 | 30 | 60
export const REPEAT_EVERY: RepeatEvery[] = [15, 30, 60]

export interface Category {
  name: string
  color: string
}

export interface SavedFilter {
  id: string
  name: string
  categories?: string[]
  labels?: string[]
  priority?: number | null
  due?: 'any' | 'overdue' | 'today' | 'week' | 'none'
}

/** jarvis-data todos/settings.json */
export interface TodoSettings {
  categories: Category[]
  labels: string[]
  priorityNames: Record<'1' | '2' | '3' | '4', string>
  filters: SavedFilter[]
  updated: string
}

export const DEFAULT_SETTINGS: TodoSettings = {
  // the friend's copy starts with general categories, not Sahaj's (edition.ts); he can rename them
  categories: IS_JARVIS
    ? [
        { name: 'School', color: '#5B8CFF' },
        { name: 'AI', color: '#F26B2B' },
        { name: 'Finance', color: '#2BB673' },
        { name: 'Muay Thai', color: '#E5484D' },
        { name: 'Personal', color: '#B38CFF' },
        { name: 'Other', color: '#9A9AA8' },
      ]
    : [
        { name: 'School', color: '#5B8CFF' },
        { name: 'Work', color: '#F26B2B' },
        { name: 'Finance', color: '#2BB673' },
        { name: 'Health', color: '#E5484D' },
        { name: 'Personal', color: '#B38CFF' },
        { name: 'Other', color: '#9A9AA8' },
      ],
  labels: [],
  priorityNames: { 1: 'Priority 1', 2: 'Priority 2', 3: 'Priority 3', 4: 'Priority 4' },
  filters: [],
  updated: '1970-01-01T00:00:00.000Z',
}

export const PRIORITY_COLOR: Record<Priority, string> = {
  1: '#F26B2B',
  2: '#E8A33D',
  3: '#5B8CFF',
  4: '#6B6B78',
}

export function newId(prefix = 't'): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
}

// ---------- due labels ----------

export type DueTone = 'overdue' | 'today' | 'soon' | 'later' | 'none'

export function dueInfo(t: Pick<Todo, 'due' | 'dueTime'>, today: string): { label: string; tone: DueTone } {
  if (!t.due) return { label: '', tone: 'none' }
  const d = diffDays(t.due, today)
  const time = t.dueTime ? ` ${prettyTime(t.dueTime)}` : ''
  if (d < 0) return { label: `Overdue ${-d}d`, tone: 'overdue' }
  if (d === 0) return { label: `Today${time}`, tone: 'today' }
  if (d === 1) return { label: `Tomorrow${time}`, tone: 'soon' }
  if (d < 7) return { label: `due ${DAY_SHORT[weekday(t.due)]}${time}`, tone: 'soon' }
  return { label: `due ${shortDate(t.due)}`, tone: 'later' }
}

// ---------- sorting and tabs ----------

/** Spec order: overdue, due today by time, upcoming by date, then no date; ties by priority. */
export function compareTodos(a: Todo, b: Todo, today: string): number {
  const rank = (t: Todo) => (!t.due ? 3 : t.due < today ? 0 : t.due === today ? 1 : 2)
  const ra = rank(a)
  const rb = rank(b)
  if (ra !== rb) return ra - rb
  if (a.due && b.due && a.due !== b.due) return a.due < b.due ? -1 : 1
  const ta = a.dueTime ?? '99:99'
  const tb = b.dueTime ?? '99:99'
  if (ta !== tb) return ta < tb ? -1 : 1
  if (a.priority !== b.priority) return a.priority - b.priority
  return a.created < b.created ? -1 : 1
}

export type TabId = 'important' | 'today' | 'all' | `filter:${string}`

export function matchesFilter(t: Todo, f: SavedFilter, today: string): boolean {
  if (f.categories?.length && !f.categories.some((c) => t.categories.includes(c))) return false
  if (f.labels?.length && !f.labels.some((l) => t.labels.includes(l))) return false
  if (f.priority && t.priority !== f.priority) return false
  switch (f.due ?? 'any') {
    case 'overdue':
      return !!t.due && t.due < today
    case 'today':
      return !!t.due && t.due <= today
    case 'week':
      return !!t.due && t.due <= addDays(today, 6)
    case 'none':
      return !t.due
    default:
      return true
  }
}

export function tabItems(todos: Todo[], tab: TabId, today: string, filters: SavedFilter[]): Todo[] {
  const open = todos.filter((t) => !t.done)
  let list: Todo[]
  if (tab === 'important') list = open.filter((t) => t.priority === 1)
  else if (tab === 'today') list = open.filter((t) => !!t.due && t.due <= today)
  else if (tab === 'all') list = open
  else {
    const f = filters.find((x) => `filter:${x.id}` === tab)
    list = f ? open.filter((t) => matchesFilter(t, f, today)) : []
  }
  return [...list].sort((a, b) => compareTodos(a, b, today))
}

/** "Needs you" = overdue or due today. Drives the ember glow. */
export function needsYou(t: Todo, today: string): boolean {
  return !t.done && !!t.due && t.due <= today
}

// ---------- repeat rules ----------

const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

function dayIndex(word: string): number {
  return DAY_NAMES.findIndex((d) => word.toLowerCase().startsWith(d))
}

export interface RepeatRule {
  unit: 'day' | 'week' | 'month' | 'year' | 'weekday' | 'days-of-week'
  n: number
  days?: number[]
}

/** Understands: every day, every weekday, every week, every 2 weeks, every 3 days, every month, every year, every mon, every mon, thu. */
export function parseRepeat(text: string | null): RepeatRule | null {
  if (!text) return null
  const m = text.trim().toLowerCase().match(/^every\s+(?:(\d+)\s+)?(.+)$/)
  if (!m) return null
  const n = m[1] ? Math.max(1, Number(m[1])) : 1
  const rest = m[2].trim()
  if (/^days?$/.test(rest)) return { unit: 'day', n }
  if (/^weekdays?$/.test(rest)) return { unit: 'weekday', n: 1 }
  if (/^weeks?$/.test(rest)) return { unit: 'week', n }
  if (/^months?$/.test(rest)) return { unit: 'month', n }
  if (/^years?$/.test(rest)) return { unit: 'year', n }
  const days = rest
    .split(/[\s,]+/)
    .filter((w) => w && w !== 'and')
    .map(dayIndex)
  if (days.length && days.every((d) => d >= 0)) return { unit: 'days-of-week', n: 1, days: [...new Set(days)].sort() }
  return null
}

/** Next due date after ticking. Counts from the later of the old due date and today, so an overdue daily task lands on tomorrow, not yesterday. */
export function nextDue(rule: RepeatRule, due: string | null, today: string): string {
  const base = due && due > today ? due : today
  switch (rule.unit) {
    case 'day':
      return addDays(base, rule.n)
    case 'week':
      return addDays(base, 7 * rule.n)
    case 'month':
      return addMonths(base, rule.n)
    case 'year':
      return addMonths(base, 12 * rule.n)
    case 'weekday': {
      let d = addDays(base, 1)
      while (weekday(d) === 0 || weekday(d) === 6) d = addDays(d, 1)
      return d
    }
    case 'days-of-week': {
      let d = addDays(base, 1)
      for (let i = 0; i < 7 && !rule.days!.includes(weekday(d)); i++) d = addDays(d, 1)
      return d
    }
  }
}

/** First due date for a new repeating task with no date given. */
export function firstDue(rule: RepeatRule, today: string): string {
  if (rule.unit === 'days-of-week') return rule.days!.includes(weekday(today)) ? today : nextDue(rule, today, today)
  if (rule.unit === 'weekday') return weekday(today) % 6 === 0 ? nextDue(rule, today, today) : today
  return today
}

// ---------- quick add ----------

export interface QuickAdd {
  title: string
  priority: Priority
  categories: string[]
  labels: string[]
  due: string | null
  dueTime: string | null
  repeat: string | null
  /** from "remind 5pm" / "remind 17:30" / "remind 1h before"; absent when not typed */
  remind?: TodoRemind
}

function parseClock(s: string): string | null {
  const m = s.toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?(am|pm)?$/)
  if (!m) return null
  let h = Number(m[1])
  const min = m[2] ? Number(m[2]) : 0
  if (!m[3] && !m[2]) return null // bare number is not a time
  if (m[3] === 'pm' && h < 12) h += 12
  if (m[3] === 'am' && h === 12) h = 0
  if (h > 23 || min > 59) return null
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`
}

/**
 * Todoist-style quick add: "Essay draft p1 #School @exam fri 5pm every mon".
 * Categories must already exist (matched without case or spaces); unknown #words stay in the title.
 */
export function parseQuickAdd(input: string, today: string, categories: string[]): QuickAdd {
  let text = ` ${input.trim()} `
  const out: QuickAdd = { title: '', priority: 4, categories: [], labels: [], due: null, dueTime: null, repeat: null }

  // repeat first, so "every mon" isn't read as a plain weekday
  text = text.replace(/\s(every(?:\s+\d+)?\s+(?:day|days|weekday|weekdays|week|weeks|month|months|year|years|(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*(?:\s*,\s*|\s+and\s+|\s+)?)+))(?=\s)/i, (_m, r: string) => {
    const rule = parseRepeat(r.trim())
    if (rule) out.repeat = r.trim().toLowerCase().replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ')
    return rule ? ' ' : ` ${r}`
  })

  text = text.replace(/\sp([1-4])(?=\s)/i, (_m, p: string) => {
    out.priority = Number(p) as Priority
    return ' '
  })

  // #Category (longest match first, so "#Muay Thai" and "#MuayThai" both work)
  const sorted = [...categories].sort((a, b) => b.length - a.length)
  let i = text.indexOf('#')
  while (i >= 0) {
    const after = text.slice(i + 1)
    let hit: { cat: string; len: number } | null = null
    for (const c of sorted) {
      for (const form of [c, c.replace(/\s+/g, '')]) {
        if (after.toLowerCase().startsWith(form.toLowerCase()) && /^\s/.test(after.slice(form.length))) {
          hit = { cat: c, len: form.length }
          break
        }
      }
      if (hit) break
    }
    if (hit) {
      if (!out.categories.includes(hit.cat)) out.categories.push(hit.cat)
      text = text.slice(0, i) + ' ' + text.slice(i + 1 + hit.len)
    }
    i = text.indexOf('#', hit ? i : i + 1)
  }

  text = text.replace(/\s@([\w-]+)(?=\s)/g, (_m, l: string) => {
    if (!out.labels.includes(l)) out.labels.push(l)
    return ' '
  })

  // remind: "remind 5pm", "remind 17:30", "remind 1h before". Before the plain time rule below,
  // so the 5pm after "remind" is a reminder time, not the due time.
  text = text.replace(/\sremind(?:\s+me)?\s+(\d{1,3})\s*(h|hrs?|hours?|m|mins?|minutes?)\s+before(?=\s)/i, (whole, n: string, u: string) => {
    const min = Number(n) * (u.toLowerCase().startsWith('h') ? 60 : 1)
    if (min < 1 || min > 720) return whole // same cap as the schema and Jarvis (12 h)
    out.remind = { before: min }
    return ' '
  })
  if (!out.remind) {
    text = text.replace(/\sremind(?:\s+me)?(?:\s+at)?\s+(\d{1,2}(?::\d{2})?(?:\s?(?:am|pm))?)(?=\s)/i, (whole, t: string) => {
      const c = parseClock(t.replace(/\s/g, ''))
      if (!c) return whole
      out.remind = { time: c }
      return ' '
    })
  }

  // time: "at 5pm", "5:30pm", "17:00"; the first number that is a real time (so "chapter 3 fri 5pm" works)
  text = text.replace(/\s(?:at\s+)?(\d{1,2}(?::\d{2})?(?:am|pm)?)(?=\s)/gi, (whole, t: string) => {
    if (out.dueTime) return whole
    const c = parseClock(t)
    if (!c) return whole
    out.dueTime = c
    return ' '
  })

  // date words
  const dateRules: [RegExp, (m: RegExpMatchArray) => string | null][] = [
    [/\s(today|tod)(?=\s)/i, () => today],
    [/\s(tomorrow|tmr|tmrw)(?=\s)/i, () => addDays(today, 1)],
    [/\snext week(?=\s)/i, () => {
      let d = addDays(today, 1)
      while (weekday(d) !== 1) d = addDays(d, 1)
      return d
    }],
    [/\s(?:on\s+)?(mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun)(?:day|nesday|sday|urday)?(?=\s)/i, (m) => {
      const target = dayIndex(m[1])
      let d = addDays(today, 1)
      while (weekday(d) !== target) d = addDays(d, 1)
      return d
    }],
    [/\s(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?=\s)/i, (m) => dayMonth(Number(m[1]), monthIndex(m[2]), today)],
    [/\s(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})(?=\s)/i, (m) => dayMonth(Number(m[2]), monthIndex(m[1]), today)],
  ]
  for (const [re, fn] of dateRules) {
    const m = text.match(re)
    if (m) {
      const d = fn(m)
      if (d) {
        out.due = d
        text = text.replace(re, ' ')
        break
      }
    }
  }

  if (out.dueTime && !out.due) out.due = today
  if (out.repeat && !out.due) out.due = firstDue(parseRepeat(out.repeat)!, today)
  if (out.remind && !out.due) out.due = today
  out.title = text.replace(/\s+/g, ' ').trim()
  return out
}

function dayMonth(day: number, month: number, today: string): string | null {
  if (month < 0 || day < 1 || day > 31) return null
  const at = (y: number) => `${y}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
  const fits = (y: number) => day <= new Date(Date.UTC(y, month + 1, 0)).getUTCDate()
  // the next real date on or after today: "31 feb" never is; "29 feb" waits for a leap year
  for (let y = Number(today.slice(0, 4)), end = y + 8; y <= end; y++) if (at(y) >= today && fits(y)) return at(y)
  return null
}
