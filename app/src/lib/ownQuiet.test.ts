import { describe, expect, it } from 'vitest'
import { nextFree, quietSource, quietState } from './quiet'
import { DASHBOARD_HORIZON_MS, planReminders } from './reminders'

const perth = (date: string, hm: string) => Date.parse(`${date}T${hm}:00+08:00`)
const own = quietSource({ from: '22:00', to: '07:30' })

describe("the friend's own quiet hours (his copy has no routine)", () => {
  it('is one window every night, running past midnight', () => {
    expect(quietState(perth('2026-12-16', '21:59'), own).kind).toBe('free')
    expect(quietState(perth('2026-12-16', '22:00'), own).kind).toBe('sleep')
    expect(quietState(perth('2026-12-17', '07:29'), own).kind).toBe('sleep')
    expect(quietState(perth('2026-12-17', '07:30'), own).kind).toBe('free')
    expect(nextFree(perth('2026-12-17', '01:00'), own)).toBe(perth('2026-12-17', '07:30'))
  })
  it("has none of Sahaj's routine: Friday 20:00, Muay Thai, Saturday work and school are free", () => {
    expect(quietState(perth('2026-12-18', '20:30'), own).kind).toBe('free') // Fri
    expect(quietState(perth('2026-12-21', '19:30'), own).kind).toBe('free') // Mon Muay Thai time
    expect(quietState(perth('2026-12-19', '09:00'), own).kind).toBe('free') // Sat work time
    expect(quietState(perth('2027-02-03', '10:00'), own).kind).toBe('free') // a school day
  })
  it('a daytime window (end after start) stays inside the day', () => {
    const day = quietSource({ from: '13:00', to: '14:00' })
    expect(quietState(perth('2026-12-16', '12:59'), day).kind).toBe('free')
    expect(quietState(perth('2026-12-16', '13:30'), day).kind).toBe('sleep')
    expect(quietState(perth('2026-12-16', '14:00'), day).kind).toBe('free')
  })
  it('falls back to the routine when the hours are missing, equal or malformed', () => {
    for (const h of [null, undefined, { from: '22:00', to: '22:00' }, { from: '25:00', to: '07:00' }, { from: '22:00' }])
      expect(quietSource(h as never, [])).toEqual([])
    expect(quietState(perth('2026-12-18', '20:30'), quietSource(null, [])).kind).toBe('sleep') // Sahaj's Friday 20:00
  })
  it('reminders use them: a to-do due at 23:00 waits until 07:30, not the routine 07:45', () => {
    const OLD = '2026-11-01T00:00:00.000Z'
    const todo = { id: 't1', title: 'Essay', desc: null, due: '2026-12-16', dueTime: '23:00', priority: 2, categories: [], labels: [], section: null, repeat: null, subtasks: [], done: false, doneAt: null, created: OLD, updated: OLD }
    const q = planReminders({ blocks: [], habits: [], habitLog: {}, now: perth('2026-12-16', '20:00'), todos: [todo as never], settings: { quietHours: { from: '22:00', to: '07:30' } } })
    expect(q.items[0]).toMatchObject({ kind: 'todo', send: new Date(perth('2026-12-17', '07:30')).toISOString(), was: '23:00' })
    const routine = planReminders({ blocks: [], habits: [], habitLog: {}, now: perth('2026-12-16', '20:00'), todos: [todo as never], settings: null })
    expect(routine.items[0].send).toBe(new Date(perth('2026-12-17', '07:45')).toISOString())
  })
  it("the friend's app plans a week ahead: a to-do due in 5 days is in his queue, not in a 48 h plan", () => {
    const OLD = '2026-11-01T00:00:00.000Z'
    const todo = { id: 't5', title: 'Dentist', desc: null, due: '2026-12-21', dueTime: '10:00', priority: 2, categories: [], labels: [], section: null, repeat: null, subtasks: [], done: false, doneAt: null, created: OLD, updated: OLD }
    const base = { blocks: [], habits: [], habitLog: {}, now: perth('2026-12-16', '09:00'), todos: [todo as never], settings: null }
    expect(planReminders(base).items).toHaveLength(0)
    expect(planReminders({ ...base, horizonMs: DASHBOARD_HORIZON_MS }).items).toHaveLength(1)
  })
})
