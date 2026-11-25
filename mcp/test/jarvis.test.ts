import { beforeEach, describe, expect, it } from 'vitest'
import type { Todo } from '../../app/src/lib/todo'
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
