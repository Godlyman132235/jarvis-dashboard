import { describe, expect, it } from 'vitest'
import { addDays, weekday } from './dates'
import { describeRepeat, expandRepeats, iso, migrateSeries, ms, occurrenceRef, ruleFromKind, type Block, type RepeatRule } from './schedule'

const S = '2026-11-25T00:00:00.000Z'
const blk = (p: Partial<Block>): Block => ({ id: 'm', title: 'Gym', category: 'Gym', start: iso('2026-11-25', '17:00'), end: iso('2026-11-25', '18:00'), source: 'app', updated: S, ...p })
const rule = (p: Partial<RepeatRule>): RepeatRule => ({ freq: 'weekly', interval: 1, byDay: [3], ends: { type: 'never' }, tz: 'Australia/Perth', ...p })
const dates = (bs: Block[]) => bs.map((b) => b.start.slice(0, 10))
const win = (a: string, z: string) => [iso(a, '00:00'), iso(z, '00:00')] as const

describe('expandRepeats', () => {
  it('ends: never — a weekly block still shows in 2028, at the same Perth time', () => {
    const m = blk({ repeat: rule({}) })
    const out = expandRepeats([m], ...win('2028-03-01', '2028-03-15'))
    expect(dates(out)).toEqual(['2028-03-01', '2028-03-08'])
    expect(out[0].start).toBe('2028-03-01T17:00:00+08:00')
    expect(out[0].end).toBe('2028-03-01T18:00:00+08:00')
    expect(weekday('2028-03-01')).toBe(3)
  })

  it('only the window is expanded (no copies stored)', () => {
    const m = blk({ repeat: rule({ freq: 'daily', byDay: undefined }) })
    expect(expandRepeats([m], ...win('2026-11-30', '2026-12-03'))).toHaveLength(3)
    expect(expandRepeats([m], ...win('2026-11-01', '2026-11-20'))).toHaveLength(0) // before it starts
  })

  it('ends after N times (count includes the first)', () => {
    const m = blk({ repeat: rule({ ends: { type: 'count', n: 3 } }) })
    expect(dates(expandRepeats([m], ...win('2026-11-01', '2027-06-01')))).toEqual(['2026-11-25', '2026-12-02', '2026-12-09'])
  })

  it('ends on a date (inclusive)', () => {
    const m = blk({ repeat: rule({ ends: { type: 'until', date: '2026-12-09' } }) })
    expect(dates(expandRepeats([m], ...win('2026-11-01', '2027-06-01')))).toEqual(['2026-11-25', '2026-12-02', '2026-12-09'])
  })

  it('every 2 weeks, also far from the start (jumping ahead keeps the right weeks)', () => {
    const m = blk({ repeat: rule({ interval: 2 }) })
    expect(dates(expandRepeats([m], ...win('2026-11-23', '2027-01-04')))).toEqual(['2026-11-25', '2026-12-09', '2026-12-23'])
    // far ahead: the same fortnight parity as stepping 14 days at a time
    let d = '2026-11-25'
    const on: string[] = []
    while (d < '2028-03-31') { if (d >= '2028-03-01') on.push(d); d = addDays(d, 14) }
    expect(dates(expandRepeats([m], ...win('2028-03-01', '2028-03-31')))).toEqual(on)
  })

  it('several weekdays, every 2 weeks (Mon + Wed)', () => {
    const m = blk({ start: iso('2026-11-23', '07:00'), end: iso('2026-11-23', '08:00'), repeat: rule({ interval: 2, byDay: [1, 3] }) })
    expect(dates(expandRepeats([m], ...win('2026-11-23', '2026-12-14')))).toEqual(['2026-11-23', '2026-11-25', '2026-12-07', '2026-12-09'])
  })

  it('a Sunday weekday belongs to the week that started the Monday before (weeks start Monday)', () => {
    const m = blk({ start: iso('2026-11-23', '07:00'), end: iso('2026-11-23', '08:00'), repeat: rule({ interval: 2, byDay: [1, 0] }) })
    expect(dates(expandRepeats([m], ...win('2026-11-23', '2026-12-14')))).toEqual(['2026-11-23', '2026-11-29', '2026-12-07', '2026-12-13'])
  })

  it('exdates skip a day; count still counts it (RFC 5545)', () => {
    const m = blk({ repeat: rule({ ends: { type: 'count', n: 3 }, exdates: ['2026-12-02'] }) })
    expect(dates(expandRepeats([m], ...win('2026-11-01', '2027-06-01')))).toEqual(['2026-11-25', '2026-12-09'])
  })

  it('a detached exception replaces its occurrence', () => {
    const m = blk({ repeat: rule({}) })
    const ex = blk({ id: 'x1', title: 'Gym (late)', start: iso('2026-12-02', '19:00'), end: iso('2026-12-02', '20:00'), seriesId: 'm', recurrenceId: '2026-12-02' })
    const out = expandRepeats([m, ex], ...win('2026-11-30', '2026-12-07'))
    expect(out.map((b) => [b.id, b.title, b.start.slice(11, 16)])).toEqual([['x1', 'Gym (late)', '19:00']])
  })

  it('an overnight block that started before the window still shows', () => {
    const m = blk({ start: iso('2026-11-25', '22:00'), end: iso('2026-11-26', '02:00'), repeat: rule({}) })
    expect(expandRepeats([m], iso('2026-12-03', '00:00'), iso('2026-12-03', '06:00')).map((b) => b.id)).toEqual(['m@2026-12-02'])
  })

  it('single blocks pass through only when they touch the window; ids parse back', () => {
    const one = blk({ id: 'one', start: iso('2026-12-01', '09:00'), end: iso('2026-12-01', '10:00') })
    expect(expandRepeats([one], ...win('2026-12-01', '2026-12-02'))).toEqual([one])
    expect(expandRepeats([one], ...win('2026-12-02', '2026-12-03'))).toEqual([])
    expect(occurrenceRef('m@2026-12-02')).toEqual({ masterId: 'm', date: '2026-12-02' })
    expect(occurrenceRef('b123')).toBeNull()
  })

  it('accepts epoch ms (the Phase 7 48-hour window)', () => {
    const m = blk({ repeat: rule({ freq: 'daily', byDay: undefined }) })
    const now = ms(iso('2027-05-01', '12:00'))
    expect(expandRepeats([m], now, now + 48 * 3600_000).map((b) => b.recurrenceId)).toEqual(['2027-05-01', '2027-05-02']) // 17:00 on 3 May is after the window
  })

  it('keeps the wall time in a zone with daylight saving (Perth has none; the rule carries tz)', () => {
    const m = blk({ start: '2027-03-29T09:00:00+11:00', end: '2027-03-29T10:00:00+11:00', repeat: rule({ byDay: [1], tz: 'Australia/Sydney' }) })
    expect(expandRepeats([m], ...win('2027-03-29', '2027-04-13')).map((b) => b.start)).toEqual(['2027-03-29T09:00:00+11:00', '2027-04-05T09:00:00+10:00', '2027-04-12T09:00:00+10:00'])
  })

  it('summary line in plain English', () => {
    expect(describeRepeat(rule({ interval: 2, byDay: [3, 1] }))).toBe('Every 2 weeks on Mon, Wed · forever')
    expect(describeRepeat(ruleFromKind('weekdays', '2026-11-25', { type: 'count', n: 10 }))).toBe('Every weekday (Mon–Fri) · 10 times')
    expect(describeRepeat(ruleFromKind('daily', '2026-11-25', { type: 'until', date: '2027-03-03' }))).toBe('Every day · until 3 Mar 2027')
  })
})

describe('migrateSeries (old copied-out repeats)', () => {
  // what the old expandRepeat wrote: weekly copies sharing seriesId, same stamp
  const old = (n: number, step = 7, from = '2026-11-25') =>
    Array.from({ length: n }, (_, i): Block => {
      const d = addDays(from, i * step)
      return blk({ id: i ? `c${i}` : 'first', start: iso(d, '17:00'), end: iso(d, '18:30'), seriesId: 'sfirst' })
    })

  it('400 weekly copies become 1 master with a rule, and show the same blocks', () => {
    const copies = old(400)
    const out = migrateSeries(copies)
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ id: 'first', seriesId: null, repeat: { freq: 'weekly', interval: 1, byDay: [3], ends: { type: 'until', date: copies[399].start.slice(0, 10) } } })
    const back = expandRepeats(out, copies[0].start, copies[399].end)
    expect(back.map((b) => b.start)).toEqual(copies.map((b) => b.start))
  })

  it('fortnightly, daily and weekdays series fit their rules', () => {
    expect(migrateSeries(old(6, 14))[0].repeat).toMatchObject({ freq: 'weekly', interval: 2, byDay: [3] })
    expect(migrateSeries(old(10, 1))[0].repeat).toMatchObject({ freq: 'daily', interval: 1 })
    const wk = old(12, 1, '2026-11-30').filter((b) => weekday(b.start.slice(0, 10)) % 6 !== 0)
    expect(migrateSeries(wk)).toHaveLength(1)
    expect(migrateSeries(wk)[0].repeat).toMatchObject({ freq: 'weekly', byDay: [1, 2, 3, 4, 5] })
  })

  it('an individually edited copy is kept as a detached exception; a deleted one becomes an exdate', () => {
    const copies = old(8)
    copies[3] = { ...copies[3], title: 'Gym with Sam', updated: '2026-11-26T00:00:00.000Z' } // edited
    copies[5] = { ...copies[5], start: iso(addDays('2026-11-25', 35), '19:00'), end: iso(addDays('2026-11-25', 35), '20:30') } // moved that day
    const withGap = copies.filter((_, i) => i !== 6) // one deleted
    const out = migrateSeries(withGap)
    const master = out.find((b) => b.repeat)!
    expect(master.repeat!.exdates).toEqual([addDays('2026-11-25', 21), addDays('2026-11-25', 35), addDays('2026-11-25', 42)])
    const kept = out.filter((b) => !b.repeat)
    expect(kept.map((b) => [b.title, b.seriesId, b.recurrenceId])).toEqual([
      ['Gym with Sam', 'first', addDays('2026-11-25', 21)],
      ['Gym', 'first', addDays('2026-11-25', 35)],
    ])
    // what shows is exactly what showed before
    const before = withGap.map((b) => b.title + b.start).sort()
    const after = expandRepeats(out, iso('2026-11-01', '00:00'), iso('2027-03-01', '00:00')).map((b) => b.title + b.start).sort()
    expect(after).toEqual(before)
  })

  it('"this and following" edits become a second master', () => {
    const copies = old(10).map((b, i) => (i >= 6 ? { ...b, start: b.start.replace('17:00', '18:00'), end: b.end.replace('18:30', '19:30') } : b))
    const out = migrateSeries(copies)
    expect(out.filter((b) => b.repeat)).toHaveLength(2)
    expect(out).toHaveLength(2)
    const after = expandRepeats(out, iso('2026-11-01', '00:00'), iso('2027-06-01', '00:00')).map((b) => b.start)
    expect(after).toEqual(copies.map((b) => b.start))
  })

  it('is idempotent and leaves new-style data and plain blocks alone', () => {
    const once = migrateSeries([...old(20), blk({ id: 'solo', start: iso('2026-12-01', '09:00'), end: iso('2026-12-01', '10:00') })])
    expect(migrateSeries(once)).toBe(once)
    const fresh = [blk({ repeat: rule({}) }), blk({ id: 'x', seriesId: 'm', recurrenceId: '2026-12-02' })]
    expect(migrateSeries(fresh)).toBe(fresh)
  })

  it('never loses a block: a series that fits no rule is left as it was', () => {
    const odd = [0, 1, 5, 13, 30].map((n, i) => blk({ id: `o${i}`, seriesId: 'sodd', start: iso(addDays('2026-11-25', n), '17:00'), end: iso(addDays('2026-11-25', n), '18:00') }))
    expect(migrateSeries(odd)).toBe(odd)
    const lonely = [blk({ id: 'l1', seriesId: 'sl' })]
    expect(migrateSeries(lonely)).toBe(lonely)
  })

  it('two devices migrating the same data get the same result', () => {
    const a = migrateSeries(old(30))
    const b = migrateSeries([...old(30)].reverse())
    expect(b).toEqual(a)
  })
})
