import { beforeEach, describe, expect, it } from 'vitest'
import type { Todo } from '../../app/src/lib/todo'
import { logKeys, mergeItems, mergeLog } from '../../app/src/lib/merge'
import type { Habit, HabitLog } from '../../app/src/lib/habits'
import { DataClient } from '../src/github'
import { Jarvis } from '../src/jarvis'
import { FakeGithub } from './fakeGithub'

// Wed 25 Nov 2026, 10:00 Perth
const NOW = new Date('2026-11-25T02:00:00Z')
const T0 = '2026-11-01T00:00:00.000Z'

const todo = (p: Partial<Todo>): Todo => ({
  id: 't1', title: 'x', desc: null, due: null, dueTime: null, priority: 4, categories: [], labels: [],
  section: null, repeat: null, subtasks: [], done: false, doneAt: null, created: T0, updated: T0, ...p,
})

let gh: FakeGithub
let j: Jarvis
/** Both halves of a delete, as after his yes: ask, then send the ok that came back. */
const okIn = (s: string) => /ok "([0-9a-f]{8})"/.exec(s)![1]
const yes = async (i: { block: string; scope?: 'one' | 'following' | 'all' }) => j.deleteBlock({ ...i, ok: okIn(await j.deleteBlock(i)) })

beforeEach(() => {
  gh = new FakeGithub()
  gh.set('todos/items.json', [])
  gh.set('habits/habits.json', [])
  gh.set('habits/log.json', {})
  j = new Jarvis(new DataClient({ token: 'test', fetch: gh.fetch }), () => NOW)
})

describe('to-dos', () => {
  it('"add back up photos to AI" lands in the data with the AI category', async () => {
    const out = await j.addTodo({ title: 'Back up photos', categories: ['ai'], due: 'fri' })
    expect(out).toMatch(/Added: t\w+ \| Back up photos \| due Fri, P4, #AI/)
    const [t] = gh.json<Todo[]>('todos/items.json')
    expect(t).toMatchObject({ title: 'Back up photos', categories: ['AI'], due: '2026-11-27', done: false })
  })

  it('refuses an unknown category with the list of real ones', async () => {
    await expect(j.addTodo({ title: 'x', categories: ['Gaming'] })).rejects.toThrow(/no "Gaming" category.*School, AI/)
    expect(gh.writes).toBe(0)
  })

  it('ticking a repeating task moves it to its next date, like the app', async () => {
    gh.set('todos/items.json', [todo({ id: 'tR', title: 'Learn what real estate agents do', due: '2026-10-26', repeat: 'every day' })])
    const out = await j.completeTodo({ task: 'real estate' })
    expect(out).toMatch(/repeats every day, next Tomorrow/)
    expect(gh.json<Todo[]>('todos/items.json')[0]).toMatchObject({ done: false, due: '2026-11-26' })
  })

  it('ticking a normal task closes it', async () => {
    gh.set('todos/items.json', [todo({ id: 'tA', title: 'Bike service' })])
    await j.completeTodo({ task: 'tA' })
    expect(gh.json<Todo[]>('todos/items.json')[0]).toMatchObject({ done: true })
  })

  it('a write clash re-reads and keeps both changes', async () => {
    gh.set('todos/items.json', [todo({ id: 'tA', title: 'Bike service' })])
    // the phone saves a new task between our read and our write
    gh.beforeNextPut = () => gh.set('todos/items.json', [...gh.json<Todo[]>('todos/items.json'), todo({ id: 'tPhone', title: 'From the phone' })])
    await j.updateTodo({ task: 'tA', priority: 1 })
    const items = gh.json<Todo[]>('todos/items.json')
    expect(items.map((t) => t.id).sort()).toEqual(['tA', 'tPhone'])
    expect(items.find((t) => t.id === 'tA')!.priority).toBe(1)
  })

  it('an ambiguous title asks for the id instead of guessing', async () => {
    gh.set('todos/items.json', [todo({ id: 'a1', title: 'Fix obsidian sync' }), todo({ id: 'a2', title: 'Fix obsidian links' })])
    await expect(j.completeTodo({ task: 'obsidian' })).rejects.toThrow(/matches 2 tasks/)
  })

  it('update clears and sets fields; bad repeat is refused', async () => {
    gh.set('todos/items.json', [todo({ id: 'tA', title: 'Essay', due: '2026-11-30', dueTime: '09:00' })])
    await j.updateTodo({ task: 'Essay', due: null, add_subtasks: ['Outline'] })
    expect(gh.json<Todo[]>('todos/items.json')[0]).toMatchObject({ due: null, dueTime: null, subtasks: [{ title: 'Outline', done: false }] })
    await expect(j.updateTodo({ task: 'Essay', repeat: 'sometimes' })).rejects.toThrow(/isn't understood/)
  })

  it('list_todos shows ids and the Important view', async () => {
    gh.set('todos/items.json', [todo({ id: 'p1', title: 'Big one', priority: 1, due: '2026-12-01' }), todo({ id: 'n', title: 'Small' })])
    expect(await j.listTodos({ view: 'important', limit: 30 })).toMatch(/1 important task .*\np1 \| Big one \| due Tue, P1/)
  })
})

describe('habits', () => {
  it('add, tick, streak', async () => {
    await j.addHabit({ name: 'Stretch', days: ['mon', 'wed', 'fri'] })
    expect(await j.tickHabit({ habit: 'stretch' })).toMatch(/Ticked Stretch for today\. Streak: 1 day/)
    expect(Object.values(gh.json<Record<string, string[]>>('habits/log.json'))).toHaveLength(1)
    expect(await j.tickHabit({ habit: 'Stretch', untick: true })).toMatch(/Unticked/)
    expect(gh.json<Record<string, string[]>>('habits/log.json')).toEqual({})
  })
  it('no future ticks', async () => {
    await j.addHabit({ name: 'Read' })
    await expect(j.tickHabit({ habit: 'Read', date: 'tomorrow' })).rejects.toThrow(/future/)
  })
})

describe('to-do reminders (add_todo / update_todo inputs)', () => {
  const items = () => gh.json<Todo[]>('todos/items.json')
  const first = () => items()[0]

  it('remind_at + repeat_every_min: saved as {time, every} and said back in plain words', async () => {
    const out = await j.addTodo({ title: 'Laundry', due: 'today', remind_at: '17:00', repeat_every_min: 30 })
    expect(first()).toMatchObject({ due: '2026-11-25', remind: { time: '17:00', every: 30 } })
    expect(out).toMatch(/reminder 17:00 on Discord, repeats every 30 min until done/)
  })
  it('remind_at on a task with no date means today; "9:00" is tidied to 09:00', async () => {
    const out = await j.addTodo({ title: 'Call Mum', remind_at: '9:00' })
    expect(first()).toMatchObject({ due: '2026-11-25', dueTime: null, remind: { time: '09:00' } })
    expect(out).toMatch(/reminder 09:00 on Discord/)
    expect(out).toMatch(/already passed today/) // it is 10:00 Perth: a heads-up instead of a silent miss
  })
  it('remind_before_min counts back from the due time', async () => {
    const out = await j.addTodo({ title: 'Essay', due: 'fri', due_time: '10:00', remind_before_min: 60 })
    expect(first()).toMatchObject({ dueTime: '10:00', remind: { before: 60 } })
    expect(out).toMatch(/reminder 09:00 on Discord \(60 min before its due time\)/)
    expect(out).not.toMatch(/already passed/)
  })
  it('remind_none saves null (no reminder), even with a due time', async () => {
    const out = await j.addTodo({ title: 'Quiet one', due: 'today', due_time: '16:00', remind_none: true })
    expect(first().remind).toBeNull()
    expect(out).toMatch(/no reminder/)
  })
  it('no reminder fields: nothing saved, and a due time still means a ping at that time', async () => {
    const out = await j.addTodo({ title: 'Maths', due: 'today', due_time: '16:00' })
    expect('remind' in first()).toBe(false)
    expect(out).toMatch(/reminder 16:00 on Discord \(its due time\)/)
    expect(await j.addTodo({ title: 'Plain' })).not.toMatch(/reminder/)
  })
  it('repeat_every_min on its own repeats from the due time ({before: 0, every})', async () => {
    const out = await j.addTodo({ title: 'Pay rent', due: 'today', due_time: '16:00', repeat_every_min: 15 })
    expect(first().remind).toEqual({ before: 0, every: 15 })
    expect(out).toMatch(/reminder 16:00 on Discord \(at its due time\), repeats every 15 min until done/)
  })

  it('bad reminder inputs are refused in plain words, and nothing is saved', async () => {
    const bad: [Parameters<Jarvis['addTodo']>[0], RegExp][] = [
      [{ title: 'x', remind_at: '5pm' }, /remind_at "5pm" isn't a time\. Use 24-hour HH:MM/],
      [{ title: 'x', remind_at: '25:00' }, /isn't a time/],
      [{ title: 'x', due_time: '10:00', remind_before_min: 721 }, /whole number of minutes from 0 to 720/],
      [{ title: 'x', due_time: '10:00', remind_before_min: -5 }, /0 to 720/],
      [{ title: 'x', due_time: '10:00', remind_before_min: 1.5 }, /whole number/],
      [{ title: 'x', due: 'today', remind_before_min: 30 }, /counts back from the due time.*no due_time/],
      [{ title: 'x', due_time: '00:20', remind_before_min: 30 }, /day before/],
      [{ title: 'x', remind_at: '17:00', repeat_every_min: 20 }, /repeat_every_min must be 15, 30 or 60/],
      [{ title: 'x', repeat_every_min: 30 }, /counts back from the due time.*no due_time/], // nothing to repeat: no reminder and no due time
      [{ title: 'x', remind_none: true, remind_at: '17:00' }, /remind_none means "no reminder"/],
      [{ title: 'x', remind_none: true, repeat_every_min: 30 }, /remind_none means "no reminder"/],
      [{ title: 'x', remind_at: '17:00', remind_before_min: 30, due_time: '18:00' }, /either remind_at .* or remind_before_min/],
    ]
    for (const [input, msg] of bad) await expect(j.addTodo(input), JSON.stringify(input)).rejects.toThrow(msg)
    expect(gh.writes).toBe(0)
  })

  it('update: set, change the time (keeps the repeat), stop the repeat, switch off, back to default', async () => {
    gh.set('todos/items.json', [todo({ id: 'tA', title: 'Essay', due: '2026-11-27', dueTime: '10:00' })])
    expect(await j.updateTodo({ task: 'tA', remind_before_min: 120, repeat_every_min: 60 })).toMatch(/reminder 08:00 on Discord \(120 min before its due time\), repeats every 60 min until done/)
    expect(first().remind).toEqual({ before: 120, every: 60 })
    await j.updateTodo({ task: 'tA', remind_at: '20:00' }) // new time, same repeat
    expect(first().remind).toEqual({ time: '20:00', every: 60 })
    expect(await j.updateTodo({ task: 'tA', repeat_every_min: null })).toMatch(/reminder 20:00 on Discord(?!, repeats)/)
    expect(first().remind).toEqual({ time: '20:00' })
    await j.updateTodo({ task: 'tA', repeat_every_min: 30 }) // repeat only: keeps the time
    expect(first().remind).toEqual({ time: '20:00', every: 30 })
    expect(await j.updateTodo({ task: 'tA', remind_none: true })).toMatch(/no reminder/)
    expect(first().remind).toBeNull()
    expect(await j.updateTodo({ task: 'tA', remind_at: null })).toMatch(/reminder 10:00 on Discord \(its due time\)/) // back to default
    expect('remind' in first()).toBe(false)
    await j.updateTodo({ task: 'tA', remind_none: true })
    await j.updateTodo({ task: 'tA', remind_none: false }) // not "none" any more: the default again
    expect('remind' in first()).toBe(false)
    await j.updateTodo({ task: 'tA', remind_before_min: null, repeat_every_min: 15 })
    expect(first().remind).toEqual({ before: 0, every: 15 })
  })
  it('update: a plain edit leaves the reminder alone; a reminder alone does not touch the rest', async () => {
    gh.set('todos/items.json', [todo({ id: 'tA', title: 'Essay', due: '2026-11-27', remind: { time: '17:00', every: 30 } })])
    await j.updateTodo({ task: 'tA', title: 'Essay draft' })
    expect(first()).toMatchObject({ title: 'Essay draft', due: '2026-11-27', remind: { time: '17:00', every: 30 } })
    await j.updateTodo({ task: 'tA', remind_at: '18:30' })
    expect(first()).toMatchObject({ title: 'Essay draft', due: '2026-11-27', priority: 4, remind: { time: '18:30', every: 30 } })
  })
  it('update: a time reminder on a task with no date sets today; bad updates are refused', async () => {
    gh.set('todos/items.json', [todo({ id: 'tA', title: 'Idea' })])
    await j.updateTodo({ task: 'tA', remind_at: '21:00' })
    expect(first()).toMatchObject({ due: '2026-11-25', remind: { time: '21:00' } })
    gh.set('todos/items.json', [todo({ id: 'tB', title: 'Quiet', remind: null })])
    await expect(j.updateTodo({ task: 'tB', repeat_every_min: 30 })).rejects.toThrow(/no reminder, so there is nothing to repeat/)
    gh.set('todos/items.json', [todo({ id: 'tC', title: 'Early', due: '2026-11-27', dueTime: '10:00', remind: { before: 60 } })])
    await expect(j.updateTodo({ task: 'tC', due_time: null })).rejects.toThrow(/counts back from the due time/) // would silently stop pinging
    await expect(j.updateTodo({ task: 'tC', remind_at: '99:99' })).rejects.toThrow(/isn't a time/)
    await expect(j.updateTodo({ task: 'tC', remind_none: true, repeat_every_min: 15 })).rejects.toThrow(/remind_none means/)
    expect(first().remind).toEqual({ before: 60 }) // nothing changed
  })
  it('list_todos shows a reminder that was set on purpose', async () => {
    gh.set('todos/items.json', [todo({ id: 'tA', title: 'Laundry', due: '2026-11-25', remind: { time: '17:00', every: 30 } }), todo({ id: 'tB', title: 'Plain', due: '2026-11-25' })])
    const out = await j.listTodos({ view: 'all', limit: 30 })
    expect(out).toMatch(/tA \| Laundry \|.*reminder 17:00 on Discord, repeats every 30 min until done/)
    expect(out).not.toMatch(/tB \| Plain \|.*reminder/)
  })
})

describe('habit reminders (add_habit inputs)', () => {
  const habits = () => gh.json<{ id: string; name: string; remindAt: string | null; remindEvery?: number }[]>('habits/habits.json')

  it('default time is 18:00, or the Settings habit time when it is set', async () => {
    expect(await j.addHabit({ name: 'Read' })).toMatch(/reminder 18:00 on Discord \[h\w+\]/)
    gh.set('alerts/settings.json', { habitTime: '19:30', updated: T0 })
    await j.addHabit({ name: 'Stretch' })
    expect(habits().map((h) => h.remindAt)).toEqual(['18:00', '19:30'])
  })
  it('"none" means no reminder (saved as null)', async () => {
    const out = await j.addHabit({ name: 'Gym', remind_at: 'none' })
    expect(habits()[0].remindAt).toBeNull()
    expect(out).toMatch(/no reminder \[h\w+\]/)
  })
  it('repeat_every_min is saved as remindEvery and said back', async () => {
    const out = await j.addHabit({ name: 'Read', remind_at: '20:00', repeat_every_min: 30 })
    expect(habits()[0]).toMatchObject({ remindAt: '20:00', remindEvery: 30 })
    expect(out).toMatch(/reminder 20:00 on Discord, repeats every 30 min until done/)
    await j.addHabit({ name: 'Floss', remind_at: '7:05' })
    expect(habits()[1]).toMatchObject({ remindAt: '07:05' })
    expect('remindEvery' in habits()[1]).toBe(false)
  })
  it('bad values are refused in plain words, and nothing is saved', async () => {
    await expect(j.addHabit({ name: 'x', remind_at: '6pm' })).rejects.toThrow(/remind_at "6pm" isn't a time/)
    await expect(j.addHabit({ name: 'x', remind_at: '18:00', repeat_every_min: 10 })).rejects.toThrow(/must be 15, 30 or 60/)
    await expect(j.addHabit({ name: 'x', remind_at: 'none', repeat_every_min: 30 })).rejects.toThrow(/needs a reminder time/)
    expect(gh.writes).toBe(0)
  })
  it('the snapshot says "no reminder" instead of printing null', async () => {
    gh.set('habits/habits.json', [{ id: 'h2', name: 'Gym', days: [3], remindAt: null, created: T0 }])
    expect(await j.snapshot()).toContain('- [ ] Gym — streak 0d, no reminder [h2]')
  })
})

describe('requests', () => {
  it('lists pending requests and marks one done', async () => {
    gh.set('requests/rabc1234.json', { id: 'rabc1234', text: "add 'back up photos' to AI", created: '2026-11-25T01:00:00.000Z', device: 'iPhone', status: 'pending', doneAt: null, result: null })
    expect(await j.listRequests({ status: 'pending' })).toMatch(/1 pending request.*\nrabc1234 \| .* \| iPhone \| add 'back up photos' to AI/)
    await j.completeRequest({ id: 'rabc1234', result: 'Added to AI' })
    expect(gh.json<{ status: string; result: string }>('requests/rabc1234.json')).toMatchObject({ status: 'done', result: 'Added to AI' })
    expect(await j.listRequests({ status: 'pending' })).toBe('No requests waiting.')
  })
})

describe('cards', () => {
  const base = { kind: 'analysis', panel: 'finance', title: 'MSFT Q1', author: 'roamies', body: 'Summary.\n\nNot financial advice.' }
  it('a card with a missing source is refused with a plain reason', async () => {
    await expect(j.addCard(base)).rejects.toThrow(/Card not saved\. Fix: a analysis card needs at least one source/)
    expect(gh.writes).toBe(0)
  })
  it('a finance analysis without the disclaimer is refused', async () => {
    await expect(
      j.addCard({ ...base, body: 'Buy it.', sources: [{ name: 'IR', url: 'https://example.com', accessed: '2026-11-25' }] }),
    ).rejects.toThrow(/Not financial advice/)
  })
  it('a good card is saved as Markdown with a YAML header', async () => {
    const out = await j.addCard({ ...base, sources: [{ name: 'Microsoft IR', url: 'https://microsoft.com/ir', accessed: '2026-11-25' }], confidence: 'medium' })
    expect(out).toMatch(/cards\/2026-11-25-msft-q1\.md/)
    const md = gh.files.get('cards/2026-11-25-msft-q1.md')!
    expect(md).toMatch(/^---\nid: 2026-11-25-msft-q1\nkind: analysis\npanel: finance/)
    expect(md).toMatch(/sources:\n {2}- name: "Microsoft IR"/)
    expect(md).toMatch(/created: 2026-11-25T10:00:00\+08:00/)
  })
  it('start/end cannot smuggle extra header lines into a non-event card', async () => {
    await expect(j.addCard({ kind: 'note', panel: 'todo', title: 'x', author: 'roamies', body: 'y', start: '2026\nkind: analysis' })).rejects.toThrow(/only event cards/)
    expect(gh.writes).toBe(0)
  })
  it('chart data must line up; scripts are refused', async () => {
    await expect(
      j.addCard({ kind: 'chart', panel: 'finance', title: 'Rev', author: 'roamies', body: 'x <script>', sources: [{ name: 'a', url: 'https://a.b', accessed: '2026-11-25' }], chart: { type: 'line', x: [1, 2], series: [{ name: 'r', values: [1] }] } }),
    ).rejects.toThrow(/has 1 values but x has 2.*no scripts/)
  })
})

describe('snapshot', () => {
  it('reads like the real day: overdue, due today, P1, habits, requests', async () => {
    gh.set('todos/items.json', [
      todo({ id: 'o', title: 'Upgrade claude plan', due: '2026-11-13', priority: 2, categories: ['AI'] }),
      todo({ id: 'd', title: 'Maths revision', due: '2026-11-25', dueTime: '16:00', categories: ['School'] }),
      todo({ id: 'p', title: 'Essay', due: '2026-11-27', priority: 1 }),
      todo({ id: 'x', title: 'Old', done: true }),
    ])
    gh.set('habits/habits.json', [{ id: 'h1', name: 'Stretch', days: [3], remindAt: '18:00', created: T0 }])
    gh.set('requests/rq000001.json', { id: 'rq000001', text: 'Move gym to 6pm', created: T0, device: 'Mac', status: 'pending' })
    const s = await j.snapshot()
    expect(s).toContain('Wed 2026-11-25, 10:00 Perth time')
    expect(s).toMatch(/Overdue \(1\):\n- Upgrade claude plan — Overdue 12d · P2 · #AI \[o\]/)
    expect(s).toMatch(/Due today \(1\):\n- Maths revision — Today 4pm · #School \[d\]/)
    expect(s).toMatch(/Important \(P1, later\) \(1\):\n- Essay — due Fri · P1 \[p\]/)
    expect(s).toContain('Open tasks in total: 3.')
    expect(s).toContain('- [ ] Stretch — streak 0d, reminder 18:00 [h1]')
    expect(s).toContain('- Move gym to 6pm [rq000001]')
    expect(s.split('\n').length).toBeLessThanOrEqual(40)
  })
  it('a write refreshes snapshot.md', async () => {
    await j.addTodo({ title: 'Back up photos', categories: ['AI'], due: 'today' })
    await j.refreshSnapshot()
    expect(gh.files.get('snapshot.md')).toContain('Back up photos')
  })
})

describe('schedule tools', () => {
  type B = { id: string; title: string; start: string; end: string; source: string; category: string }
  const blocks = () => gh.json<B[]>('schedule/blocks.json')

  it('add_block saves a Jarvis block and says when it overlaps routine', async () => {
    const out = await j.addBlock({ title: 'Economics', category: 'study', date: 'thu', start: '19:30', minutes: 90 })
    expect(out).toMatch(/Added: b\w+ \| Thu 26 Nov 19:30–21:00 \| Economics \| Study \| jarvis/)
    expect(out).toMatch(/overlaps Muay Thai 19:00–21:00/)
    expect(blocks()[0]).toMatchObject({ start: '2026-11-26T19:30:00+08:00', end: '2026-11-26T21:00:00+08:00', source: 'jarvis' })
  })

  it('refuses an unknown category and a bad time', async () => {
    await expect(j.addBlock({ title: 'x', category: 'Gaming', date: 'today', start: '10:00' })).rejects.toThrow(/no "Gaming" schedule category/)
    await expect(j.addBlock({ title: 'x', category: 'Study', date: 'today', start: '25:00' })).rejects.toThrow(/24h time/)
  })

  it('"fit 3 hours of economics before Thursday" suggests only free time', async () => {
    gh.set('schedule/blocks.json', [
      { id: 'b1', title: 'Shift', category: 'Work', start: '2026-11-25T12:00:00+08:00', end: '2026-11-25T18:00:00+08:00', source: 'app', updated: T0 },
    ])
    const out = await j.findFree({ before: 'thu', minutes_needed: 180 })
    expect(out).toMatch(/Free time before 2026-11-26/)
    expect(out).toMatch(/Suggested 180 min/)
    const plan = out.split('Suggested')[1].split('\n').slice(1).filter(Boolean)
    expect(plan.length).toBeGreaterThan(0)
    // now is Wed 10:00; busy: Shift 12-18, sleep from 22:00. Free: 10:00-12:00, 18:00-22:00
    expect(plan.join(' ')).toMatch(/10:00–11:30 \(90 min\)/)
    expect(plan.join(' ')).not.toMatch(/1[2-7]:\d\d–/)
  })

  it('move_block keeps the length; delete_block removes it', async () => {
    await j.addBlock({ title: 'Gym', category: 'Gym', date: 'today', start: '17:00', end: '18:30' })
    const id = blocks()[0].id
    expect(await j.moveBlock({ block: id, date: 'fri', start: '07:00' })).toMatch(/Fri 27 Nov 07:00–08:30 \| Gym/)
    expect(await j.moveBlock({ block: 'Gym', on: 'fri', end: '09:00' })).toMatch(/07:00–09:00/)
    expect(await yes({ block: id })).toMatch(/Deleted/)
    expect(blocks()).toEqual([])
  })

  it('add_block with repeat saves ONE block with a rule; list_blocks shows it far ahead', async () => {
    const out = await j.addBlock({ title: 'Gym', category: 'Gym', date: 'today', start: '17:00', minutes: 60, repeat: 'custom', every: 2, on_days: ['mon', 'wed'], location: 'PCYC' })
    expect(out).toMatch(/every 2 weeks on mon, wed · forever/)
    const saved = gh.json<(B & { repeat?: unknown; location?: string })[]>('schedule/blocks.json')
    expect(saved).toHaveLength(1)
    expect(saved[0]).toMatchObject({ location: 'PCYC', repeat: { freq: 'weekly', interval: 2, byDay: [1, 3], ends: { type: 'never' }, tz: 'Australia/Perth' } })
    // 2028-03-01 (Wed) is 66 weeks after Wed 25 Nov 2026: an even week, so it is on
    const far = await j.listBlocks({ date: '2028-03-01', days: 1, include_routine: false })
    expect(far).toMatch(new RegExp(`${saved[0].id}@2028-03-01 \\| Wed 1 Mar 17:00–18:00 \\| Gym`))
    await expect(j.addBlock({ title: 'x', category: 'Gym', date: 'today', start: '10:00', until: 'fri' })).rejects.toThrow(/Give repeat/)
    await expect(j.addBlock({ title: 'x', category: 'Gym', date: 'today', start: '10:00', repeat: 'weekly', until: 'fri', times: 3 })).rejects.toThrow(/not both/)
  })

  it('add_block repeat ends after N times or on a date', async () => {
    await j.addBlock({ title: 'Run', category: 'Gym', date: 'today', start: '06:30', repeat: 'daily', times: 3 })
    expect(await j.listBlocks({ date: 'today', days: 5, include_routine: false })).toMatch(/Run[^]*Run[^]*Run/)
    expect((await j.listBlocks({ date: 'today', days: 5, include_routine: false })).match(/\| Run /g)).toHaveLength(3)
    await j.addBlock({ title: 'Swim', category: 'Gym', date: 'today', start: '07:30', repeat: 'weekly', until: '2026-12-09' })
    expect((await j.listBlocks({ date: 'today', days: 21, include_routine: false })).match(/\| Swim /g)).toHaveLength(3)
  })

  it('move_block / delete_block on a series: one day, following, all', async () => {
    await j.addBlock({ title: 'Gym', category: 'Gym', date: 'today', start: '17:00', minutes: 60, repeat: 'weekly' })
    const id = blocks()[0].id
    expect(await j.moveBlock({ block: `${id}@2026-12-02`, start: '18:00' })).toMatch(/this one only/)
    const after = gh.json<(B & { repeat?: { exdates?: string[] }; recurrenceId?: string; seriesId?: string })[]>('schedule/blocks.json')
    expect(after).toHaveLength(2)
    expect(after[0].repeat!.exdates).toEqual(['2026-12-02'])
    expect(after[1]).toMatchObject({ seriesId: id, recurrenceId: '2026-12-02', start: '2026-12-02T18:00:00+08:00' })
    expect(await yes({ block: `${id}@2026-12-09`, scope: 'following' })).toMatch(/every later one/)
    expect((await j.listBlocks({ date: 'today', days: 28, include_routine: false })).match(/\| Gym \| Gym/g)).toHaveLength(2) // 25 Nov + the moved 2 Dec
    expect(await yes({ block: `${id}@2026-11-25`, scope: 'all' })).toMatch(/whole series/)
    expect(blocks()).toEqual([])
  })

  it('older copied-out repeats are read as one series', async () => {
    gh.set('schedule/blocks.json', [0, 7, 14, 21].map((d, n) => ({
      id: n ? `c${n}` : 'first', title: 'Piano', category: 'Study', source: 'app', seriesId: 'sfirst', updated: T0,
      start: `2026-${d < 7 ? '11-25' : d < 14 ? '12-02' : d < 21 ? '12-09' : '12-16'}T16:00:00+08:00`,
      end: `2026-${d < 7 ? '11-25' : d < 14 ? '12-02' : d < 21 ? '12-09' : '12-16'}T17:00:00+08:00`,
    })))
    const list = await j.listBlocks({ date: 'today', days: 28, include_routine: false })
    expect(list.match(/first@2026-1\d-\d\d \| \w+ \d+ \w+ 16:00–17:00 \| Piano/g)).toHaveLength(4)
    await yes({ block: 'first@2026-12-09' })
    const saved = gh.json<(B & { repeat?: unknown })[]>('schedule/blocks.json')
    expect(saved).toHaveLength(1) // collapsed on write, with that day skipped
    expect(saved[0]).toMatchObject({ id: 'first', repeat: { exdates: ['2026-12-09'] } })
  })

  it('list_blocks includes routine the app has not saved yet', async () => {
    expect(await j.listBlocks({ date: 'thu', days: 1, include_routine: true })).toMatch(/routine-muaythai-2026-11-26 \| Thu 26 Nov 19:00–21:00 \| Muay Thai \| Training \| routine/)
  })

  it('snapshot shows today and now', async () => {
    const s = await j.snapshot()
    expect(s).toContain('## Schedule today')
    expect(s).toContain('Now: free.')
  })
})

describe('big files', () => {
  it('a file over 1 MB (no content in the answer) is read raw, and still saves with its sha', async () => {
    gh.big.add('todos/items.json')
    gh.set('todos/items.json', [todo({ id: 'tBig', title: 'Big file task' })])
    expect(await j.listTodos({ view: 'all', limit: 5 })).toMatch(/tBig \| Big file task/)
    await j.addTodo({ title: 'Another' })
    expect(gh.json<Todo[]>('todos/items.json').map((t) => t.title)).toEqual(['Big file task', 'Another'])
  })
})

describe('deleting asks him first', () => {
  const habit = (id: string, name: string): Habit => ({ id, name, days: [1, 3], remindAt: null, created: T0, updated: T0 })
  const items = () => gh.json<Todo[]>('todos/items.json')
  const habits = () => gh.json<Habit[]>('habits/habits.json')
  const two = () => {
    gh.set('todos/items.json', [todo({ id: 'tA', title: 'Bike service' }), todo({ id: 'tB', title: 'Essay' })])
    gh.set('habits/habits.json', [habit('hA', 'Stretch'), habit('hB', 'Read')])
  }

  it('the first call changes nothing, not even the snapshot, and names exactly what would go', async () => {
    two()
    await j.addBlock({ title: 'Gym', category: 'Gym', date: 'today', start: '17:00' })
    const before = new Map(gh.files)
    const writes = gh.writes
    expect(await j.deleteTodo({ todo: 'bike' })).toMatch(/NOTHING IS DELETED YET[^]*to-do “Bike service”[^]*todo "tA" and ok/)
    expect(await j.deleteHabit({ habit: 'stretch' })).toMatch(/NOTHING IS DELETED YET[^]*habit “Stretch”[^]*Mon, Wed/)
    expect(await j.deleteBlock({ block: 'gym' })).toMatch(/NOTHING IS DELETED YET[^]*block “Gym”[^]*17:00–18:00/)
    expect(gh.writes).toBe(writes)
    expect(gh.files).toEqual(before)
  })

  it('with the ok that one item goes and nothing else', async () => {
    two()
    expect(await j.deleteTodo({ todo: 'tA', ok: okIn(await j.deleteTodo({ todo: 'tA' })) })).toMatch(/Deleted the to-do “Bike service”/)
    expect(await j.deleteHabit({ habit: 'hA', ok: okIn(await j.deleteHabit({ habit: 'hA' })) })).toMatch(/Deleted the habit “Stretch”/)
    expect(items().map((t) => t.id)).toEqual(['tB'])
    expect(habits().map((h) => h.id)).toEqual(['hB'])
    expect(gh.files.get('snapshot.md')).not.toContain('Bike service')
  })

  it('the ok for one item can\'t delete another, and a made-up ok deletes nothing', async () => {
    two()
    const todoOk = okIn(await j.deleteTodo({ todo: 'tA' }))
    const habitOk = okIn(await j.deleteHabit({ habit: 'hA' }))
    await expect(j.deleteTodo({ todo: 'tB', ok: todoOk })).rejects.toThrow(/isn't for this to-do/)
    await expect(j.deleteTodo({ todo: 'tA', ok: 'yes' })).rejects.toThrow(/isn't for this to-do/)
    await expect(j.deleteHabit({ habit: 'hB', ok: habitOk })).rejects.toThrow(/isn't for this habit/)
    await expect(j.deleteHabit({ habit: 'hB', ok: todoOk })).rejects.toThrow(/isn't for this habit/)
    expect(items()).toHaveLength(2)
    expect(habits()).toHaveLength(2)
  })

  it('a block: the ok for one day can\'t delete the series or another block', async () => {
    await j.addBlock({ title: 'Gym', category: 'Gym', date: 'today', start: '17:00', repeat: 'weekly' })
    await j.addBlock({ title: 'Swim', category: 'Gym', date: 'today', start: '07:00' })
    const [gym, swim] = gh.json<{ id: string }[]>('schedule/blocks.json')
    const day = `${gym.id}@2026-12-02`
    const ok = okIn(await j.deleteBlock({ block: day }))
    await expect(j.deleteBlock({ block: day, scope: 'all', ok })).rejects.toThrow(/this block and scope/)
    await expect(j.deleteBlock({ block: `${gym.id}@2026-12-09`, ok })).rejects.toThrow(/this block and scope/)
    await expect(j.deleteBlock({ block: swim.id, ok })).rejects.toThrow(/this block and scope/)
    expect(gh.json<unknown[]>('schedule/blocks.json')).toHaveLength(2)
  })

  it('the question he hears says which day, what time and how much goes', async () => {
    await j.addBlock({ title: 'Gym', category: 'Gym', date: 'today', start: '17:00', repeat: 'weekly' })
    const day = `${gh.json<{ id: string }[]>('schedule/blocks.json')[0].id}@2026-12-02`
    const asked = async (scope?: 'one' | 'following' | 'all') => /Ask Sahaj: “([^”]*)”/.exec(await j.deleteBlock({ block: day, scope }))![1]
    expect(await asked()).toBe('Delete Gym on Wed 2 Dec 17:00–18:00, only that day?')
    expect(await asked('following')).toBe('Delete Gym on Wed 2 Dec 17:00–18:00, and every later one?')
    expect(await asked('all')).toBe('Delete Gym on Wed 2 Dec 17:00–18:00, and the whole series?')
    await j.addBlock({ title: 'Swim', category: 'Gym', date: 'fri', start: '07:00' })
    expect(await j.deleteBlock({ block: 'swim' })).toContain('“Delete Swim on Fri 27 Nov 07:00–08:00?”')
    gh.set('todos/items.json', [todo({ id: 'tR', title: 'Water plants', due: '2026-11-25', repeat: 'every day' })])
    expect(await j.deleteTodo({ todo: 'tR' })).toContain('“Delete the to-do Water plants, and all its repeats (every day)?”')
  })

  it('an item that changed since he was asked is asked about again', async () => {
    two()
    const ok = okIn(await j.deleteTodo({ todo: 'tA' }))
    await j.updateTodo({ task: 'tA', title: 'Car service' })
    await expect(j.deleteTodo({ todo: 'tA', ok })).rejects.toThrow(/changed since he was asked[^]*Car service/)
    // and one that changes between the read and the write
    const ok2 = okIn(await j.deleteTodo({ todo: 'tB' }))
    gh.beforeNextPut = () => gh.set('todos/items.json', items().map((t) => (t.id === 'tB' ? { ...t, title: 'Essay v2', updated: NOW.toISOString() } : t)))
    await expect(j.deleteTodo({ todo: 'tB', ok: ok2 })).rejects.toThrow(/changed just now/)
    expect(items().map((t) => t.title)).toEqual(['Car service', 'Essay v2'])
  })

  it('several with the same name are listed for him to pick, done ones too', async () => {
    gh.set('todos/items.json', [todo({ id: 'a1', title: 'Laundry' }), todo({ id: 'a2', title: 'Laundry', done: true })])
    gh.set('habits/habits.json', [habit('h1', 'Read news'), habit('h2', 'Read book')])
    await j.addBlock({ title: 'Study', category: 'Study', date: 'today', start: '16:00' })
    await j.addBlock({ title: 'Study', category: 'Study', date: 'fri', start: '16:00' })
    await expect(j.deleteTodo({ todo: 'laundry' })).rejects.toThrow(/matches 2 tasks[^]*a1 \|[^]*a2 \|/)
    await expect(j.deleteHabit({ habit: 'read' })).rejects.toThrow(/matches 2 habits[^]*h1 \| Read news[^]*h2 \| Read book/)
    await expect(j.deleteBlock({ block: 'study' })).rejects.toThrow(/matches 2 blocks/)
    await expect(j.deleteTodo({ todo: 'nothing like it' })).rejects.toThrow(/No task matches/)
  })

  it('sending the same delete twice is harmless, even with a namesake left', async () => {
    gh.set('todos/items.json', [todo({ id: 'a1', title: 'Laundry' }), todo({ id: 'a2', title: 'Laundry' })])
    gh.set('habits/habits.json', [habit('hA', 'Stretch')])
    await j.addBlock({ title: 'Gym', category: 'Gym', date: 'today', start: '17:00', repeat: 'weekly' })
    const day = `${gh.json<{ id: string }[]>('schedule/blocks.json')[0].id}@2026-12-02`
    const [t, h, b] = [okIn(await j.deleteTodo({ todo: 'a1' })), okIn(await j.deleteHabit({ habit: 'hA' })), okIn(await j.deleteBlock({ block: day }))]
    await j.deleteTodo({ todo: 'a1', ok: t })
    await j.deleteHabit({ habit: 'hA', ok: h })
    await j.deleteBlock({ block: day, ok: b })
    const writes = gh.writes
    expect(await j.deleteTodo({ todo: 'a1', ok: t })).toMatch(/already gone/)
    expect(await j.deleteHabit({ habit: 'hA', ok: h })).toMatch(/already gone/)
    expect(await j.deleteBlock({ block: day, ok: b })).toMatch(/already gone/)
    // a name is never enough on the second call
    expect(await j.deleteTodo({ todo: 'Laundry', ok: t })).toMatch(/only the id works/)
    expect(gh.writes).toBe(writes)
    expect(items().map((x) => x.id)).toEqual(['a2'])
  })

  it('a one-off block weeks away can still be deleted by its id', async () => {
    await j.addBlock({ title: 'Exam', category: 'School', date: '2027-02-10', start: '09:00' })
    const id = gh.json<{ id: string }[]>('schedule/blocks.json')[0].id
    expect(await yes({ block: id })).toMatch(/Deleted/)
    expect(gh.json<unknown[]>('schedule/blocks.json')).toEqual([])
  })

  it('a device that hasn\'t synced since doesn\'t bring it back, and the history can', async () => {
    two()
    gh.set('habits/log.json', { '2026-11-23': ['hA'] })
    const [oldItems, oldHabits, oldLog] = [items(), habits(), gh.json<HabitLog>('habits/log.json')]
    await j.deleteTodo({ todo: 'tA', ok: okIn(await j.deleteTodo({ todo: 'tA' })) })
    await j.deleteHabit({ habit: 'hA', ok: okIn(await j.deleteHabit({ habit: 'hA' })) })
    // the older device: last synced with both there, then edited them offline (a newer "updated")
    const edited = <T extends { id: string }>(l: T[]) => l.map((x) => ({ ...x, updated: '2026-12-30T00:00:00.000Z' }))
    const todos = mergeItems(edited(oldItems), items(), oldItems.map((t) => t.id))
    const kept = mergeItems(edited(oldHabits), habits(), oldHabits.map((h) => h.id))
    expect(todos.map((t) => t.id)).toEqual(['tB'])
    expect(kept.map((h) => h.id)).toEqual(['hB'])
    // the ticks were left alone, so putting the habit back brings them with it
    expect(mergeLog(oldLog, gh.json<HabitLog>('habits/log.json'), logKeys(oldLog))).toEqual({ '2026-11-23': ['hA'] })
    // put back from the history: a device that already dropped them takes them again
    expect(mergeItems(todos, oldItems, todos.map((t) => t.id)).map((t) => t.id).sort()).toEqual(['tA', 'tB'])
    expect(mergeItems(kept, oldHabits, kept.map((h) => h.id)).map((h) => h.id).sort()).toEqual(['hA', 'hB'])
  })
})
