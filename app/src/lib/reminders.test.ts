// Reminders (Phase 7d): planning, quiet-hours matrix, snooze, repeat rules, and what the timer sends.
// Perth clock, fixtures only. 2026-12-01 is a Tuesday (Muay Thai 19:00-21:00, sleep from 22:00).
import { describe, expect, it } from 'vitest'
import { MAX_PER_DAY, planReminders, sameQueue, todoRemind, type PlanInput } from './reminders'
import { buildReminderMessage, dueItems, withoutTicked, type Queue } from './remindersend'
import type { Block } from './schedule'
import type { Habit } from './habits'
import type { Todo } from './todo'

const P = (date: string, hm: string) => new Date(`${date}T${hm}:00+08:00`)
const OLD = '2026-11-01T00:00:00.000Z'
const block = (p: Partial<Block>): Block => ({ id: 'b1', title: 'Study', category: 'Study', start: '2026-12-01T16:00:00+08:00', end: '2026-12-01T17:00:00+08:00', source: 'app', updated: OLD, ...p })
const todo = (p: Partial<Todo>): Todo => ({ id: 't1', title: 'Essay', desc: null, due: '2026-12-01', dueTime: '10:00', priority: 2, categories: [], labels: [], section: null, repeat: null, subtasks: [], done: false, doneAt: null, created: OLD, updated: OLD, ...p })
const habit = (id: string, name: string, p: Partial<Habit> = {}): Habit => ({ id, name, days: [0, 1, 2, 3, 4, 5, 6], remindAt: '18:00', created: OLD, ...p })
const plan = (p: Partial<PlanInput> & { now: Date }) => planReminders({ blocks: [], todos: [], habits: [], habitLog: {}, ...p })
const ids = (q: Queue) => q.items.map((i) => i.id)
const send = (q: Queue, i = 0) => q.items[i].send

describe('block reminders', () => {
  it('lead time: 5 minutes by default, the block\'s own remindMin, the setting, or none', () => {
    const now = P('2026-12-01', '15:00')
    const q = plan({ now, blocks: [block({})] })
    expect(q.items).toHaveLength(1)
    expect(q.items[0]).toMatchObject({ id: 'block|b1|2026-12-01T16:00:00+08:00', kind: 'block', title: 'Study', at: P('2026-12-01', '15:55').toISOString() })
    expect(plan({ now, blocks: [block({ remindMin: 15 })] }).items[0].at).toBe(P('2026-12-01', '15:45').toISOString())
    expect(plan({ now, blocks: [block({})], settings: { leadMinutes: 10 } }).items[0].at).toBe(P('2026-12-01', '15:50').toISOString())
    expect(plan({ now, blocks: [block({ remindMin: 15 })], settings: { leadMinutes: 10 } }).items[0].at).toBe(P('2026-12-01', '15:45').toISOString()) // the block wins
    expect(plan({ now, blocks: [block({ remindMin: null })] }).items).toHaveLength(0)
  })

  it('routine and all-day blocks never remind', () => {
    const now = P('2026-12-01', '15:00')
    expect(plan({ now, blocks: [block({ source: 'routine' }), block({ id: 'b2', allDay: true })] }).items).toHaveLength(0)
  })

  it('a repeat rule that never ends reminds again next week', () => {
    const master = block({ id: 'gym', title: 'Gym', start: '2026-11-24T16:00:00+08:00', end: '2026-11-24T17:00:00+08:00', repeat: { freq: 'weekly', interval: 1, byDay: [2], ends: { type: 'never' }, tz: 'Australia/Perth' } })
    const q = plan({ now: P('2026-12-01', '10:00'), blocks: [master] })
    expect(ids(q)).toEqual(['block|gym@2026-12-01|2026-12-01T16:00:00+08:00'])
    // a week later it is another occurrence, with its own id
    const q2 = plan({ now: P('2026-12-08', '10:00'), blocks: [master] })
    expect(ids(q2)).toEqual(['block|gym@2026-12-08|2026-12-08T16:00:00+08:00'])
    // and the one after next is outside the 48 hours
    expect(ids(plan({ now: P('2026-12-04', '10:00'), blocks: [master] }))).toEqual([])
  })

  it('an edited single occurrence replaces the series one (no double reminder)', () => {
    const master = block({ id: 'gym', start: '2026-11-24T16:00:00+08:00', end: '2026-11-24T17:00:00+08:00', repeat: { freq: 'weekly', interval: 1, byDay: [2], ends: { type: 'never' }, tz: 'Australia/Perth' } })
    const moved = block({ id: 'gym2', seriesId: 'gym', recurrenceId: '2026-12-01', start: '2026-12-01T18:00:00+08:00', end: '2026-12-01T19:00:00+08:00' })
    const q = plan({ now: P('2026-12-01', '10:00'), blocks: [master, moved] })
    expect(q.items.map((i) => i.start)).toEqual(['2026-12-01T18:00:00+08:00'])
  })

  it('skips a block already started, one beyond 48 hours, and one made after its reminder time', () => {
    const now = P('2026-12-01', '16:30')
    expect(plan({ now, blocks: [block({})] }).items).toHaveLength(0)
    expect(plan({ now: P('2026-12-01', '10:00'), blocks: [block({ start: '2026-12-04T16:00:00+08:00', end: '2026-12-04T17:00:00+08:00' })] }).items).toHaveLength(0)
    expect(plan({ now: P('2026-12-01', '15:57'), blocks: [block({ updated: P('2026-12-01', '15:57').toISOString() })] }).items).toHaveLength(0)
  })

  it('expires at the start: a late timer never says "starts in" after it started', () => {
    const q = plan({ now: P('2026-12-01', '15:00'), blocks: [block({})] })
    expect(q.items[0].expire).toBe(P('2026-12-01', '16:00').toISOString())
  })
})

describe('quiet hours (block dropped, to-do held, habit held same day or dropped)', () => {
  it('block reminder: 21:59 sends, 22:00 is dropped (sleep), and school drops it', () => {
    const now = P('2026-12-01', '09:00')
    const at2159 = block({ start: '2026-12-01T22:04:00+08:00', end: '2026-12-01T23:00:00+08:00' })
    const at2200 = block({ id: 'b2', start: '2026-12-01T22:05:00+08:00', end: '2026-12-01T23:00:00+08:00' })
    expect(plan({ now, blocks: [at2159, at2200] }).items.map((i) => i.id)).toEqual([`block|b1|${at2159.start}`])
    // 2027-02-03 is a Wednesday in school term (no terms entered = term time): 12:00 start -> 11:55 reminder is dropped
    const school = block({ start: '2027-02-03T12:00:00+08:00', end: '2027-02-03T13:00:00+08:00' })
    expect(plan({ now: P('2027-02-03', '09:00'), blocks: [school] }).items).toHaveLength(0)
    // ...but with a term break entered, the same block reminds
    expect(plan({ now: P('2027-02-03', '09:00'), blocks: [school], terms: [{ start: '2027-04-20', end: '2027-07-01' }] }).items).toHaveLength(1)
  })

  it('to-do: free = at its time; sleep = held to 07:45 with "(was due)"; school = held to 15:05', () => {
    const free = plan({ now: P('2026-12-01', '09:00'), todos: [todo({})] })
    expect(free.items[0]).toMatchObject({ kind: 'todo', send: P('2026-12-01', '10:00').toISOString() })
    expect(free.items[0].was).toBeUndefined()
    const night = plan({ now: P('2026-12-01', '20:00'), todos: [todo({ dueTime: '23:00' })] })
    expect(night.items[0]).toMatchObject({ send: P('2026-12-02', '07:45').toISOString(), was: '23:00' })
    const school = plan({ now: P('2027-02-03', '07:00'), todos: [todo({ due: '2027-02-03', dueTime: '10:00' })] })
    expect(school.items[0]).toMatchObject({ send: P('2027-02-03', '15:05').toISOString(), was: '10:00' })
    // Friday 20:00 sleep runs into Saturday work, so it is released at 13:00
    const fri = plan({ now: P('2026-12-04', '18:00'), todos: [todo({ due: '2026-12-04', dueTime: '21:00' })] })
    expect(fri.items[0]).toMatchObject({ send: P('2026-12-05', '13:00').toISOString(), was: '21:00' })
  })

  it('a held to-do stays sendable for hours; a normal one only 30 minutes', () => {
    const held = plan({ now: P('2026-12-01', '20:00'), todos: [todo({ dueTime: '23:00' })] }).items[0]
    expect(Date.parse(held.expire) - Date.parse(held.send)).toBe(3 * 3600_000)
    const normal = plan({ now: P('2026-12-01', '09:00'), todos: [todo({})] }).items[0]
    expect(Date.parse(normal.expire) - Date.parse(normal.send)).toBe(30 * 60_000)
    // 25 minutes after the due time it is still in the queue; 31 minutes after it is gone
    expect(plan({ now: P('2026-12-01', '10:25'), todos: [todo({})] }).items).toHaveLength(1)
    expect(plan({ now: P('2026-12-01', '10:31'), todos: [todo({})] }).items).toHaveLength(0)
  })

  it('done, untimed and just-edited-after-due to-dos get nothing', () => {
    expect(plan({ now: P('2026-12-01', '09:00'), todos: [todo({ done: true }), todo({ id: 't2', dueTime: null }), todo({ id: 't3', due: null })] }).items).toHaveLength(0)
    expect(plan({ now: P('2026-12-01', '10:10'), todos: [todo({ updated: P('2026-12-01', '10:05').toISOString() })] }).items).toHaveLength(0)
  })

  it('habit message at 18:00 is free; at 21:59 it sends, at 22:00 it is dropped (sleep reaches past midnight)', () => {
    const h = [habit('h1', 'Read')]
    const now = P('2026-12-01', '09:00')
    expect(send(plan({ now, habits: h }))).toBe(P('2026-12-01', '18:00').toISOString())
    expect(send(plan({ now, habits: [habit('h1', 'Read', { remindAt: '21:59' })] }))).toBe(P('2026-12-01', '21:59').toISOString())
    expect(plan({ now, habits: [habit('h1', 'Read', { remindAt: '22:00' })] }).items.filter((i) => i.date === '2026-12-01')).toHaveLength(0)
  })

  it('habit held to the next free time the same day (Muay Thai 19:00-21:00 -> 21:00)', () => {
    const q = plan({ now: P('2026-12-01', '09:00'), habits: [habit('h1', 'Read', { remindAt: '19:30' })] })
    expect(q.items.find((i) => i.date === '2026-12-01')).toMatchObject({ send: P('2026-12-01', '21:00').toISOString(), at: P('2026-12-01', '19:30').toISOString() })
  })
})

describe('the 18:00 habit message', () => {
  const now = P('2026-12-01', '09:00')
  it('lists only scheduled, unticked habits for that day', () => {
    const habits = [habit('h1', 'Read'), habit('h2', 'Gym'), habit('h3', 'Swim', { days: [3] }), habit('h4', 'Journal', { created: '2027-01-01T00:00:00Z' })]
    const q = plan({ now, habits, habitLog: { '2026-12-01': ['h1'] } })
    const today = q.items.find((i) => i.date === '2026-12-01')!
    expect(today.id).toBe('habit|2026-12-01|18:00')
    expect(today.habits).toEqual([{ id: 'h2', name: 'Gym' }]) // h1 ticked, h3 not scheduled on a Tuesday, h4 not made yet
  })
  it('no message when everything is ticked (or nothing is scheduled)', () => {
    const q = plan({ now, habits: [habit('h1', 'Read')], habitLog: { '2026-12-01': ['h1'] } })
    expect(q.items.find((i) => i.date === '2026-12-01')).toBeUndefined()
    expect(q.items.find((i) => i.date === '2026-12-02')).toBeDefined() // tomorrow's is planned too
  })
  it('replanning after a tick shrinks the list but keeps the same id (so it is never sent twice)', () => {
    const h = [habit('h1', 'Read'), habit('h2', 'Gym')]
    const before = plan({ now, habits: h }).items.find((i) => i.date === '2026-12-01')!
    const after = plan({ now: P('2026-12-01', '12:00'), habits: h, habitLog: { '2026-12-01': ['h1'] } }).items.find((i) => i.date === '2026-12-01')!
    expect(after.id).toBe(before.id)
    expect(after.habits).toHaveLength(1)
  })
  it('the timer drops habits ticked since the queue was built (from habits/log.json) and the message when none is left', () => {
    const q = plan({ now, habits: [habit('h1', 'Read'), habit('h2', 'Gym')] })
    const item = q.items[0]
    expect(withoutTicked([item], { '2026-12-01': ['h1'] })[0].habits).toEqual([{ id: 'h2', name: 'Gym' }])
    expect(withoutTicked([item], { '2026-12-01': ['h1', 'h2'] })).toEqual([])
    expect(withoutTicked([item], { '2026-11-30': ['h1', 'h2'] })[0].habits).toHaveLength(2) // other days do not count
  })
})

describe('snooze pauses everything', () => {
  const now = P('2026-12-01', '15:00')
  const input = { now, blocks: [block({})], todos: [todo({ dueTime: '17:00' })], habits: [habit('h1', 'Read')] }
  it('items due before snoozeUntil are left out; later ones stay; the queue says so', () => {
    const q = plan({ ...input, settings: { snoozeUntil: P('2026-12-01', '16:30').toISOString() } })
    expect(q.snoozeUntil).toBe(P('2026-12-01', '16:30').toISOString())
    expect(q.items.map((i) => i.kind)).toEqual(['todo', 'habit', 'habit'])
    expect(plan({ ...input, settings: { snoozeUntil: P('2026-12-03', '00:00').toISOString() } }).items).toHaveLength(0)
  })
  it('an old snooze is ignored; the timer also refuses anything due before snoozeUntil', () => {
    expect(plan({ ...input, settings: { snoozeUntil: P('2026-12-01', '14:00').toISOString() } }).snoozeUntil).toBeNull()
    const q = plan(input)
    const paused: Queue = { ...q, snoozeUntil: P('2026-12-01', '16:00').toISOString() }
    expect(dueItems(paused, P('2026-12-01', '15:56').getTime()).map((i) => i.kind)).toEqual([]) // block reminder due 15:55, paused
    expect(dueItems({ ...q, snoozeUntil: null }, P('2026-12-01', '15:56').getTime()).map((i) => i.kind)).toEqual(['block'])
  })
})

describe('what is due, and the message', () => {
  const q = plan({ now: P('2026-12-01', '15:00'), blocks: [block({})], todos: [todo({ dueTime: '15:55' })] })
  it('sends at the time, not before, and not after the window', () => {
    expect(dueItems(q, P('2026-12-01', '15:54').getTime())).toHaveLength(0)
    expect(dueItems(q, P('2026-12-01', '15:55').getTime())).toHaveLength(2)
    expect(dueItems(q, P('2026-12-01', '16:00').getTime()).map((i) => i.kind)).toEqual(['todo']) // the block started (no more "starts in"); the to-do has 30 minutes
    expect(dueItems(q, P('2026-12-01', '16:26').getTime())).toHaveLength(0)
  })
  it('the same ids are never offered twice when asked to skip sent ones', () => {
    const now = P('2026-12-01', '15:56').getTime()
    const first = dueItems(q, now)
    const sent = new Set(first.map((i) => i.id))
    expect(dueItems(q, now, (id) => sent.has(id))).toEqual([])
  })
  it('one bundled message, plain text, no mentions or links from titles', () => {
    const evil: Queue = { ...q, items: [{ ...q.items[0], title: '@everyone <@123> [click](https://evil.example) **bold**' }] }
    const m = buildReminderMessage(evil.items, P('2026-12-01', '15:56').getTime())!
    expect(m.content).not.toMatch(/@|<|https?:|\*\*click/)
    expect(m.content).not.toContain('Reply') // a block alone has nothing to tick
    expect(m.content).toContain('starts at 16:00 (in 4 min)')
    const held = buildReminderMessage([{ id: 'x', kind: 'todo', at: 'a', send: 'a', expire: 'a', title: 'Essay', was: '10:00' }], 0, { replies: true })!
    expect(held.content).toContain('⏰ Essay, not done yet (was due 10:00)')
    expect(held.content).toContain('Reply **done** to tick it.')
    const hab = buildReminderMessage([{ id: 'h', kind: 'habit', at: 'a', send: 'a', expire: 'a', title: '', habits: [{ id: 'h1', name: 'Read' }, { id: 'h2', name: 'Gym' }] }], 0, { replies: true })!
    expect(hab.content).toContain('⏰ Habits not ticked yet: Read, Gym')
    expect(hab.content).toContain('tick them all')
    expect(buildReminderMessage([{ id: 'x', kind: 'todo', at: 'a', send: 'a', expire: 'a', title: 'Essay' }], 0)!.content).not.toContain('Reply') // bot not set up
    expect(buildReminderMessage([], 0)).toBeNull()
  })
  it('stays under 2000 characters with many items', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ ...q.items[0], id: `b${i}`, title: 'A long block title that goes on and on and on '.repeat(2) }))
    expect(buildReminderMessage(many, P('2026-12-01', '15:56').getTime())!.content!.length).toBeLessThanOrEqual(2000)
  })
})

describe('the queue file', () => {
  it('identical plans compare equal apart from the build time (so nothing is re-saved)', () => {
    const a = plan({ now: P('2026-12-01', '15:00'), blocks: [block({})] })
    const b = plan({ now: P('2026-12-01', '15:01'), blocks: [block({})] })
    expect(a.built).not.toBe(b.built)
    expect(sameQueue(a, b)).toBe(true)
    expect(sameQueue(a, plan({ now: P('2026-12-01', '15:01'), blocks: [block({ title: 'Other' })] }))).toBe(false)
  })
  it('planning a large history is quick (repeats expand only for the window)', () => {
    const blocks = Array.from({ length: 3000 }, (_, i) => block({ id: `old${i}`, start: new Date(Date.UTC(2026, 0, 1) + i * 86400_000 / 4).toISOString(), end: new Date(Date.UTC(2026, 0, 1) + i * 86400_000 / 4 + 3600_000).toISOString() }))
    const t0 = performance.now()
    plan({ now: P('2026-12-01', '15:00'), blocks, todos: Array.from({ length: 1500 }, (_, i) => todo({ id: `t${i}`, done: i % 2 === 0 })) })
    expect(performance.now() - t0).toBeLessThan(500)
  })
})

describe('Part 3: task reminder times, per-habit times, repeat until done', () => {
  const at = (q: Queue) => q.items.map((i) => i.send)
  it('a date-only task with "5 pm" reminds at 17:00 on its due date; no reminder without one', () => {
    const t = todo({ title: 'Laundry', dueTime: null, remind: { time: '17:00' } })
    const q = plan({ now: P('2026-12-01', '09:00'), todos: [t] })
    expect(q.items).toHaveLength(1)
    expect(q.items[0]).toMatchObject({ id: 'todo|t1|2026-12-01T17:00', send: P('2026-12-01', '17:00').toISOString(), chain: 'todo|t1|2026-12-01T17:00', ref: 't1', due: '2026-12-01', n: 0 })
    expect(plan({ now: P('2026-12-01', '09:00'), todos: [todo({ dueTime: null })] }).items).toHaveLength(0)
    expect(plan({ now: P('2026-12-01', '09:00'), todos: [todo({ remind: null })] }).items).toHaveLength(0) // "No"
  })
  it('a missing remind keeps the old behaviour and the old id (at dueTime)', () => {
    expect(ids(plan({ now: P('2026-12-01', '09:00'), todos: [todo({})] }))).toEqual(['todo|t1|2026-12-01T10:00'])
  })
  it('ticked on another device (merged as done) sends nothing', () => {
    expect(plan({ now: P('2026-12-01', '16:55'), todos: [todo({ dueTime: null, remind: { time: '17:00' }, done: true })] }).items).toHaveLength(0)
  })
  it('held by school: a 10:00 reminder in term goes at 15:05 with "(was due 10:00)"', () => {
    const q = plan({ now: P('2027-02-03', '07:00'), todos: [todo({ due: '2027-02-03', dueTime: null, remind: { time: '10:00' } })] })
    expect(q.items[0]).toMatchObject({ send: P('2027-02-03', '15:05').toISOString(), was: '10:00' })
  })
  it('edited after its reminder time: skipped', () => {
    const q = plan({ now: P('2026-12-01', '17:10'), todos: [todo({ dueTime: null, remind: { time: '17:00' }, updated: P('2026-12-01', '17:05').toISOString() })] })
    expect(q.items).toHaveLength(0)
  })
  it('"1 h before" follows the task when its time moves', () => {
    expect(todoRemind({ dueTime: '10:00', remind: { before: 60 } })?.hm).toBe('09:00')
    expect(todoRemind({ dueTime: '14:30', remind: { before: 60 } })?.hm).toBe('13:30')
    expect(todoRemind({ dueTime: null, remind: { before: 60 } })).toBeNull()
    expect(todoRemind({ dueTime: '00:30', remind: { before: 60 } })).toBeNull() // would be the day before
  })
  it('snooze pauses a task reminder', () => {
    const q = plan({ now: P('2026-12-01', '09:00'), todos: [todo({ dueTime: null, remind: { time: '17:00' } })], settings: { snoozeUntil: P('2026-12-01', '18:00').toISOString() } })
    expect(q.items).toHaveLength(0)
  })
  it('two habits sharing a time arrive in one message; another time is its own; null = none', () => {
    const habits = [habit('h1', 'Read', { remindAt: '17:00' }), habit('h2', 'Gym', { remindAt: '17:00' }), habit('h3', 'Swim', { remindAt: '21:30' }), habit('h4', 'Stretch', { remindAt: null })]
    const today = plan({ now: P('2026-12-01', '09:00'), habits }).items.filter((i) => i.date === '2026-12-01')
    expect(today.map((i) => [i.id, i.habits!.map((h) => h.name)])).toEqual([
      ['habit|2026-12-01|17:00', ['Read', 'Gym']],
      ['habit|2026-12-01|21:30', ['Swim']],
    ])
  })
  it('repeat every 30 min: 17:00, 17:30, 18:00, 18:30 then skips Muay Thai (19:00-21:00), 21:00, 21:30, stops at sleep', () => {
    const q = plan({ now: P('2026-12-01', '09:00'), todos: [todo({ title: 'Laundry', dueTime: null, remind: { time: '17:00', every: 30 } })] })
    const today = q.items.filter((i) => i.send < P('2026-12-02', '00:00').toISOString())
    expect(at({ ...q, items: today })).toEqual(['17:00', '17:30', '18:00', '18:30', '21:00', '21:30'].map((hm) => P('2026-12-01', hm).toISOString()))
    expect(today.map((i) => i.n)).toEqual([0, 1, 2, 3, 4, 5])
    expect(new Set(today.map((i) => i.chain))).toEqual(new Set(['todo|t1|2026-12-01T17:00']))
    expect(today[1].id).toBe('todo|t1|2026-12-01T17:00#1')
    // not done: it starts again the next day at 17:00 (overdue)
    expect(q.items.some((i) => i.id === 'todo|t1|2026-12-02T17:00')).toBe(true)
  })
  it('repeats cap at 12 a day and keep the same ids when replanned later', () => {
    const t = todo({ dueTime: null, remind: { time: '07:45', every: 15 } }) // Tuesday, free until Muay Thai
    const q = plan({ now: P('2026-12-01', '07:00'), todos: [t] })
    const today = q.items.filter((i) => i.chain === 'todo|t1|2026-12-01T07:45')
    expect(today).toHaveLength(MAX_PER_DAY)
    const later = plan({ now: P('2026-12-01', '08:20'), todos: [t] }).items.filter((i) => i.chain === 'todo|t1|2026-12-01T07:45')
    expect(later.map((i) => i.id)).toEqual(today.filter((i) => Date.parse(i.expire) > P('2026-12-01', '08:20').getTime()).map((i) => i.id))
  })
  it('an overdue task with repeats reminds today; without repeats it is not reminded again', () => {
    const now = P('2026-12-03', '09:00')
    expect(ids(plan({ now, todos: [todo({ due: '2026-12-01', dueTime: null, remind: { time: '17:00', every: 60 } })] }))).toContain('todo|t1|2026-12-03T17:00')
    expect(plan({ now, todos: [todo({ due: '2026-12-01', dueTime: null, remind: { time: '17:00' } })] }).items).toHaveLength(0)
  })
  it('habit repeats carry only the habits that asked for them', () => {
    const habits = [habit('h1', 'Read', { remindAt: '17:00', remindEvery: 60 }), habit('h2', 'Gym', { remindAt: '17:00' })]
    const q = plan({ now: P('2026-12-01', '09:00'), habits }).items.filter((i) => i.date === '2026-12-01')
    expect(q[0].habits!.map((h) => h.name)).toEqual(['Read', 'Gym'])
    expect(q.slice(1).every((i) => i.habits!.length === 1 && i.habits![0].name === 'Read' && i.chain === 'habit|2026-12-01|17:00')).toBe(true)
    expect(q.map((i) => i.send)).toEqual(['17:00', '18:00', '21:00'].map((hm) => P('2026-12-01', hm).toISOString()))
  })
  it('message text: first, repeat and overdue', () => {
    const base = { id: 'x', kind: 'todo' as const, at: 'a', send: 'a', expire: 'a', title: 'Laundry', due: '2026-12-01' }
    const now = P('2026-12-01', '17:00').getTime()
    expect(buildReminderMessage([base], now)!.content).toContain('⏰ Laundry, not done yet (due today)')
    expect(buildReminderMessage([{ ...base, n: 2 }], now)!.content).toContain('⏰ Laundry, still not done (reminder 3)')
    expect(buildReminderMessage([base], P('2026-12-03', '17:00').getTime())!.content).toContain('overdue since 1 Dec')
  })
})
