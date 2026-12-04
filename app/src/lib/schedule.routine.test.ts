import { describe, expect, it } from 'vitest'
import { weekday } from './dates'
import {
  applyRoutineEdits,
  blocksForDays,
  iso,
  parseRoutineId,
  ROUTINE_STAMP,
  routineBlocks,
  routineEditFor,
  routineEditFrom,
  type Block,
  type RoutineEdit,
} from './schedule'

// 2026-12-07 is a Monday (Muay Thai 19:00-21:00). 12-04 Fri, 12-08 Tue, 12-10 Thu, 12-14 Mon.
const STAMP = '2026-12-04T03:00:00.000Z'
const edit = (p: Partial<RoutineEdit> = {}): RoutineEdit => ({
  id: 'muaythai-1-2026-12-07',
  kind: 'muaythai',
  weekday: 1,
  from: '2026-12-07',
  startMin: 18 * 60,
  endMin: 20 * 60 + 30,
  updated: STAMP,
  ...p,
})
const hm = (b: Block) => [b.start.slice(0, 16), b.end.slice(0, 16)]
const muay = (blocks: Block[]) => blocks.filter((b) => b.id.startsWith('routine-muaythai-'))

describe('parseRoutineId', () => {
  it('reads the kind and date of a routine id; anything else is null', () => {
    expect(parseRoutineId('routine-muaythai-2026-12-07')).toEqual({ kind: 'muaythai', date: '2026-12-07' })
    expect(parseRoutineId('routine-sleep-2026-12-04')).toEqual({ kind: 'sleep', date: '2026-12-04' })
    expect(parseRoutineId('b12')).toBeNull()
    expect(parseRoutineId('routine-muaythai')).toBeNull()
    expect(parseRoutineId('routine-muaythai-2026-12-7')).toBeNull()
    expect(parseRoutineId('routine-muaythai-2026-12-07@2026-12-14')).toBeNull() // a repeat occurrence, not a routine id
  })
})

describe('routineEditFrom', () => {
  it('Monday Muay Thai dragged to 18:00-20:30 starts that day, in minutes from midnight', () => {
    const e = routineEditFrom('routine-muaythai-2026-12-07', iso('2026-12-07', '18:00'), iso('2026-12-07', '20:30'), STAMP)!
    expect(e).toEqual({ id: 'muaythai-1-2026-12-07', kind: 'muaythai', weekday: 1, from: '2026-12-07', startMin: 1080, endMin: 1230, updated: STAMP })
  })
  it('a night of sleep dragged to 23:00-08:00 ends past midnight (1440 + 480)', () => {
    const e = routineEditFrom('routine-sleep-2026-12-07', iso('2026-12-07', '23:00'), iso('2026-12-08', '08:00'), STAMP)!
    expect(e).toMatchObject({ kind: 'sleep', weekday: 1, from: '2026-12-07', startMin: 23 * 60, endMin: 1440 + 480 })
  })
  it('a non-routine id makes no edit', () => {
    expect(routineEditFrom('b12', iso('2026-12-07', '18:00'), iso('2026-12-07', '20:00'), STAMP)).toBeNull()
  })
})

describe('routineEditFor', () => {
  it('picks the latest edit starting on or before the date, for that kind and weekday only', () => {
    const early = edit({ id: 'a', from: '2026-12-07', startMin: 1000, endMin: 1100 })
    const late = edit({ id: 'b', from: '2026-12-21', startMin: 1100, endMin: 1200 })
    const tue = edit({ id: 'c', weekday: 2, from: '2026-12-08' })
    const sleep = edit({ id: 'd', kind: 'sleep', from: '2026-12-07' })
    const edits = [late, tue, sleep, early] // order must not matter
    expect(routineEditFor(edits, 'muaythai', '2026-12-14')?.id).toBe('a') // before `late` starts
    expect(routineEditFor(edits, 'muaythai', '2026-12-21')?.id).toBe('b') // on the start day
    expect(routineEditFor(edits, 'muaythai', '2027-01-04')?.id).toBe('b')
    expect(routineEditFor(edits, 'muaythai', '2026-11-30')).toBeNull() // before any edit
    expect(routineEditFor(edits, 'muaythai', '2026-12-09')).toBeNull() // Wednesday: no edit for that weekday
    expect(routineEditFor(edits, 'sleep', '2026-12-14')?.id).toBe('d')
  })
})

describe('routineBlocks with edits', () => {
  it('Mondays on/after `from` take the new times and stamp; earlier Mondays and other days keep the defaults', () => {
    const e = edit()
    const plain = routineBlocks('2026-11-30', 15)
    const edited = routineBlocks('2026-11-30', 15, [e])
    expect(edited.map((b) => b.id)).toEqual(plain.map((b) => b.id)) // ids never change

    const mondays = muay(edited).filter((b) => b.id.endsWith('-11-30') || b.id.endsWith('-12-07') || b.id.endsWith('-12-14'))
    expect(mondays.map((b) => [b.id, ...hm(b), b.updated])).toEqual([
      ['routine-muaythai-2026-11-30', '2026-11-30T19:00', '2026-11-30T21:00', ROUTINE_STAMP],
      ['routine-muaythai-2026-12-07', '2026-12-07T18:00', '2026-12-07T20:30', STAMP],
      ['routine-muaythai-2026-12-14', '2026-12-14T18:00', '2026-12-14T20:30', STAMP],
    ])
    expect(edited[0].start).toMatch(/\+08:00$/)

    // Tuesday/Thursday Muay Thai and every other kind are exactly as before
    const untouched = (b: Block) => !(b.id.startsWith('routine-muaythai-') && weekday(parseRoutineId(b.id)!.date) === 1 && parseRoutineId(b.id)!.date >= '2026-12-07')
    expect(edited.filter(untouched)).toEqual(plain.filter(untouched))
    expect(edited.filter(untouched).every((b) => b.updated === ROUTINE_STAMP)).toBe(true)
  })

  it('a sleep edit runs past midnight into the next morning, replacing Friday night\'s 04:00 end too', () => {
    const mon = edit({ id: 'sleep-1', kind: 'sleep', weekday: 1, from: '2026-12-07', startMin: 23 * 60, endMin: 1440 + 8 * 60 })
    const fri = edit({ id: 'sleep-5', kind: 'sleep', weekday: 5, from: '2026-12-04', startMin: 21 * 60, endMin: 1440 + 5 * 60 })
    const out = routineBlocks('2026-12-04', 5, [mon, fri]).filter((b) => b.id.startsWith('routine-sleep-'))
    const byId = Object.fromEntries(out.map((b) => [b.id, hm(b)]))
    expect(byId['routine-sleep-2026-12-04']).toEqual(['2026-12-04T21:00', '2026-12-05T05:00']) // was 20:00 -> 04:00
    expect(byId['routine-sleep-2026-12-07']).toEqual(['2026-12-07T23:00', '2026-12-08T08:00']) // was 22:00 -> 07:45
    expect(byId['routine-sleep-2026-12-05']).toEqual(['2026-12-05T22:00', '2026-12-06T07:45']) // Saturday night untouched
  })
})

describe('blocksForDays with edits', () => {
  it('shows edited routine the app has not saved, and never doubles a saved routine block', () => {
    const e = edit()
    const saved: Block = { ...routineBlocks('2026-12-07', 1).find((b) => b.id === 'routine-muaythai-2026-12-07')!, start: iso('2026-12-07', '17:00'), end: iso('2026-12-07', '18:00'), updated: '2026-12-05T00:00:00.000Z' }
    const out = muay(blocksForDays([saved], '2026-12-07', 8, [e]))
    expect(out.map((b) => [b.id, ...hm(b)])).toEqual([
      ['routine-muaythai-2026-12-07', '2026-12-07T17:00', '2026-12-07T18:00'], // the saved copy wins
      ['routine-muaythai-2026-12-08', '2026-12-08T19:00', '2026-12-08T21:00'], // Tuesday: default
      ['routine-muaythai-2026-12-10', '2026-12-10T19:00', '2026-12-10T21:00'], // Thursday: default
      ['routine-muaythai-2026-12-14', '2026-12-14T18:00', '2026-12-14T20:30'], // next Monday, not saved yet: edited
    ])
  })
})

describe('applyRoutineEdits', () => {
  const stale = () => routineBlocks('2026-12-07', 8) // all stamped ROUTINE_STAMP
  const app = (p: Partial<Block>): Block => ({ id: 'app1', title: 'x', category: 'Study', start: iso('2026-12-14', '19:00'), end: iso('2026-12-14', '20:00'), source: 'app', updated: ROUTINE_STAMP, ...p })

  it('updates older routine blocks, keeps newer ones, ignores everything that is not routine', () => {
    const [monday, ...rest] = muay(stale())
    const nextMonday = rest.find((b) => b.id.endsWith('12-14'))!
    const movedLater: Block = { ...nextMonday, start: iso('2026-12-14', '17:00'), end: iso('2026-12-14', '18:00'), updated: '2026-12-05T00:00:00.000Z' } // changed after the edit
    const sameStamp: Block = { ...monday, id: 'routine-muaythai-2026-12-21', start: iso('2026-12-21', '17:00'), end: iso('2026-12-21', '18:00'), updated: STAMP } // equal stamp: not older
    const notRoutine = app({ id: 'routine-muaythai-2026-12-28', source: 'app' }) // routine-looking id, but the user's own block
    const oddRoutine = app({ id: 'routine-custom', source: 'routine' }) // routine source, id does not parse
    const before = [monday, movedLater, sameStamp, notRoutine, oddRoutine]

    const out = applyRoutineEdits(before, [edit()])

    expect(out).not.toBe(before)
    expect(out[0]).toMatchObject({ id: monday.id, start: iso('2026-12-07', '18:00'), end: iso('2026-12-07', '20:30'), updated: STAMP })
    expect(out[0].title).toBe('Muay Thai') // everything else about the block is kept
    expect(out[1]).toBe(movedLater)
    expect(out[2]).toBe(sameStamp)
    expect(out[3]).toBe(notRoutine)
    expect(out[4]).toBe(oddRoutine)
  })

  it('a block before the edit starts, another kind or another weekday is left alone', () => {
    const blocks = stale().filter((b) => ['routine-muaythai-2026-12-08', 'routine-sleep-2026-12-07', 'routine-work-2026-12-12'].includes(b.id))
    expect(blocks).toHaveLength(3)
    expect(applyRoutineEdits(blocks, [edit()])).toBe(blocks)
    expect(applyRoutineEdits(blocks, [edit({ from: '2026-12-14' })])).toBe(blocks)
  })

  it('returns the very same array when there is nothing to change', () => {
    const blocks = stale()
    expect(applyRoutineEdits(blocks, [])).toBe(blocks)
    const done = applyRoutineEdits(blocks, [edit()])
    expect(done).not.toBe(blocks)
    expect(applyRoutineEdits(done, [edit()])).toBe(done) // applying twice changes nothing the second time
  })
})
