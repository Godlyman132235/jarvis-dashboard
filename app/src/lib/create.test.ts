import { describe, expect, it } from 'vitest'
import { addHabit, createTodo, getState, updateAlertSettings, type NewTask } from './store'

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

describe('reminders on new tasks and habits', () => {
  it('leaves remind out when untouched, writes null for No, keeps the form value over the title', () => {
    expect('remind' in createTodo({ ...base, title: 'Plain', due: '2099-01-01' })!).toBe(false)
    expect(createTodo({ ...base, title: 'Nope', due: '2099-01-01', remind: null })!.remind).toBeNull()
    expect(createTodo({ ...base, title: 'Form wins remind 5pm', due: '2099-01-01', remind: { time: '20:00', every: 30 } })!.remind).toEqual({ time: '20:00', every: 30 })
  })
  it('takes "remind 5pm" from the title; a reminder time with no day means today', () => {
    const t = createTodo({ ...base, title: 'Pay rent remind 5pm' })!
    expect(t).toMatchObject({ title: 'Pay rent', dueTime: null, remind: { time: '17:00' } })
    expect(t.due).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(createTodo({ ...base, title: 'Dentist', due: '2099-01-01', dueTime: '15:00', remind: { before: 60 } })!).toMatchObject({ due: '2099-01-01', remind: { before: 60 } })
  })
  it('a new habit takes the Settings default time unless it is given its own', () => {
    addHabit('Default one', [1])
    expect(getState().habits.find((h) => h.name === 'Default one')).toMatchObject({ remindAt: '18:00' })
    updateAlertSettings({ habitTime: '19:15' })
    addHabit('Settings one', [1])
    expect(getState().habits.find((h) => h.name === 'Settings one')).toMatchObject({ remindAt: '19:15' })
    addHabit('Own time', [1], { remindAt: '17:00', remindEvery: 30 })
    expect(getState().habits.find((h) => h.name === 'Own time')).toMatchObject({ remindAt: '17:00', remindEvery: 30 })
    addHabit('No ping', [1], { remindAt: null, remindEvery: 15 })
    const none = getState().habits.find((h) => h.name === 'No ping')!
    expect(none.remindAt).toBeNull()
    expect('remindEvery' in none).toBe(false)
  })
})
