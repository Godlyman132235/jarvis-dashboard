// reminders/queue.json is rewritten by the news job and by jarvis-mcp after it changes data (fake GitHub).
import { describe, expect, it } from 'vitest'
import { writeQueue } from '../../jobs/reminders-write'
import type { Queue } from '../../app/src/lib/remindersend'
import { DataClient } from '../src/github'
import { Jarvis } from '../src/jarvis'
import { validate } from '../src/validate'
import { FakeGithub } from './fakeGithub'

const NOW = new Date('2026-12-01T07:00:00Z') // Tue 15:00 Perth
const OLD = '2026-11-01T00:00:00.000Z'
const block = { id: 'b1', title: 'Study', category: 'Study', start: '2026-12-01T16:00:00+08:00', end: '2026-12-01T17:00:00+08:00', source: 'app', updated: OLD }

function setup() {
  const gh = new FakeGithub()
  gh.set('schedule/blocks.json', [block])
  gh.set('todos/items.json', [])
  gh.set('habits/habits.json', [])
  gh.set('habits/log.json', {})
  return { gh, data: new DataClient({ token: 't', fetch: gh.fetch }) }
}

describe('writeQueue', () => {
  it('plans from the data files, validates, and saves reminders/queue.json', async () => {
    const { gh, data } = setup()
    expect(await writeQueue(data, { now: NOW })).toBe('written')
    const q = gh.json<Queue>('reminders/queue.json')
    expect(validate('reminders/queue.json', q)).toBeNull()
    expect(q.items.map((i) => i.id)).toEqual([`block|b1|${block.start}`])
  })
  it('skips the write when nothing changed (only the build time would differ)', async () => {
    const { gh, data } = setup()
    await writeQueue(data, { now: NOW })
    const writes = gh.writes
    expect(await writeQueue(data, { now: new Date(NOW.getTime() + 60_000) })).toBe('unchanged')
    expect(gh.writes).toBe(writes)
  })
  it('works with no data files at all, and respects snooze and school terms from the data repo', async () => {
    const { gh, data } = setup()
    gh.set('alerts/settings.json', { snoozeUntil: '2026-12-01T09:00:00.000Z', updated: OLD })
    await writeQueue(data, { now: NOW })
    expect(gh.json<Queue>('reminders/queue.json')).toMatchObject({ items: [], snoozeUntil: '2026-12-01T09:00:00.000Z' })
    const empty = new FakeGithub()
    await writeQueue(new DataClient({ token: 't', fetch: empty.fetch }), { now: NOW })
    expect(empty.json<Queue>('reminders/queue.json').items).toEqual([])
  })
})

describe('jarvis-mcp keeps the queue fresh', () => {
  it('a new block or a ticked habit refreshes reminders/queue.json', async () => {
    const { gh, data } = setup()
    const j = new Jarvis(data, () => NOW)
    await j.addBlock({ title: 'Gym', category: 'Gym', date: 'today', start: '17:30', end: '18:30' })
    await j.refreshSnapshot()
    expect(gh.json<Queue>('reminders/queue.json').items.map((i) => i.title)).toContain('Gym')
    await j.addHabit({ name: 'Read' })
    await j.refreshSnapshot()
    expect(gh.json<Queue>('reminders/queue.json').items.find((i) => i.kind === 'habit')?.habits?.map((h) => h.name)).toEqual(['Read'])
    await j.tickHabit({ habit: 'Read' })
    await j.refreshSnapshot()
    expect(gh.json<Queue>('reminders/queue.json').items.find((i) => i.id === 'habit|2026-12-01')).toBeUndefined() // all ticked today
  })
  it('a to-do reminder set through the tools reaches the queue (time, repeats, before, none)', async () => {
    const { gh, data } = setup()
    gh.set('schedule/blocks.json', [])
    const j = new Jarvis(data, () => NOW)
    const queue = () => gh.json<Queue>('reminders/queue.json').items
    // 17:00 Perth = 09:00Z, repeating every 30 min until done
    await j.addTodo({ title: 'Laundry', due: 'today', remind_at: '17:00', repeat_every_min: 30 })
    await j.refreshSnapshot()
    const laundry = queue().filter((i) => i.kind === 'todo' && i.title === 'Laundry')
    expect(laundry[0]).toMatchObject({ at: '2026-12-01T09:00:00.000Z', send: '2026-12-01T09:00:00.000Z', n: 0 })
    expect(laundry.length).toBeGreaterThan(2)
    expect(laundry[1]).toMatchObject({ send: '2026-12-01T09:30:00.000Z', n: 1, chain: laundry[0].id })
    // 60 min before a 19:00 due time = 18:00 Perth = 10:00Z
    await j.addTodo({ title: 'Report', due: 'today', due_time: '19:00', remind_before_min: 60 })
    await j.refreshSnapshot()
    expect(queue().find((i) => i.kind === 'todo' && i.title === 'Report')).toMatchObject({ at: '2026-12-01T10:00:00.000Z' })
    // remind_none: a due time but no ping
    await j.addTodo({ title: 'Silent', due: 'today', due_time: '19:30', remind_none: true })
    await j.refreshSnapshot()
    expect(queue().some((i) => i.title === 'Silent')).toBe(false)
    // and back to the default (ping at the due time) puts it back
    await j.updateTodo({ task: 'Silent', remind_at: null })
    await j.refreshSnapshot()
    expect(queue().find((i) => i.title === 'Silent')).toMatchObject({ at: '2026-12-01T11:30:00.000Z' })
    expect(validate('reminders/queue.json', gh.json<Queue>('reminders/queue.json'))).toBeNull()
  })
  it('a habit with its own time and repeats reaches the queue; "none" keeps it out', async () => {
    const { gh, data } = setup()
    gh.set('schedule/blocks.json', [])
    const j = new Jarvis(data, () => NOW)
    await j.addHabit({ name: 'Read', remind_at: '19:00', repeat_every_min: 60 })
    await j.addHabit({ name: 'Gym', remind_at: 'none' })
    await j.refreshSnapshot()
    const habit = gh.json<Queue>('reminders/queue.json').items.filter((i) => i.kind === 'habit')
    expect(habit.map((i) => i.id)).toContain('habit|2026-12-01|19:00')
    expect(habit.flatMap((i) => i.habits?.map((h) => h.name) ?? [])).not.toContain('Gym')
    expect(habit.find((i) => i.id === 'habit|2026-12-01|19:00')?.habits?.map((h) => h.name)).toEqual(['Read'])
  })
  it('snooze_alerts: 2h, tomorrow, a date-time, and off', async () => {
    const { gh, data } = setup()
    const j = new Jarvis(data, () => NOW)
    expect(await j.snoozeAlerts({ until: '2h' })).toMatch(/paused until 2026-12-01 17:00 Perth/)
    expect(gh.json<{ snoozeUntil: string }>('alerts/settings.json').snoozeUntil).toBe('2026-12-01T09:00:00.000Z')
    await j.snoozeAlerts({ until: 'tomorrow' })
    expect(gh.json<{ snoozeUntil: string }>('alerts/settings.json').snoozeUntil).toBe('2026-12-01T23:45:00.000Z')
    await j.snoozeAlerts({ until: '2026-12-03T07:45' })
    expect(gh.json<{ snoozeUntil: string }>('alerts/settings.json').snoozeUntil).toBe('2026-12-02T23:45:00.000Z')
    expect(await j.snoozeAlerts({ until: 'off' })).toMatch(/back on/)
    expect(gh.json<{ snoozeUntil: string | null }>('alerts/settings.json').snoozeUntil).toBeNull()
    await expect(j.snoozeAlerts({ until: 'whenever' })).rejects.toThrow(/Say when to resume/)
    await expect(j.snoozeAlerts({ until: '999h' })).rejects.toThrow(/14 days/)
  })
})
