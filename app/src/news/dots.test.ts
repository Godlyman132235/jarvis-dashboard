// The news bars' shared scale: which of the 21 even places a dot sits on, and how dots stack when they share one.
import { describe, expect, it } from 'vitest'
import { dotColumns, MAX_SLOTS, slotOf, SLOTS, slotsFor } from './core'

describe('slotOf: where a value sits on the 21 places', () => {
  it('the two ends and the middle', () => {
    expect(SLOTS).toBe(21)
    expect(slotOf(-1)).toBe(0)
    expect(slotOf(0)).toBe(10)
    expect(slotOf(1)).toBe(20)
  })
  it('values beyond ±1 clamp to the ends', () => {
    expect(slotOf(2)).toBe(20)
    expect(slotOf(-5)).toBe(0)
  })
  it('rounds to the nearest place: 0.15 goes to 12 with 0.2, 0.14 goes to 11', () => {
    expect(slotOf(0.15)).toBe(12)
    expect(slotOf(0.2)).toBe(12)
    expect(slotOf(0.14)).toBe(11)
  })
  it('is symmetric for every 0.01 step: slotOf(-v) is the mirror of slotOf(v)', () => {
    for (let i = 0; i <= 100; i++) {
      const v = i / 100
      expect(slotOf(-v)).toBe(20 - slotOf(v))
    }
  })
  it('-0 is the middle', () => {
    expect(slotOf(-0)).toBe(10)
  })
})

describe('dotColumns: dots that share a place stand in one column', () => {
  it('empty list gives an empty list', () => {
    expect(dotColumns([])).toEqual([])
  })
  it('five equal values give rows 0 to 4 in one slot', () => {
    const c = dotColumns([0.5, 0.5, 0.5, 0.5, 0.5])
    expect(c.map((x) => x.slot)).toEqual([15, 15, 15, 15, 15])
    expect(c.map((x) => x.row)).toEqual([0, 1, 2, 3, 4])
  })
  it('near values that round to one place share a column', () => {
    // 0.31 and 0.33 both round to place 13
    expect(dotColumns([0.31, 0.33])).toEqual([{ slot: 13, row: 0 }, { slot: 13, row: 1 }])
  })
  it('a dot alone in its place sits on the line (row 0)', () => {
    expect(dotColumns([-1, 0, 1])).toEqual([{ slot: 0, row: 0 }, { slot: 10, row: 0 }, { slot: 20, row: 0 }])
  })
  it('no two dots share the same slot and row, for 60 mixed values', () => {
    const values = Array.from({ length: 60 }, (_, i) => Math.sin(i * 1.7) * (i % 3 === 0 ? 1 : 0.4))
    const seen = new Set<string>()
    for (const { slot, row } of dotColumns(values)) {
      const k = `${slot}:${row}`
      expect(seen.has(k)).toBe(false)
      seen.add(k)
    }
    expect(seen.size).toBe(60)
  })
  it('every column has no gaps: its rows are 0, 1, 2 ... up to its height', () => {
    const values = Array.from({ length: 60 }, (_, i) => Math.cos(i * 0.9) * (i % 4 === 0 ? 1 : 0.6))
    const cols = new Map<number, number[]>()
    for (const { slot, row } of dotColumns(values)) cols.set(slot, [...(cols.get(slot) ?? []), row])
    for (const rows of cols.values()) {
      expect([...rows].sort((a, b) => a - b)).toEqual(rows.map((_, i) => i))
    }
  })
})

describe('slotsFor: as many places as the bar has room for', () => {
  it('21 on a very narrow bar, more on a card, up to 81; always odd so there is a middle', () => {
    expect(slotsFor(0, 7)).toBe(SLOTS)
    expect(slotsFor(250, 7)).toBe(31)
    expect(slotsFor(5000, 7)).toBe(MAX_SLOTS)
    for (let w = 0; w < 1200; w += 7) expect(slotsFor(w, 9) % 2).toBe(1)
  })
  it('neighbouring dots never overlap once there are more than 21 places', () => {
    for (let w = 180; w < 1200; w += 7) {
      const n = slotsFor(w, 7)
      if (n > SLOTS) expect(w / (n - 1)).toBeGreaterThanOrEqual(8)
    }
  })
})
