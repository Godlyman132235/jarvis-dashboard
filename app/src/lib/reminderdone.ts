// "Reply done" for reminders (Part 3e, docs/spec/phase-7.md "Reminders"). Pure: no network, no
// browser APIs, so the Cloudflare timer (worker-cron/) can run it under its 10 ms CPU budget.
//  - which to-dos/habits of a ping a reply names: `done` = all of them, `done laundry` = only the
//    ones whose name contains "laundry" (several: `done read, gym` or `done read and gym`)
//  - ticking: a to-do is closed, or (repeating) moved to its next date, exactly as the app's tick
//  - a habit is added to that day's list in habits/log.json
import { nextDue, parseRepeat, type Todo } from './todo'
import type { QueueHabit, QueueItem } from './remindersend'

/** What the timer remembers about a sent ping, per to-do/habit in it (KV, ≤ 48 h). */
export interface OpenItem {
  kind: 'todo' | 'habit'
  chain: string
  title: string
  /** to-do id and the due date it was reminded for */
  ref?: string
  due?: string
  /** habit ping: the Perth date and the habits listed */
  date?: string
  habits?: QueueHabit[]
}

/** The tickable part of what was just sent (blocks have nothing to tick). */
export function openItems(items: QueueItem[]): OpenItem[] {
  const out: OpenItem[] = []
  for (const i of items) {
    if (i.kind === 'todo' && i.ref && i.due) out.push({ kind: 'todo', chain: i.chain ?? i.id, title: i.title, ref: i.ref, due: i.due })
    else if (i.kind === 'habit' && i.date && i.habits?.length) out.push({ kind: 'habit', chain: i.chain ?? i.id, title: '', date: i.date, habits: i.habits })
  }
  return out
}

/** One key per thing a reply can tick, so the same to-do or habit is never ticked twice. */
export const todoKey = (ref: string, due: string) => `todo|${ref}|${due}`
export const habitKey = (date: string, id: string) => `habit|${date}|${id}`

export interface Picked {
  todos: { ref: string; due: string; title: string }[]
  habits: { date: string; id: string; name: string }[]
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/**
 * Does this reply say "done", and to which of the ping's items? null = not a done reply, or it
 * named nothing in that ping. Text is untrusted: it is only compared, never stored or echoed.
 */
export function pickDone(content: string, items: OpenItem[]): Picked | null {
  const m = /^\s*done\b([\s\S]*)$/i.exec(content.slice(0, 500))
  if (!m) return null
  const wanted = m[1]
    .replace(/\band\b/gi, ',')
    .split(/[,&+]/)
    .map(norm)
    .filter(Boolean)
  const hit = (name: string) => !wanted.length || wanted.some((w) => norm(name).includes(w))
  const out: Picked = { todos: [], habits: [] }
  for (const i of items) {
    if (i.kind === 'todo' && i.ref && i.due && hit(i.title)) out.todos.push({ ref: i.ref, due: i.due, title: i.title })
    if (i.kind === 'habit' && i.date) for (const h of i.habits ?? []) if (hit(h.name)) out.habits.push({ date: i.date, id: h.id, name: h.name })
  }
  return out.todos.length || out.habits.length ? out : null
}

/**
 * Tick to-dos in todos/items.json the way the app does (store.toggleTodo): a repeating one moves to
 * its next date with subtasks reset, any other is marked done. Only the occurrence that was reminded
 * (same due date, not done yet) is touched, so a late or second reply never ticks the next one.
 */
export function tickTodos(todos: Todo[], picks: Picked['todos'], nowIso: string, today: string): { todos: Todo[]; ticked: string[] } {
  const ticked: string[] = []
  const next = todos.map((t) => {
    const p = picks.find((x) => x.ref === t.id)
    if (!p || t.done || t.due !== p.due) return t
    ticked.push(t.title)
    const rule = parseRepeat(t.repeat)
    if (rule) return { ...t, due: nextDue(rule, t.due, today), subtasks: t.subtasks.map((s) => ({ ...s, done: false })), updated: nowIso }
    return { ...t, done: true, doneAt: nowIso, updated: nowIso }
  })
  return { todos: next, ticked }
}

/** Add habits to their day in habits/log.json (never removes a tick). */
export function tickHabits(log: Record<string, string[]>, picks: Picked['habits']): { log: Record<string, string[]>; ticked: string[] } {
  const out = { ...log }
  const ticked: string[] = []
  for (const p of picks) {
    const day = out[p.date] ?? []
    if (day.includes(p.id)) continue
    out[p.date] = [...day, p.id]
    ticked.push(p.name)
  }
  return { log: out, ticked }
}
