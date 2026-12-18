// Reminder planning (Phase 7d). Pure: no network, no browser APIs. The app, jarvis-mcp and the
// news job call planReminders() and save the result as reminders/queue.json; the Cloudflare
// Worker (worker-cron/) only reads that small file and sends what is due (remindersend.ts).
//
// What gets a reminder (docs/spec/phase-7.md):
//  - a block, `remindLead` minutes before it starts (routine and all-day blocks never; remindMin null = none)
//  - a to-do at its reminder time (todoRemind: own time, minutes before dueTime, or dueTime), not done
//  - each habit at its own remindAt; habits sharing a time on a day come in one message
//  - "repeat until done": again every 15/30/60 min in free time (max 12 a day), until it is ticked
//    in Jarvis (the Worker re-reads todos/items.json and habits/log.json before each send)
// Quiet hours (00-core B1.5, quiet.ts) decide each item once, from its due time:
//  - block reminder: dropped when Sahaj is not free
//  - to-do: held to the next free time, text "(was due 10:00)"
//  - habit message: held to the next free time the same day, otherwise dropped
// `snoozeUntil` pauses everything due before that time.
import { addDays } from './dates'
import { isSnoozed, type AlertSettings } from './alerts'
import { createdDay, isDone, scheduledOn, type Habit, type HabitLog } from './habits'
import { nextFree, quietSource, quietState, type Term } from './quiet'
import { HELD_WINDOW_MS, perthHm, SEND_WINDOW_MS, type Queue, type QueueItem } from './remindersend'
import { expandRepeats, iso, ms, remindLead, wall, type Block } from './schedule'
import type { Todo, TodoRemind } from './todo'

export const HORIZON_MS = 48 * 3600_000
/** The friend's Dashboard plans a week ahead: only his app writes his queue, so it keeps working if he opens it weekly. */
export const DASHBOARD_HORIZON_MS = 7 * 24 * 3600_000
export const DEFAULT_HABIT_TIME = '18:00'
const MAX_ITEMS = 200
const MAX_LEAD_MIN = 120
/** repeat-until-done: at most this many pings for one reminder in one day */
export const MAX_PER_DAY = 12

export interface PlanInput {
  blocks: Block[]
  todos: Todo[]
  habits: Habit[]
  habitLog: HabitLog
  settings?: AlertSettings | null
  terms?: Term[] | null
  now: Date | number
  /** how far ahead to plan (default HORIZON_MS, 48 h) */
  horizonMs?: number
}

const HM = /^([01]\d|2[0-3]):[0-5]\d$/

const hmPlus = (hm: string, min: number): string | null => {
  const m = Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3)) + min
  return m < 0 || m >= 1440 ? null : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/**
 * When a to-do reminds on its due date (Perth "HH:MM"), and its repeat interval.
 * remind missing = at dueTime (none without one); null = none; {time}; {before: min} before dueTime
 * (none without a dueTime, or if that would fall on the day before).
 */
export function todoRemind(t: Pick<Todo, 'dueTime' | 'remind'>): { hm: string; every: TodoRemind['every'] } | null {
  const r = t.remind
  const dueTime = t.dueTime && HM.test(t.dueTime) ? t.dueTime : null
  if (r === null) return null
  if (r === undefined) return dueTime ? { hm: dueTime, every: null } : null
  if ('time' in r) return HM.test(r.time) ? { hm: r.time, every: r.every ?? null } : null
  if ('before' in r && dueTime && Number.isInteger(r.before) && r.before >= 0) {
    const hm = hmPlus(dueTime, -r.before)
    return hm ? { hm, every: r.every ?? null } : null
  }
  return null
}
const stamp = (s: string | undefined) => (s ? Date.parse(s) : NaN)

export function planReminders(a: PlanInput): Queue {
  const now = typeof a.now === 'number' ? a.now : a.now.getTime()
  const horizon = now + (a.horizonMs ?? HORIZON_MS)
  const settings = a.settings ?? null
  // the friend's own quiet hours when he set them, else Sahaj's routine with his school terms
  const quiet = quietSource(settings?.quietHours, a.terms)
  const items: QueueItem[] = []
  const at = (t: number) => new Date(t).toISOString()

  // ---- blocks: remindLead minutes before the start
  const lead = (b: Block): number | null => {
    const base = remindLead(b)
    if (base === null) return null
    const l = b.remindMin === undefined && Number.isInteger(settings?.leadMinutes) ? (settings!.leadMinutes as number) : base
    return Math.min(Math.max(l, 0), MAX_LEAD_MIN)
  }
  for (const b of expandRepeats(a.blocks, now, horizon + MAX_LEAD_MIN * 60_000)) {
    const l = lead(b)
    if (l === null) continue
    const start = ms(b.start)
    const due = start - l * 60_000
    if (due > horizon || start <= now) continue
    if (stamp(b.updated) > due) continue // made or moved after its reminder time: he knows
    if (quietState(due, quiet).kind !== 'free') continue // block reminders are dropped in quiet time
    items.push({ id: `block|${b.id}|${b.start}`, kind: 'block', at: at(due), send: at(due), expire: at(Math.min(start, due + SEND_WINDOW_MS)), title: b.title.slice(0, 120), start: b.start })
  }

  // repeat-until-done: again every `every` min after `send`, the same Perth day, only while free,
  // stopping at sleep; at most MAX_PER_DAY pings a day counting the first one
  const repeats = (first: QueueItem, send: number, every: number): QueueItem[] => {
    const out: QueueItem[] = []
    const { was: _held, ...base } = first // a repeat is never "held"
    const day = wall(send).date
    const step = every * 60_000
    for (let n = 1, t = send + step; n < MAX_PER_DAY && t <= horizon && wall(t).date === day; t += step) {
      const q = quietState(t, quiet).kind
      if (q === 'sleep') break
      if (q !== 'free') continue // skipped, not held: the next repeat in free time carries on
      const expire = t + Math.min(SEND_WINDOW_MS, step)
      if (expire > now) out.push({ ...base, id: `${first.chain}#${n}`, at: at(t), send: at(t), expire: at(expire), n })
      n++
    }
    return out
  }
  const everyOf = (e: unknown): number | null => (e === 15 || e === 30 || e === 60 ? e : null)

  // ---- to-dos: at their reminder time (todoRemind), held by quiet hours; repeats while not done
  for (const t of a.todos) {
    if (t.done || !t.due) continue
    const r = todoRemind(t)
    if (!r) continue
    const every = everyOf(r.every)
    // one day normally; with repeats an unfinished task starts again each day (overdue)
    const lastDay = every ? wall(horizon).date : t.due
    for (let d = every && t.due < wall(now).date ? wall(now).date : t.due; d <= lastDay; d = addDays(d, 1)) {
      const due = ms(iso(d, r.hm))
      if (!Number.isFinite(due)) break
      const send = nextFree(due, quiet) // = due when free
      const held = send > due
      if (send > horizon) break
      const chain = `todo|${t.id}|${d}T${r.hm}`
      const expire = send + (held ? HELD_WINDOW_MS : SEND_WINDOW_MS)
      const first: QueueItem = { id: chain, kind: 'todo', at: at(due), send: at(send), expire: at(expire), title: t.title.slice(0, 120), chain, n: 0, ref: t.id, due: t.due, ...(held ? { was: perthHm(due) } : {}) }
      const edited = !held && stamp(t.updated) > due // added or edited after it was already due: he knows
      if (!edited && expire > now) items.push(first)
      if (every) items.push(...repeats(first, send, every))
    }
  }

  // ---- habits: each habit's own time; habits sharing a time on a day arrive in one message
  for (let d = wall(now).date; d <= wall(horizon).date; d = addDays(d, 1)) {
    const open = a.habits.filter((h) => typeof h.remindAt === 'string' && HM.test(h.remindAt) && scheduledOn(h, d) && createdDay(h) <= d && !isDone(a.habitLog, d, h.id))
    for (const hm of [...new Set(open.map((h) => h.remindAt as string))].sort()) {
      const group = open.filter((h) => h.remindAt === hm)
      const due = ms(iso(d, hm))
      const send = nextFree(due, quiet)
      if (send > due && wall(send).date !== d) continue // held past midnight: dropped
      if (send > horizon) continue
      const held = send > due
      const expire = send + (held ? HELD_WINDOW_MS : SEND_WINDOW_MS)
      const chain = `habit|${d}|${hm}`
      const list = (hs: Habit[]) => hs.map((h) => ({ id: h.id, name: h.name.slice(0, 60) }))
      const first: QueueItem = { id: chain, kind: 'habit', at: at(due), send: at(send), expire: at(expire), title: '', date: d, habits: list(group), chain, n: 0 }
      if (expire > now) items.push(first)
      // repeats carry only the habits that asked for them, at the shortest interval among them
      const nagging = group.filter((h) => everyOf(h.remindEvery))
      if (nagging.length) {
        const every = Math.min(...nagging.map((h) => everyOf(h.remindEvery)!))
        items.push(...repeats({ ...first, habits: list(nagging) }, send, every))
      }
    }
  }

  const snoozed = isSnoozed(settings, now)
  const snoozeMs = snoozed ? Date.parse(settings!.snoozeUntil!) : NaN
  const kept = items.filter((i) => !snoozed || Date.parse(i.send) >= snoozeMs).sort((x, y) => Date.parse(x.send) - Date.parse(y.send) || (x.id < y.id ? -1 : 1)).slice(0, MAX_ITEMS)
  return { v: 1, built: at(now), until: at(horizon), snoozeUntil: snoozed ? new Date(snoozeMs).toISOString() : null, items: kept }
}

/** Same plan apart from the build time? (Saving only when it changed keeps commits quiet.) */
export const sameQueue = (a: Queue | null | undefined, b: Queue): boolean =>
  !!a && a.snoozeUntil === b.snoozeUntil && JSON.stringify(a.items) === JSON.stringify(b.items)
