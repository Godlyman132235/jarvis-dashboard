// Reminder planning (Phase 7d). Pure: no network, no browser APIs. The app, jarvis-mcp and the
// news job call planReminders() and save the result as reminders/queue.json; the Cloudflare
// Worker (worker-cron/) only reads that small file and sends what is due (remindersend.ts).
//
// What gets a reminder (docs/spec/phase-7.md):
//  - a block, `remindLead` minutes before it starts (routine and all-day blocks never; remindMin null = none)
//  - a to-do at its dueTime (not done)
//  - one message at habitTime (default 18:00 Perth) listing today's scheduled habits not ticked yet
// Quiet hours (00-core B1.5, quiet.ts) decide each item once, from its due time:
//  - block reminder: dropped when Sahaj is not free
//  - to-do: held to the next free time, text "(was due 10:00)"
//  - habit message: held to the next free time the same day, otherwise dropped
// `snoozeUntil` pauses everything due before that time.
import { addDays } from './dates'
import { isSnoozed, type AlertSettings } from './alerts'
import { isDone, scheduledOn, type Habit, type HabitLog } from './habits'
import { nextFree, quietState, type Term } from './quiet'
import { HELD_WINDOW_MS, perthHm, SEND_WINDOW_MS, type Queue, type QueueItem } from './remindersend'
import { expandRepeats, iso, ms, remindLead, wall, type Block } from './schedule'
import type { Todo } from './todo'

export const HORIZON_MS = 48 * 3600_000
export const DEFAULT_HABIT_TIME = '18:00'
const MAX_ITEMS = 200
const MAX_LEAD_MIN = 120

export interface PlanInput {
  blocks: Block[]
  todos: Todo[]
  habits: Habit[]
  habitLog: HabitLog
  settings?: AlertSettings | null
  terms?: Term[] | null
  now: Date | number
}

const HM = /^([01]\d|2[0-3]):[0-5]\d$/
const stamp = (s: string | undefined) => (s ? Date.parse(s) : NaN)

export function planReminders(a: PlanInput): Queue {
  const now = typeof a.now === 'number' ? a.now : a.now.getTime()
  const horizon = now + HORIZON_MS
  const settings = a.settings ?? null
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
    if (quietState(due, a.terms).kind !== 'free') continue // block reminders are dropped in quiet time
    items.push({ id: `block|${b.id}|${b.start}`, kind: 'block', at: at(due), send: at(due), expire: at(Math.min(start, due + SEND_WINDOW_MS)), title: b.title.slice(0, 120), start: b.start })
  }

  // ---- to-dos with a time
  for (const t of a.todos) {
    if (t.done || !t.due || !t.dueTime || !HM.test(t.dueTime)) continue
    const due = ms(iso(t.due, t.dueTime))
    if (!Number.isFinite(due)) continue
    const send = nextFree(due, a.terms) // = due when free
    const held = send > due
    if (send > horizon) continue
    if (!held && stamp(t.updated) > due) continue // added or edited after it was already due
    const expire = send + (held ? HELD_WINDOW_MS : SEND_WINDOW_MS)
    if (expire <= now) continue
    items.push({ id: `todo|${t.id}|${t.due}T${t.dueTime}`, kind: 'todo', at: at(due), send: at(send), expire: at(expire), title: t.title.slice(0, 120), ...(held ? { was: perthHm(due) } : {}) })
  }

  // ---- one habit message per day
  const hm = settings?.habitTime && HM.test(settings.habitTime) ? settings.habitTime : DEFAULT_HABIT_TIME
  for (let d = wall(now).date; d <= wall(horizon).date; d = addDays(d, 1)) {
    const due = ms(iso(d, hm))
    const open = a.habits.filter((h) => scheduledOn(h, d) && h.created.slice(0, 10) <= d && !isDone(a.habitLog, d, h.id))
    if (!open.length) continue
    const send = nextFree(due, a.terms)
    if (send > due && wall(send).date !== d) continue // held past midnight: dropped
    const held = send > due
    const expire = send + (held ? HELD_WINDOW_MS : SEND_WINDOW_MS)
    if (send > horizon || expire <= now) continue
    items.push({ id: `habit|${d}`, kind: 'habit', at: at(due), send: at(send), expire: at(expire), title: '', date: d, habits: open.map((h) => ({ id: h.id, name: h.name.slice(0, 60) })) })
  }

  const snoozed = isSnoozed(settings, now)
  const snoozeMs = snoozed ? Date.parse(settings!.snoozeUntil!) : NaN
  const kept = items.filter((i) => !snoozed || Date.parse(i.send) >= snoozeMs).sort((x, y) => Date.parse(x.send) - Date.parse(y.send) || (x.id < y.id ? -1 : 1)).slice(0, MAX_ITEMS)
  return { v: 1, built: at(now), until: at(horizon), snoozeUntil: snoozed ? new Date(snoozeMs).toISOString() : null, items: kept }
}

/** Same plan apart from the build time? (Saving only when it changed keeps commits quiet.) */
export const sameQueue = (a: Queue | null | undefined, b: Queue): boolean =>
  !!a && a.snoozeUntil === b.snoozeUntil && JSON.stringify(a.items) === JSON.stringify(b.items)
