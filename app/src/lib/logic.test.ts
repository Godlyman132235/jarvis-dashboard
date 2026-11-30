import { describe, expect, it } from 'vitest'
import { createdDay, streak, weekCells, type Habit } from './habits'
import { mergeItems, mergeLog } from './merge'
import { compareTodos, dueInfo, nextDue, parseQuickAdd, parseRepeat, tabItems, type Todo } from './todo'

const TODAY = '2026-11-24' // a Tuesday
const CATS = ['School', 'AI', 'Finance', 'Muay Thai', 'Personal', 'Other']

const T = (p: Partial<Todo>): Todo => ({
  id: p.id ?? Math.random().toString(36),
  title: 'x',
  desc: null,
  due: null,
  dueTime: null,
  priority: 4,
  categories: [],
  labels: [],
  section: null,
  repeat: null,
  subtasks: [],
  done: false,
  doneAt: null,
  created: '2026-11-01T00:00:00Z',
  updated: '2026-11-01T00:00:00Z',
  ...p,
})

describe('due labels', () => {
  it('a P1 task due Friday reads "due Fri"', () => {
    expect(dueInfo({ due: '2026-11-27', dueTime: null }, TODAY).label).toBe('due Fri')
  })
  it('today with time, tomorrow, overdue, far off', () => {
    expect(dueInfo({ due: TODAY, dueTime: '16:00' }, TODAY).label).toBe('Today 4pm')
    expect(dueInfo({ due: '2026-11-25', dueTime: null }, TODAY).label).toBe('Tomorrow')
    expect(dueInfo({ due: '2026-11-22', dueTime: null }, TODAY)).toEqual({ label: 'Overdue 2d', tone: 'overdue' })
    expect(dueInfo({ due: '2026-12-12', dueTime: null }, TODAY).label).toBe('due 12 Dec')
  })
})

describe('tabs and sorting', () => {
  const list = [
    T({ id: 'later', due: '2026-12-01', priority: 1 }),
    T({ id: 'none', priority: 1 }),
    T({ id: 'today-pm', due: TODAY, dueTime: '17:00' }),
    T({ id: 'today-am', due: TODAY, dueTime: '08:00' }),
    T({ id: 'overdue', due: '2026-11-20' }),
    T({ id: 'done', due: TODAY, done: true }),
  ]
  it('sorts overdue, today by time, upcoming, then undated', () => {
    const ids = [...list].filter((t) => !t.done).sort((a, b) => compareTodos(a, b, TODAY)).map((t) => t.id)
    expect(ids).toEqual(['overdue', 'today-am', 'today-pm', 'later', 'none'])
  })
  it('Important = every open P1, any date', () => {
    expect(tabItems(list, 'important', TODAY, []).map((t) => t.id)).toEqual(['later', 'none'])
  })
  it('Today = due today + overdue, never done', () => {
    expect(tabItems(list, 'today', TODAY, []).map((t) => t.id)).toEqual(['overdue', 'today-am', 'today-pm'])
  })
  it('saved filter by category and week', () => {
    const l = [T({ id: 'a', categories: ['School'], due: '2026-11-28' }), T({ id: 'b', categories: ['School'], due: '2026-12-28' }), T({ id: 'c', due: TODAY })]
    expect(tabItems(l, 'filter:f', TODAY, [{ id: 'f', name: 'S', categories: ['School'], due: 'week' }]).map((t) => t.id)).toEqual(['a'])
  })
})

describe('repeat rules', () => {
  it('parses the forms we offer', () => {
    expect(parseRepeat('every day')).toEqual({ unit: 'day', n: 1 })
    expect(parseRepeat('every 2 weeks')).toEqual({ unit: 'week', n: 2 })
    expect(parseRepeat('every mon, thu')).toEqual({ unit: 'days-of-week', n: 1, days: [1, 4] })
    expect(parseRepeat('sometimes')).toBeNull()
  })
  it('an overdue daily task comes back tomorrow, not in the past', () => {
    expect(nextDue(parseRepeat('every day')!, '2026-10-26', TODAY)).toBe('2026-11-25')
  })
  it('weekly on Monday moves to next Monday', () => {
    expect(nextDue(parseRepeat('every mon')!, '2026-11-23', TODAY)).toBe('2026-11-30')
  })
  it('monthly clamps to month end', () => {
    expect(nextDue(parseRepeat('every month')!, '2027-01-31', TODAY)).toBe('2027-02-28')
  })
})

describe('quick add', () => {
  it('reads priority, category, label, day and time', () => {
    const q = parseQuickAdd('Essay draft p1 #School @exam fri 5pm', TODAY, CATS)
    expect(q).toMatchObject({ title: 'Essay draft', priority: 1, categories: ['School'], labels: ['exam'], due: '2026-11-27', dueTime: '17:00' })
  })
  it('handles a two-word category with or without the space', () => {
    expect(parseQuickAdd('Wrap hands #Muay Thai', TODAY, CATS)).toMatchObject({ title: 'Wrap hands', categories: ['Muay Thai'] })
    expect(parseQuickAdd('Wrap hands #MuayThai', TODAY, CATS)).toMatchObject({ title: 'Wrap hands', categories: ['Muay Thai'] })
  })
  it('repeat sets a first date', () => {
    const q = parseQuickAdd('Stretch every day', TODAY, CATS)
    expect(q).toMatchObject({ title: 'Stretch', repeat: 'every day', due: TODAY })
    expect(parseQuickAdd('Sparring every mon', TODAY, CATS)).toMatchObject({ title: 'Sparring', repeat: 'every mon', due: '2026-11-30' })
  })
  it('leaves unknown #words and plain numbers in the title', () => {
    expect(parseQuickAdd('Read chapter 5 #nothing', TODAY, CATS)).toMatchObject({ title: 'Read chapter 5 #nothing', due: null })
  })
  it('remind 5pm / 17:30 sets a reminder time, not the due time, and due defaults to today', () => {
    expect(parseQuickAdd('Pay rent remind 5pm', TODAY, CATS)).toEqual({
      title: 'Pay rent', priority: 4, categories: [], labels: [], due: TODAY, dueTime: null, repeat: null, remind: { time: '17:00' },
    })
    expect(parseQuickAdd('Call mum fri remind 17:30', TODAY, CATS)).toMatchObject({ title: 'Call mum', due: '2026-11-27', dueTime: null, remind: { time: '17:30' } })
    expect(parseQuickAdd('Call mum remind at 8 pm p1', TODAY, CATS)).toMatchObject({ title: 'Call mum', priority: 1, dueTime: null, remind: { time: '20:00' } })
  })
  it('remind 1h before follows the due time', () => {
    expect(parseQuickAdd('Dentist tomorrow 3pm remind 1h before', TODAY, CATS)).toMatchObject({
      title: 'Dentist', due: '2026-11-25', dueTime: '15:00', remind: { before: 60 },
    })
    expect(parseQuickAdd('Exam 9am remind 30 min before', TODAY, CATS)).toMatchObject({ title: 'Exam', dueTime: '09:00', remind: { before: 30 } })
    expect(parseQuickAdd('Essay 11pm remind 13h before', TODAY, CATS).remind).toBeUndefined() // over 12 h: the schema and Jarvis refuse it
  })
  it('a remind with a repeat takes the repeat\'s first date; no remind leaves the key out', () => {
    expect(parseQuickAdd('Sparring every mon remind 6pm', TODAY, CATS)).toMatchObject({ due: '2026-11-30', repeat: 'every mon', remind: { time: '18:00' } })
    expect('remind' in parseQuickAdd('Call mum fri 5pm', TODAY, CATS)).toBe(false)
  })
  it('leaves "remind" alone when no time follows', () => {
    expect(parseQuickAdd('Remind mum about 5 things', TODAY, CATS)).toMatchObject({ title: 'Remind mum about 5 things', due: null })
    expect('remind' in parseQuickAdd('Remind mum about 5 things', TODAY, CATS)).toBe(false)
    expect(parseQuickAdd('Fix remind 5', TODAY, CATS)).toMatchObject({ title: 'Fix remind 5', due: null })
  })
  it('tomorrow and dates like 12 Dec', () => {
    expect(parseQuickAdd('Call bank tomorrow', TODAY, CATS).due).toBe('2026-11-25')
    expect(parseQuickAdd('Exam 12 Dec', TODAY, CATS)).toMatchObject({ title: 'Exam', due: '2026-12-12' })
  })
})

describe('habits', () => {
  const h: Habit = { id: 'h', name: 'Stretch', days: [1, 2, 4], remindAt: '18:00', created: '2026-11-01T00:00:00Z' }
  it('counts scheduled days only and an unticked today does not break it', () => {
    // Mon 23, Thu 19, Tue 17 ticked; Wed/Fri-Sun are rest days
    const log = { '2026-11-23': ['h'], '2026-11-19': ['h'], '2026-11-17': ['h'] }
    expect(streak(h, log, TODAY)).toBe(3)
    expect(streak(h, { ...log, [TODAY]: ['h'] }, TODAY)).toBe(4)
  })
  it('a missed scheduled day breaks the streak', () => {
    expect(streak(h, { '2026-11-23': ['h'], '2026-11-17': ['h'] }, TODAY)).toBe(1)
  })
  it('week grid marks done, missed, pending, rest, future', () => {
    const cells = weekCells(h, { '2026-11-23': ['h'] }, TODAY).map((c) => c.cell)
    expect(cells).toEqual(['done', 'pending', 'rest', 'future', 'rest', 'rest', 'rest'])
  })
})

describe('three-way merge', () => {
  const a = (id: string, updated: string) => ({ id, updated })
  it('newest edit wins', () => {
    expect(mergeItems([a('1', '2026-11-24T02')], [a('1', '2026-11-24T01')], ['1'])[0].updated).toBe('2026-11-24T02')
  })
  it('keeps new items from both sides', () => {
    expect(mergeItems([a('L', 'x')], [a('R', 'x')], []).map((x) => x.id).sort()).toEqual(['L', 'R'])
  })
  it('a deletion on either side sticks', () => {
    expect(mergeItems([a('1', 'x')], [], ['1'])).toEqual([])
    expect(mergeItems([], [a('1', 'x')], ['1'])).toEqual([])
  })
  it('habit ticks merge per day', () => {
    expect(mergeLog({ d1: ['a'] }, { d1: ['b'] }, [])).toEqual({ d1: ['a', 'b'] })
    expect(mergeLog({}, { d1: ['b'] }, ['d1|b'])).toEqual({})
  })
})

describe('sweep fixes', () => {
  it('quick add: an earlier bare number does not hide the real time', () => {
    expect(parseQuickAdd('Read chapter 3 fri 5pm', TODAY, CATS)).toMatchObject({ title: 'Read chapter 3', due: '2026-11-27', dueTime: '17:00' })
    expect(parseQuickAdd('Buy 2 apples at 5pm', TODAY, CATS)).toMatchObject({ title: 'Buy 2 apples', dueTime: '17:00' })
  })
  it('quick add: "31 feb" is not a date', () => {
    expect(parseQuickAdd('Pay 31 feb', TODAY, CATS).due).toBeNull()
    expect(parseQuickAdd('Pay 28 feb', TODAY, CATS).due).toBe('2027-02-28')
    expect(parseQuickAdd('Pay 29 feb', TODAY, CATS).due).toBe('2028-02-29') // next leap year
  })
  it('a habit made at 7am Perth counts from that Perth day, not the UTC day before', () => {
    expect(createdDay({ created: '2026-11-23T23:00:00Z' })).toBe('2026-11-24') // 7am Perth, 24 Nov
    expect(createdDay({ created: '2026-11-24' })).toBe('2026-11-24')
  })
})
