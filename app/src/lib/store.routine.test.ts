import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { weekday } from './dates'
import { iso, parseRoutineId, routineEditFrom, type Block, type RoutineEdit } from './schedule'
import { getState, moveRoutine, setState, syncRoutineEdits, topUpRoutine } from './store'

// Friday 4 Dec 2026. Top-up from here makes routine blocks 29 Nov 2026 -> 28 Jan 2027 (Mondays: 11-30, 12-07 ... 01-25).
const TODAY = '2026-12-04'
const T0 = Date.parse('2026-12-04T03:00:00.000Z')

/** Blocks of one routine kind on one weekday, in date order, as [date, start-end HH:MM]. */
const times = (kind: string, wd: number) =>
  getState()
    .blocks.filter((b) => b.source === 'routine' && parseRoutineId(b.id)?.kind === kind && weekday(parseRoutineId(b.id)!.date) === wd)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((b) => [parseRoutineId(b.id)!.date, `${b.start.slice(11, 16)}-${b.end.slice(11, 16)}`] as const)
const mondaysAfter = (date: string) => times('muaythai', 1).filter(([d]) => d >= date)
const mondaysBefore = (date: string) => times('muaythai', 1).filter(([d]) => d < date)
const block = (id: string) => getState().blocks.find((b) => b.id === id)!

const MON = 'routine-muaythai-2026-12-07'
const move = (id: string, startHm: string, endHm: string) => {
  const date = parseRoutineId(id)!.date
  return moveRoutine(id, iso(date, startHm), iso(date, endHm))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T0)
  // the store is one shared object: start every test from a clean schedule
  setState((s) => ({ blocks: [], routineEdits: [], routineUntil: null, base: { ...s.base, blocks: [], routineEdits: [] } }))
  topUpRoutine(TODAY)
})
afterEach(() => {
  vi.useRealTimers()
})

describe('moveRoutine', () => {
  it('moves that Monday Muay Thai and every later Monday one; earlier Mondays and Tue/Thu stay', () => {
    const tueBefore = times('muaythai', 2)
    const thuBefore = times('muaythai', 4)
    const rev = getState().rev
    expect(mondaysAfter('2026-12-07').length).toBeGreaterThan(5)

    const undo = move(MON, '18:00', '20:30')

    expect(undo).toBeTypeOf('function')
    expect(mondaysAfter('2026-12-07').every(([, t]) => t === '18:00-20:30')).toBe(true)
    expect(mondaysBefore('2026-12-07')).toEqual([['2026-11-30', '19:00-21:00']])
    expect(times('muaythai', 2)).toEqual(tueBefore)
    expect(times('muaythai', 4)).toEqual(thuBefore)
    expect(getState().routineEdits).toEqual([routineEditFrom(MON, iso('2026-12-07', '18:00'), iso('2026-12-07', '20:30'), new Date(T0).toISOString())])
    expect(getState().rev).toBeGreaterThan(rev) // queued for sync
    expect(block(MON).updated).toBe(new Date(T0).toISOString())
  })

  it('moving the same block again replaces its edit instead of adding a second', () => {
    move(MON, '18:00', '20:30')
    vi.setSystemTime(T0 + 60_000)
    move(MON, '17:00', '19:00')

    expect(getState().routineEdits).toHaveLength(1)
    expect(getState().routineEdits[0]).toMatchObject({ from: '2026-12-07', startMin: 17 * 60, endMin: 19 * 60 })
    expect(mondaysAfter('2026-12-07').every(([, t]) => t === '17:00-19:00')).toBe(true)
  })

  it('a move on a later Monday keeps the earlier edit; a move on an earlier Monday replaces the later one', () => {
    move(MON, '18:00', '20:30')
    vi.setSystemTime(T0 + 60_000)
    move('routine-muaythai-2026-12-21', '17:00', '19:00')
    expect(getState().routineEdits.map((e) => e.from).sort()).toEqual(['2026-12-07', '2026-12-21'])
    expect(times('muaythai', 1).filter(([d]) => d >= '2026-12-07' && d < '2026-12-21').every(([, t]) => t === '18:00-20:30')).toBe(true)
    expect(mondaysAfter('2026-12-21').every(([, t]) => t === '17:00-19:00')).toBe(true)

    vi.setSystemTime(T0 + 120_000)
    move('routine-muaythai-2026-12-14', '20:00', '22:00') // earlier than the 21st: it now covers everything from the 14th
    expect(getState().routineEdits.map((e) => e.from).sort()).toEqual(['2026-12-07', '2026-12-14'])
    expect(mondaysAfter('2026-12-14').every(([, t]) => t === '20:00-22:00')).toBe(true)
    expect(times('muaythai', 1).find(([d]) => d === '2026-12-07')![1]).toBe('18:00-20:30')
  })

  it('undo puts the old times back and removes the edit', () => {
    const before = times('muaythai', 1)
    const undo = move(MON, '18:00', '20:30')!
    undo()
    expect(times('muaythai', 1)).toEqual(before)
    expect(getState().routineEdits).toEqual([])
    syncRoutineEdits() // and nothing re-applies it
    expect(times('muaythai', 1)).toEqual(before)
  })

  // a re-move of the same block shares the first edit's id: undo must bring the first edit back, not drop both
  it('undoing only the second move of the same block brings the first edit back, freshly stamped', () => {
    move(MON, '18:00', '20:30')
    vi.setSystemTime(T0 + 60_000)
    const undo = move(MON, '17:00', '19:00')!
    expect(getState().routineEdits).toHaveLength(1) // both moves share one edit id
    vi.setSystemTime(T0 + 120_000)
    const undoneAt = new Date(T0 + 120_000).toISOString()

    undo()

    expect(getState().routineEdits).toHaveLength(1)
    expect(getState().routineEdits[0]).toMatchObject({ id: 'muaythai-1-2026-12-07', from: '2026-12-07', startMin: 18 * 60, endMin: 20 * 60 + 30, updated: undoneAt })
    expect(mondaysAfter('2026-12-07').every(([, t]) => t === '18:00-20:30')).toBe(true)
    expect(mondaysBefore('2026-12-07')).toEqual([['2026-11-30', '19:00-21:00']])
    syncRoutineEdits() // the restored edit does not move the blocks anywhere else
    expect(mondaysAfter('2026-12-07').every(([, t]) => t === '18:00-20:30')).toBe(true)
    topUpRoutine('2027-01-04') // weeks made later follow the restored first edit
    expect(block('routine-muaythai-2027-02-01')).toMatchObject({ start: iso('2027-02-01', '18:00'), end: iso('2027-02-01', '20:30') })
  })

  it('does nothing and returns null for a non-routine id or an end that is not after the start', () => {
    const snapshot = getState()
    expect(moveRoutine('b12', iso('2026-12-07', '18:00'), iso('2026-12-07', '20:00'))).toBeNull()
    expect(move(MON, '20:00', '20:00')).toBeNull() // zero length
    expect(move(MON, '20:00', '18:00')).toBeNull() // backwards
    expect(getState()).toBe(snapshot) // state untouched, no sync queued
  })
})

describe('topUpRoutine with edits', () => {
  it('weeks made after an edit use the edited times', () => {
    move(MON, '18:00', '20:30')
    expect(getState().routineUntil).toBe('2027-01-29')
    expect(getState().blocks.some((b) => b.id === 'routine-muaythai-2027-02-01')).toBe(false)

    topUpRoutine('2027-01-04') // a month later: makes the next weeks (up to 1 Mar 2027)

    expect(getState().routineUntil).toBe('2027-03-01')
    const newMondays = times('muaythai', 1).filter(([d]) => d >= '2027-02-01')
    expect(newMondays.map(([d]) => d)).toEqual(['2027-02-01', '2027-02-08', '2027-02-15', '2027-02-22'])
    expect(newMondays.every(([, t]) => t === '18:00-20:30')).toBe(true)
    expect(times('muaythai', 2).find(([d]) => d === '2027-02-02')![1]).toBe('19:00-21:00') // Tuesday still default
    expect(block('routine-muaythai-2027-02-01').updated).toBe(getState().routineEdits[0].updated) // same stamp as saved ones
  })
})

describe('syncRoutineEdits', () => {
  it('brings stale saved routine blocks to an edit that arrived from another device', () => {
    const edit: RoutineEdit = { id: 'muaythai-1-2026-12-14', kind: 'muaythai', weekday: 1, from: '2026-12-14', startMin: 18 * 60, endMin: 20 * 60 + 30, updated: new Date(T0).toISOString() }
    const before = times('muaythai', 1)
    const tueBefore = times('muaythai', 2)
    setState(() => ({ routineEdits: [edit] }), false) // as a sync merge would: the edit arrives, blocks not yet changed

    syncRoutineEdits()

    expect(mondaysBefore('2026-12-14')).toEqual(before.filter(([d]) => d < '2026-12-14'))
    expect(mondaysAfter('2026-12-14').every(([, t]) => t === '18:00-20:30')).toBe(true)
    expect(block('routine-muaythai-2026-12-14').updated).toBe(edit.updated)
    expect(times('muaythai', 2)).toEqual(tueBefore) // other days not touched

    // a second run changes nothing (same blocks array, so no extra save or sync)
    const blocks = getState().blocks
    syncRoutineEdits()
    expect(getState().blocks).toBe(blocks)
  })

  it('leaves a block you changed after the edit alone', () => {
    const edit: RoutineEdit = { id: 'muaythai-1-2026-12-07', kind: 'muaythai', weekday: 1, from: '2026-12-07', startMin: 18 * 60, endMin: 20 * 60 + 30, updated: new Date(T0).toISOString() }
    const mine: Block = { ...block(MON), start: iso('2026-12-07', '16:00'), end: iso('2026-12-07', '17:00'), updated: new Date(T0 + 60_000).toISOString() }
    setState((s) => ({ routineEdits: [edit], blocks: s.blocks.map((b) => (b.id === MON ? mine : b)) }), false)

    syncRoutineEdits()

    expect(block(MON)).toBe(mine)
    expect(block('routine-muaythai-2026-12-14')).toMatchObject({ start: iso('2026-12-14', '18:00'), end: iso('2026-12-14', '20:30') })
  })
})
