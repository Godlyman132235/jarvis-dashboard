import { addDays, todayPerth, weekday } from './dates'

/** The Perth day a habit was made (created is a UTC time; before 8am Perth its UTC date is the day before). */
export function createdDay(h: { created: string }): string {
  if (h.created.length <= 10) return h.created
  const t = new Date(h.created)
  return Number.isNaN(t.getTime()) ? h.created.slice(0, 10) : todayPerth(t)
}

/** jarvis-data habits/habits.json item. days: 0 = Sun … 6 = Sat. */
export interface Habit {
  id: string
  name: string
  days: number[]
  /** own reminder time "HH:MM"; null = no reminder */
  remindAt: string | null
  /** repeat until done, minutes (15/30/60) */
  remindEvery?: 15 | 30 | 60 | null
  created: string
  updated?: string
}

/** jarvis-data habits/log.json: date -> habit ids ticked that day. */
export type HabitLog = Record<string, string[]>

export function isDone(log: HabitLog, date: string, id: string): boolean {
  return log[date]?.includes(id) ?? false
}

export function scheduledOn(h: Habit, date: string): boolean {
  return h.days.includes(weekday(date))
}

/**
 * Consecutive scheduled days ticked, counting back from today.
 * Today only counts once ticked; an unticked today doesn't break the streak yet.
 * Unscheduled days are skipped (missed only on scheduled days).
 */
export function streak(h: Habit, log: HabitLog, today: string): number {
  if (!h.days.length) return 0
  let n = 0
  let d = today
  const made = createdDay(h)
  for (let i = 0; i < 800; i++) {
    if (scheduledOn(h, d)) {
      if (isDone(log, d, h.id)) n++
      else if (d !== today) break
    }
    d = addDays(d, -1)
    if (d < made && !isDone(log, d, h.id)) break
  }
  return n
}

export type Cell = 'done' | 'missed' | 'rest' | 'pending' | 'future'

/** Mon-first week containing `today`, one cell per day. */
export function weekCells(h: Habit, log: HabitLog, today: string): { date: string; cell: Cell }[] {
  const offset = (weekday(today) + 6) % 7
  const monday = addDays(today, -offset)
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i)
    let cell: Cell
    if (isDone(log, date, h.id)) cell = 'done'
    else if (!scheduledOn(h, date)) cell = 'rest'
    else if (date > today) cell = 'future'
    else if (date === today) cell = 'pending'
    else cell = date < createdDay(h) ? 'rest' : 'missed'
    return { date, cell }
  })
}

export function toggleLog(log: HabitLog, date: string, id: string): HabitLog {
  const day = log[date] ?? []
  const next = day.includes(id) ? day.filter((x) => x !== id) : [...day, id]
  const out = { ...log }
  if (next.length) out[date] = next
  else delete out[date]
  return out
}
