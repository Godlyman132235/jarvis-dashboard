import { describe, expect, it } from 'vitest'
import {
  applyTemplate,
  currentBlock,
  expandRepeats,
  findFreeTime,
  hoursByCategory,
  iso,
  ms,
  planInFreeTime,
  routineAt,
  routineBlocks,
  ruleFromKind,
  startOfWeek,
  weekToTemplate,
  type Block,
} from './schedule'

const at = (date: string, hm: string) => ms(iso(date, hm))
const kind = (t: number) => routineAt(t)?.id.split('-')[1] ?? null
let n = 0
const id = () => `b${++n}`
const S = '2026-11-25T00:00:00.000Z'
const blk = (p: Partial<Block>): Block => ({ id: id(), title: 'x', category: 'Study', start: '', end: '', source: 'app', updated: S, ...p })

describe('routine boundaries (00-core B1.5)', () => {
  // 2026-11-24 Tue, 11-26 Thu, 11-27 Fri, 11-28 Sat; 2027-02-02 Tue (school starts)
  it('sleep starts at 22:00, not 21:59, and ends at 07:45', () => {
    expect(kind(at('2026-11-24', '21:59'))).toBe(null)
    expect(kind(at('2026-11-24', '22:00'))).toBe('sleep')
    expect(kind(at('2026-11-25', '07:44'))).toBe('sleep')
    expect(kind(at('2026-11-25', '07:45'))).toBe(null)
  })
  it('Friday sleep starts at 20:00', () => {
    expect(kind(at('2026-11-27', '19:59'))).toBe(null)
    expect(kind(at('2026-11-27', '20:00'))).toBe('sleep')
  })
  it('Saturday work starts 04:00 (Friday night sleep ends there) and ends 13:00', () => {
    expect(kind(at('2026-11-28', '03:59'))).toBe('sleep')
    expect(kind(at('2026-11-28', '04:00'))).toBe('work')
    expect(kind(at('2026-11-28', '12:59'))).toBe('work')
    expect(kind(at('2026-11-28', '13:00'))).toBe(null)
  })
  it('Muay Thai Mon/Tue/Thu 19:00-21:00 only', () => {
    expect(kind(at('2026-11-24', '19:00'))).toBe('muaythai')
    expect(kind(at('2026-11-25', '19:00'))).toBe(null) // Wed
    expect(kind(at('2026-11-26', '20:59'))).toBe('muaythai')
    expect(kind(at('2026-11-26', '21:00'))).toBe(null)
  })
  it('school 08:20-15:05 only from 2 Feb 2027', () => {
    expect(kind(at('2026-11-24', '09:00'))).toBe(null)
    expect(kind(at('2027-02-02', '08:19'))).toBe(null)
    expect(kind(at('2027-02-02', '08:20'))).toBe('school')
    expect(kind(at('2027-02-02', '15:04'))).toBe('school')
    expect(kind(at('2027-02-02', '15:05'))).toBe(null)
  })
  it('ids are deterministic so two devices never duplicate', () => {
    expect(routineBlocks('2026-11-24', 7).map((b) => b.id)).toEqual(routineBlocks('2026-11-24', 7).map((b) => b.id))
    expect(routineBlocks('2026-11-23', 7)).toHaveLength(7 + 3 + 1) // sleep x7, muay thai x3, work x1
  })
})

describe('weeks, repeats, templates', () => {
  it('weeks start Monday', () => {
    expect(startOfWeek('2026-11-25')).toBe('2026-11-23')
    expect(startOfWeek('2026-11-29')).toBe('2026-11-23') // Sunday
    expect(startOfWeek('2026-11-30')).toBe('2026-11-30')
  })
  it('weekly repeat keeps time and length; every occurrence points at the master', () => {
    const b = blk({ id: 'gym', start: iso('2026-11-25', '17:00'), end: iso('2026-11-25', '18:30'), repeat: ruleFromKind('weekly', '2026-11-25', { type: 'until', date: '2026-12-16' }) })
    const s = expandRepeats([b], iso('2026-11-23', '00:00'), iso('2027-01-31', '00:00'))
    expect(s.map((x) => x.start)).toEqual(['2026-11-25', '2026-12-02', '2026-12-09', '2026-12-16'].map((d) => iso(d, '17:00')))
    expect(new Set(s.map((x) => x.seriesId))).toEqual(new Set(['gym']))
    expect(s[3]).toMatchObject({ id: 'gym@2026-12-16', end: iso('2026-12-16', '18:30'), recurrenceId: '2026-12-16' })
    expect(s[0].repeat).toBeUndefined()
  })
  it('weekdays repeat skips Sat and Sun', () => {
    const b = blk({ start: iso('2026-11-27', '07:00'), end: iso('2026-11-27', '07:30'), repeat: ruleFromKind('weekdays', '2026-11-27', { type: 'until', date: '2026-12-01' }) })
    expect(expandRepeats([b], iso('2026-11-23', '00:00'), iso('2026-12-31', '00:00')).map((x) => x.start.slice(0, 10))).toEqual(['2026-11-27', '2026-11-30', '2026-12-01'])
  })
  it('save a week as standard and stamp it on another week once', () => {
    const wk = [blk({ start: iso('2026-11-25', '17:00'), end: iso('2026-11-25', '18:00'), title: 'Gym', category: 'Gym' }), ...routineBlocks('2026-11-23', 7)]
    const tpl = weekToTemplate(wk, '2026-11-23', id, S)
    expect(tpl).toEqual([expect.objectContaining({ title: 'Gym', day: 3, start: '17:00', end: '18:00' })])
    const applied = applyTemplate(tpl, '2026-11-30', [], id, S)
    expect(applied[0].start).toBe(iso('2026-12-02', '17:00'))
    expect(applyTemplate(tpl, '2026-11-30', applied, id, S)).toEqual([])
  })
})

describe('hours and free time', () => {
  it('overlapping blocks of one category count once', () => {
    const b = [
      blk({ category: 'School', start: iso('2027-02-02', '08:20'), end: iso('2027-02-02', '15:05') }),
      blk({ category: 'School', start: iso('2027-02-02', '09:00'), end: iso('2027-02-02', '10:00') }),
      blk({ category: 'Study', start: iso('2027-02-02', '16:00'), end: iso('2027-02-02', '17:30') }),
    ]
    expect(hoursByCategory(b, iso('2027-02-01', '00:00'), iso('2027-02-08', '00:00'))).toEqual([
      { category: 'School', hours: 6.75 },
      { category: 'Study', hours: 1.5 },
    ])
  })
  it('blocks are clipped to the week edges', () => {
    const b = [blk({ category: 'Rest', start: iso('2026-11-29', '22:00'), end: iso('2026-11-30', '07:45') })]
    expect(hoursByCategory(b, iso('2026-11-23', '00:00'), iso('2026-11-30', '00:00'))).toEqual([{ category: 'Rest', hours: 2 }])
  })
  it('free time skips every block and the night', () => {
    const blocks = [...routineBlocks('2026-11-24', 3), blk({ start: iso('2026-11-26', '16:00'), end: iso('2026-11-26', '17:00') })]
    const free = findFreeTime(blocks, iso('2026-11-26', '00:00'), iso('2026-11-27', '00:00'))
    expect(free.map((f) => [f.start.slice(11, 16), f.end.slice(11, 16)])).toEqual([
      ['07:45', '16:00'],
      ['17:00', '19:00'],
      ['21:00', '22:00'],
    ])
  })
  it('"fit 3 hours of economics before Thursday" lands only in free time', () => {
    const blocks = [...routineBlocks('2026-11-24', 4), blk({ start: iso('2026-11-25', '08:00'), end: iso('2026-11-25', '15:00') })]
    const free = findFreeTime(blocks, iso('2026-11-25', '07:00'), iso('2026-11-26', '00:00'))
    const plan = planInFreeTime(free, 180)
    expect(plan.reduce((t, p) => t + p.minutes, 0)).toBe(180)
    for (const p of plan) for (const b of blocks) expect(ms(p.start) < ms(b.end) && ms(p.end) > ms(b.start)).toBe(false)
  })
  it('current block prefers a real block over routine', () => {
    const real = blk({ title: 'Study', start: iso('2026-11-24', '22:00'), end: iso('2026-11-24', '23:00') })
    expect(currentBlock([...routineBlocks('2026-11-24', 1), real], at('2026-11-24', '22:30'))!.title).toBe('Study')
  })
})

describe('hours shown (whole day by default)', () => {
  it('a device on the old 06:00–24:00 default moves to the whole day; a picked range stays', async () => {
    const { migrateSchedHours, DEFAULT_SCHED_HOURS } = await import('./store')
    expect(DEFAULT_SCHED_HOURS).toEqual({ start: '00:00', end: '24:00' })
    expect(migrateSchedHours({ start: '06:00', end: '24:00' })).toEqual({ start: '00:00', end: '24:00' })
    expect(migrateSchedHours(undefined)).toEqual({ start: '00:00', end: '24:00' })
    expect(migrateSchedHours({ start: '07:00', end: '22:00' })).toEqual({ start: '07:00', end: '22:00' })
  })
})
