import { describe, expect, it } from 'vitest'
import { iso } from './schedule'
import {
  addBlock,
  applyStandardWeek,
  deleteBlock,
  getState,
  repeatBlock,
  restoreBlocks,
  saveStandardWeek,
  topUpRoutine,
  updateBlock,
} from './store'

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

  it('moving "this and following" shifts only later blocks in the series; Undo restores', () => {
    const b = addBlock({ title: 'Gym', category: 'Gym', start: iso('2026-11-25', '17:00'), end: iso('2026-11-25', '18:00') })
    expect(repeatBlock(b.id, 'weekly', '2026-12-16')).toBe(3)
    const series = getState().blocks.filter((x) => x.title === 'Gym').sort((a, c) => a.start.localeCompare(c.start))
    const second = series[1]
    const prev = updateBlock(second.id, { start: iso('2026-12-02', '18:00'), end: iso('2026-12-02', '19:00') }, 'following')
    const after = getState().blocks.filter((x) => x.title === 'Gym').sort((a, c) => a.start.localeCompare(c.start))
    expect(after.map((x) => x.start.slice(11, 16))).toEqual(['17:00', '18:00', '18:00', '18:00'])
    restoreBlocks(prev)
    const undone = getState().blocks.filter((x) => x.title === 'Gym').sort((a, c) => a.start.localeCompare(c.start))
    expect(undone.map((x) => x.start.slice(11, 16))).toEqual(['17:00', '17:00', '17:00', '17:00'])
  })

  it('delete "all" removes the whole series', () => {
    const one = getState().blocks.find((x) => x.title === 'Gym')!
    expect(deleteBlock(one.id, 'all')).toHaveLength(4)
    expect(getState().blocks.some((x) => x.title === 'Gym')).toBe(false)
  })

  it('standard week: save then apply to next week, once', () => {
    addBlock({ title: 'Economics', category: 'Study', start: iso('2026-11-24', '16:00'), end: iso('2026-11-24', '17:30') })
    expect(saveStandardWeek('2026-11-23')).toBe(1)
    expect(applyStandardWeek('2026-11-30')).toHaveLength(1)
    expect(applyStandardWeek('2026-11-30')).toHaveLength(0)
    expect(getState().blocks.some((b) => b.title === 'Economics' && b.start === iso('2026-12-01', '16:00'))).toBe(true)
  })
})
