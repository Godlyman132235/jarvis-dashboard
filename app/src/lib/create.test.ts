import { describe, expect, it } from 'vitest'
import { createTodo, getState, type NewTask } from './store'

const base: NewTask = { title: '', desc: '', due: null, dueTime: null, priority: 4, categories: [], labels: [], repeat: null }

describe('New task section', () => {
  it('keeps every field set in the form', () => {
    const t = createTodo({ ...base, title: 'Essay draft', desc: 'Intro + 2 body paragraphs', due: '2026-11-27', dueTime: '17:00', priority: 1, categories: ['School'], labels: ['exam'], repeat: 'every week' })!
    expect(t).toMatchObject({ title: 'Essay draft', desc: 'Intro + 2 body paragraphs', due: '2026-11-27', dueTime: '17:00', priority: 1, categories: ['School'], labels: ['exam'], repeat: 'every week', done: false })
    expect(getState().todos.some((x) => x.id === t.id)).toBe(true)
  })
  it('title shortcuts fill only the fields left empty; the form wins', () => {
    const t = createTodo({ ...base, title: 'Pads p2 #MuayThai 2027-01-05', priority: 3, categories: ['Personal'] })!
    expect(t.title).toBe('Pads 2027-01-05')
    expect(t.priority).toBe(3)
    expect(t.categories).toEqual(['Personal', 'Muay Thai'])
  })
  it('refuses a task with no name', () => {
    expect(createTodo({ ...base, title: '   ' })).toBeNull()
    expect(createTodo({ ...base, title: 'p1' })).toBeNull()
  })
})
