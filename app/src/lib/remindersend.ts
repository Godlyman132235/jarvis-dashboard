// The send side of reminders (Phase 7d): the queue file's shape, "which items are due now" and
// the Discord message text. No browser APIs and no heavy imports, because the Cloudflare Worker
// (worker-cron/) runs this under a 10 ms CPU limit. The planning side is reminders.ts.
import { cleanText } from './alerts'
import type { WebhookMessage } from './discord'

export const QUEUE_PATH = 'reminders/queue.json'
/** How long a normal reminder stays sendable after its time (a late timer still delivers it). */
export const SEND_WINDOW_MS = 30 * 60_000
/** A held reminder (released after quiet hours) gets longer, so a timer outage does not lose it. */
export const HELD_WINDOW_MS = 3 * 3600_000

export interface QueueHabit {
  id: string
  name: string
}

/** One reminder in reminders/queue.json. Times are ISO strings. */
export interface QueueItem {
  /** stable: the same reminder always has the same id (the Worker remembers sent ids) */
  id: string
  kind: 'block' | 'todo' | 'habit'
  /** when it was due (block: start minus lead time) */
  at: string
  /** earliest time to send: `at`, or later when quiet hours held it */
  send: string
  /** do not send after this */
  expire: string
  /** block or to-do title (empty for habits) */
  title: string
  /** block: when it starts */
  start?: string
  /** to-do held by quiet hours: the Perth time it was due, "HH:MM" */
  was?: string
  /** habit message: today's scheduled habits not ticked when the queue was built */
  habits?: QueueHabit[]
  /** habit message: the Perth date it is for (the Worker re-checks that day's ticks) */
  date?: string
  /** to-do/habit: the first ping's id; every repeat of it shares this */
  chain?: string
  /** 0 = first ping, 1.. = repeat number (repeats until it is ticked in Jarvis) */
  n?: number
  /** to-do: its id in todos/items.json (the Worker re-checks it is still not done before sending) */
  ref?: string
  /** to-do: its due date, for "due today" / "overdue since" */
  due?: string
}

export interface Queue {
  v: 1
  built: string
  /** the next 48 hours are planned up to here */
  until: string
  snoozeUntil: string | null
  items: QueueItem[]
}

/** Perth wall time "HH:MM" (Perth has no daylight saving: always UTC+8). */
export const perthHm = (t: number | string): string => {
  const x = typeof t === 'number' ? t : Date.parse(t)
  return new Date(x + 8 * 3600_000).toISOString().slice(11, 16)
}

const time = (s: string) => Date.parse(s)

/** Items that may be sent right now. Snooze: anything due before `snoozeUntil` is paused, for good. */
export function dueItems(q: Queue | null | undefined, now: number, sent: (id: string) => boolean = () => false): QueueItem[] {
  if (!q || !Array.isArray(q.items)) return []
  const snooze = q.snoozeUntil ? time(q.snoozeUntil) : NaN
  return q.items
    .filter((i) => {
      const send = time(i.send)
      const expire = time(i.expire)
      if (!Number.isFinite(send) || !Number.isFinite(expire)) return false
      if (Number.isFinite(snooze) && send < snooze) return false
      return send <= now && now < expire && !sent(i.id)
    })
    .sort((a, b) => time(a.send) - time(b.send) || (a.id < b.id ? -1 : 1))
}

/** Drop habits that were ticked since the queue was built (log: habits/log.json). Empty habit messages disappear. */
export function withoutTicked(items: QueueItem[], log: Record<string, string[]>): QueueItem[] {
  return items
    .map((i) => (i.kind === 'habit' ? { ...i, habits: (i.habits ?? []).filter((h) => !(i.date && log[i.date]?.includes(h.id))) } : i))
    .filter((i) => i.kind !== 'habit' || (i.habits ?? []).length > 0)
}

/**
 * Drop to-do pings for to-dos ticked since the queue was built (todos: todos/items.json): done,
 * deleted, or (repeating) already moved on to their next date. Repeats stop the moment it is ticked.
 */
export function withoutDoneTodos(items: QueueItem[], todos: { id: string; done: boolean; due: string | null }[]): QueueItem[] {
  const byId = new Map(todos.map((t) => [t.id, t]))
  return items.filter((i) => {
    if (i.kind !== 'todo' || !i.ref) return true
    const t = byId.get(i.ref)
    return !!t && !t.done && (!i.due || t.due === i.due)
  })
}

const word = (s: string, max: number) => cleanText(s, max) || 'Untitled'

/**
 * One message for everything due now (bundled). Text from titles is untrusted: cleanText strips
 * mentions, links and markup, and the sender always posts allowed_mentions {parse: []}.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** Perth date "YYYY-MM-DD" (UTC+8, no daylight saving). */
export const perthDate = (t: number): string => new Date(t + 8 * 3600_000).toISOString().slice(0, 10)
const dayMonth = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1] ?? ''}`.trim()

function todoLine(i: QueueItem, now: number): string {
  const t = word(i.title, 80)
  if (i.n) return `⏰ ${t}, still not done (reminder ${i.n + 1})`
  if (i.was) return `⏰ ${t}, not done yet (was due ${i.was})`
  if (!i.due) return `⏰ ${t}, due now`
  const today = perthDate(now)
  return `⏰ ${t}, not done yet (${i.due >= today ? 'due today' : `overdue since ${dayMonth(i.due)}`})`
}

/**
 * One message for everything due now (bundled). Text from titles is untrusted: cleanText strips
 * mentions, links and markup, and the sender always posts allowed_mentions {parse: []}.
 * To-dos and habits come again at their repeat time until they are ticked in Jarvis.
 */
export function buildReminderMessage(items: QueueItem[], now: number): WebhookMessage | null {
  if (!items.length) return null
  const lines: string[] = []
  for (const i of items) {
    if (i.kind === 'block') {
      const mins = Math.max(1, Math.round(((i.start ? time(i.start) : now) - now) / 60_000))
      lines.push(`• ${word(i.title, 80)} starts at ${perthHm(i.start ?? i.at)} (in ${mins} min)`)
    } else if (i.kind === 'todo') {
      lines.push(`• ${todoLine(i, now)}`)
    } else {
      const names = (i.habits ?? []).map((h) => cleanText(h.name, 40)).filter(Boolean)
      if (!names.length) continue
      lines.push(i.n ? `• ⏰ Habits still not ticked: ${names.join(', ')} (reminder ${i.n + 1})` : `• ⏰ Habits not ticked yet: ${names.join(', ')}`)
    }
  }
  if (!lines.length) return null
  const content = `**Reminders** (Perth time)\n${lines.join('\n')}`
  return { content: content.length <= 2000 ? content : `${content.slice(0, 1990).trimEnd()}…` }
}
