import { describe, expect, it } from 'vitest'
import { expandRepeats, iso, ruleFromKind } from './schedule'
import {
  addBlock,
  applyStandardWeek,
  deleteBlock,
  getState,
  restoreBlocks,
  saveStandardWeek,
  setRepeat,
  topUpRoutine,
  updateBlock,
} from './store'

const shown = (title: string, from = '2026-11-23', to = '2027-01-31') =>
  expandRepeats(getState().blocks, iso(from, '00:00'), iso(to, '00:00')).filter((b) => b.title.startsWith(title))

describe('schedule store', () => {
  it('routine top-up makes 8 weeks once and never twice', () => {
    topUpRoutine('2026-11-25')
    const n = getState().blocks.filter((b) => b.source === 'routine').length
    expect(n).toBeGreaterThan(80)
    topUpRoutine('2026-11-25')
    expect(getState().blocks.filter((b) => b.source === 'routine').length).toBe(n)
  })

  it('a deleted routine block is not regenerated', () => {
    const id = 'routine-muaythai-2026-11-26'
    expect(getState().blocks.some((b) => b.id === id)).toBe(true)
    deleteBlock(id)
    topUpRoutine('2026-11-25')
    expect(getState().blocks.some((b) => b.id === id)).toBe(false)
  })

  it('a repeat is one stored block; moving "this and following" splits the rule; Undo restores', () => {
    const b = addBlock({ title: 'Gym', category: 'Gym', start: iso('2026-11-25', '17:00'), end: iso('2026-11-25', '18:00') })
    setRepeat(b.id, ruleFromKind('weekly', '2026-11-25', { type: 'until', date: '2026-12-16' }))
    expect(getState().blocks.filter((x) => x.title === 'Gym')).toHaveLength(1)
    expect(shown('Gym').map((x) => x.start.slice(0, 10))).toEqual(['2026-11-25', '2026-12-02', '2026-12-09', '2026-12-16'])
    const ch = updateBlock(`${b.id}@2026-12-02`, { start: iso('2026-12-02', '18:00'), end: iso('2026-12-02', '19:00') }, 'following')
    expect(shown('Gym').map((x) => x.start.slice(11, 16))).toEqual(['17:00', '18:00', '18:00', '18:00'])
    expect(getState().blocks.filter((x) => x.title === 'Gym')).toHaveLength(2)
    restoreBlocks(ch)
    expect(shown('Gym').map((x) => x.start.slice(11, 16))).toEqual(['17:00', '17:00', '17:00', '17:00'])
    expect(getState().blocks.filter((x) => x.title === 'Gym')).toHaveLength(1)
  })

  it('"this one" detaches a copy and skips that date on the master', () => {
    const m = getState().blocks.find((x) => x.title === 'Gym')!
    updateBlock(`${m.id}@2026-12-09`, { title: 'Gym with Sam' }, 'one')
    expect(shown('Gym').map((x) => x.title)).toEqual(['Gym', 'Gym', 'Gym with Sam', 'Gym'])
    expect(getState().blocks.find((x) => x.id === m.id)!.repeat!.exdates).toEqual(['2026-12-09'])
    expect(getState().blocks.find((x) => x.title === 'Gym with Sam')).toMatchObject({ seriesId: m.id, recurrenceId: '2026-12-09' })
  })

  it('"all" moves the whole series to another day (rule follows)', () => {
    const m = getState().blocks.find((x) => x.title === 'Gym' && x.repeat)!
    updateBlock(`${m.id}@2026-12-02`, { start: iso('2026-12-03', '17:00'), end: iso('2026-12-03', '18:00') }, 'all')
    const after = shown('Gym')
    expect(after.filter((x) => x.title === 'Gym').map((x) => x.start.slice(0, 10))).toEqual(['2026-11-26', '2026-12-03', '2026-12-17'])
    expect(after.find((x) => x.title === 'Gym with Sam')!.start.slice(0, 10)).toBe('2026-12-09') // its own time stays
  })

  it('delete one / following / all', () => {
    const m = getState().blocks.find((x) => x.title === 'Gym' && x.repeat)!
    deleteBlock(`${m.id}@2026-12-03`, 'one')
    expect(shown('Gym').filter((x) => x.title === 'Gym').map((x) => x.start.slice(0, 10))).toEqual(['2026-11-26', '2026-12-17'])
    deleteBlock(`${m.id}@2026-12-17`, 'following')
    expect(shown('Gym').filter((x) => x.title === 'Gym').map((x) => x.start.slice(0, 10))).toEqual(['2026-11-26'])
    const gone = deleteBlock(`${m.id}@2026-11-26`, 'all')
    expect(gone.prev.map((b) => b.title).sort()).toEqual(['Gym', 'Gym with Sam'])
    expect(getState().blocks.some((x) => x.title.startsWith('Gym'))).toBe(false)
    restoreBlocks(gone)
    expect(getState().blocks.filter((x) => x.title.startsWith('Gym'))).toHaveLength(2)
    deleteBlock(m.id, 'all')
  })

  it('standard week: save then apply to next week, once', () => {
    addBlock({ title: 'Economics', category: 'Study', start: iso('2026-11-24', '16:00'), end: iso('2026-11-24', '17:30') })
    expect(saveStandardWeek('2026-11-23')).toBe(1)
    expect(applyStandardWeek('2026-11-30')).toHaveLength(1)
    expect(applyStandardWeek('2026-11-30')).toHaveLength(0)
    expect(getState().blocks.some((b) => b.title === 'Economics' && b.start === iso('2026-12-01', '16:00'))).toBe(true)
  })
})
