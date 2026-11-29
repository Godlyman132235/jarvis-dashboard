// "Reply done" (Part 3e): which items a reply names, and ticking them like the app does. Fixtures only.
import { describe, expect, it } from 'vitest'
import { openItems, pickDone, tickHabits, tickTodos, type OpenItem } from './reminderdone'
import type { Todo } from './todo'

const OLD = '2026-11-01T00:00:00.000Z'
const todo = (p: Partial<Todo>): Todo => ({ id: 't1', title: 'Laundry', desc: null, due: '2026-12-01', dueTime: null, priority: 4, categories: [], labels: [], section: null, repeat: null, subtasks: [], done: false, doneAt: null, created: OLD, updated: OLD, ...p })
const items: OpenItem[] = [
  { kind: 'todo', chain: 'todo|t1|2026-12-01T17:00', title: 'Laundry', ref: 't1', due: '2026-12-01' },
  { kind: 'todo', chain: 'todo|t2|2026-12-01T17:00', title: 'Take bins out', ref: 't2', due: '2026-12-01' },
  { kind: 'habit', chain: 'habit|2026-12-01|17:00', title: '', date: '2026-12-01', habits: [{ id: 'h1', name: 'Read' }, { id: 'h2', name: 'Gym' }] },
]

describe('which items a reply names', () => {
  it('"done" (any case, with punctuation) = everything in the ping', () => {
    for (const text of ['done', 'Done!', ' DONE ✅', 'done.']) {
      const p = pickDone(text, items)!
      expect(p.todos.map((t) => t.ref)).toEqual(['t1', 't2'])
      expect(p.habits.map((h) => h.id)).toEqual(['h1', 'h2'])
    }
  })
  it('"done laundry" / "done read and bins" = only those', () => {
    expect(pickDone('done laundry', items)).toEqual({ todos: [{ ref: 't1', due: '2026-12-01', title: 'Laundry' }], habits: [] })
    const p = pickDone('Done read and bins', items)!
    expect(p.todos.map((t) => t.ref)).toEqual(['t2'])
    expect(p.habits.map((h) => h.id)).toEqual(['h1'])
  })
  it('short words name nothing ("done it", "done a" = all); words match whole-word starts only', () => {
    expect(pickDone('done it', items)!.todos).toHaveLength(2)
    expect(pickDone('done a', items)!.habits).toHaveLength(2)
    const essay: OpenItem[] = [
      { kind: 'todo', chain: 'c1', title: 'Write essay', ref: 'e', due: '2026-12-01' },
      { kind: 'todo', chain: 'c2', title: 'Pay rent', ref: 'r', due: '2026-12-01' },
    ]
    expect(pickDone('done it', essay)!.todos.map((t) => t.ref)).toEqual(['e', 'r']) // not just "wr-it-e"
    expect(pickDone('done ess', essay)!.todos.map((t) => t.ref)).toEqual(['e']) // a word start is enough
    expect(pickDone('done say', essay)).toBeNull() // middle of a word is not
  })
  it('a name with "and" in it is matched whole before splitting', () => {
    const s: OpenItem[] = [
      { kind: 'habit', chain: 'h', title: '', date: '2026-12-01', habits: [{ id: 's', name: 'Stand and stretch' }, { id: 'w', name: 'Walk' }] },
    ]
    expect(pickDone('done stand and stretch', s)!.habits.map((h) => h.id)).toEqual(['s'])
    expect(pickDone('done stretch and walk', s)!.habits.map((h) => h.id)).toEqual(['s', 'w'])
  })
  it('other text, "not done", "doneness" or a name not in the ping = nothing', () => {
    for (const text of ['ok', 'not done', 'doneness', 'done swimming', '']) expect(pickDone(text, items)).toBeNull()
  })
  it('blocks in a ping are not tickable', () => {
    expect(openItems([{ id: 'b', kind: 'block', at: 'a', send: 'a', expire: 'a', title: 'Study' }])).toEqual([])
  })
})

describe('ticking', () => {
  const now = '2026-12-01T09:10:00.000Z'
  it('a plain to-do is marked done with the time', () => {
    const r = tickTodos([todo({})], [{ ref: 't1', due: '2026-12-01', title: 'Laundry' }], now, '2026-12-01')
    expect(r.ticked).toEqual(['Laundry'])
    expect(r.todos[0]).toMatchObject({ done: true, doneAt: now, updated: now })
  })
  it('a repeating to-do moves to its next date, subtasks reset', () => {
    const r = tickTodos([todo({ repeat: 'every day', subtasks: [{ id: 's', title: 'fold', done: true }] })], [{ ref: 't1', due: '2026-12-01', title: 'Laundry' }], now, '2026-12-01')
    expect(r.todos[0]).toMatchObject({ done: false, due: '2026-12-02', subtasks: [{ id: 's', title: 'fold', done: false }] })
  })
  it('never touches another occurrence or a task already done (late or second reply)', () => {
    const pick = [{ ref: 't1', due: '2026-12-01', title: 'Laundry' }]
    expect(tickTodos([todo({ due: '2026-12-02' })], pick, now, '2026-12-01').ticked).toEqual([])
    expect(tickTodos([todo({ done: true })], pick, now, '2026-12-01').ticked).toEqual([])
  })
  it('habits are added to their day, never removed', () => {
    const r = tickHabits({ '2026-12-01': ['h2'] }, [{ date: '2026-12-01', id: 'h1', name: 'Read' }, { date: '2026-12-01', id: 'h2', name: 'Gym' }])
    expect(r.log).toEqual({ '2026-12-01': ['h2', 'h1'] })
    expect(r.ticked).toEqual(['Read'])
  })
})
