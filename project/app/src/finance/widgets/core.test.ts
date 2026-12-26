import { describe, expect, it } from 'vitest'
import samples from '../../../../tests/fixtures/widgets.json'
import {
  addWidget, changedAgain, changeWidget, EMPTY, fileOk, historyOf, lastChange, mergeFile, moveWidget, problem, removeWidget, resizeWidget, undoChange, widgetsOn,
  type By, type Who, type WidgetFile,
} from './core'

const at = (min: number) => new Date(Date.UTC(2026, 11, 26, 1, min)).toISOString()
const who = (min: number, by: By = 'app', id = `c${min}`): Who => ({ by, now: at(min), id })
const note = (id: string, title = id, ticker: string | null = null) => ({ id, ticker, kind: 'note', title, settings: { text: `text of ${id}` }, size: 'm' as const })
const add = (f: WidgetFile, id: string, min: number, ticker: string | null = null) => addWidget(f, note(id, id, ticker), who(min, 'jarvis'), 0)
const three = add(add(add(EMPTY, 'w-a', 1), 'w-b', 2), 'w-c', 3)
const ids = (f: WidgetFile, t: string | null = null) => widgetsOn(f, t).map((w) => w.id)
const get = (f: WidgetFile, id: string) => f.widgets.find((w) => w.id === id)!

describe('checks agree with the schema', () => {
  it('accepts every good sample and refuses every bad one, saying why', () => {
    for (const g of samples.good) expect(problem(g), JSON.stringify(g)).toBeNull()
    for (const b of samples.bad) expect(problem(b), JSON.stringify(b)).toMatch(/\w+ /)
  })
  it('knows a file it can’t work with', () => {
    expect([EMPTY, {}, three].every(fileOk)).toBe(true)
    expect([[], null, 'x', { v: 2, widgets: [] }, { widgets: {} }, { widgets: [], history: 'x' }].some(fileOk)).toBe(false)
  })
})

describe('add, change, remove, undo', () => {
  it('adds at the end of its own page', () => {
    const f = add(three, 'w-bhp', 4, 'BHP.AX')
    expect(ids(f)).toEqual(['w-a', 'w-b', 'w-c'])
    expect(ids(f, 'BHP.AX')).toEqual(['w-bhp'])
  })
  it('changes only the settings that are named, and undo brings the old ones back', () => {
    const line = addWidget(EMPTY, { id: 'w-l', ticker: null, kind: 'line', title: 'BHP', settings: { symbols: ['BHP.AX'], range: '1Y', show: 'price' }, size: 'm' }, who(1))
    const f = changeWidget(line, 'w-l', { title: 'BHP, five years', settings: { range: '5Y' } }, who(2, 'jarvis'))
    expect(get(f, 'w-l')).toMatchObject({ title: 'BHP, five years', settings: { symbols: ['BHP.AX'], range: '5Y', show: 'price' } })
    expect(get(undoChange(f, 'c2', who(3)), 'w-l')).toMatchObject({ title: 'BHP', settings: { range: '1Y' } })
  })
  it('refuses a change that would break a widget, and an unknown kind', () => {
    expect(() => changeWidget(three, 'w-a', { settings: { html: '<b>x</b>' } }, who(5))).toThrow(/no "html" setting/)
    expect(() => addWidget(EMPTY, { ...note('w-x'), kind: 'heatmap' }, who(1))).toThrow(/no "heatmap" widget/)
  })
  it('removes, and undo puts it back in the same place', () => {
    const f = removeWidget(three, 'w-b', who(5))
    expect(ids(f)).toEqual(['w-a', 'w-c'])
    expect(ids(undoChange(f, 'c5', who(6)))).toEqual(['w-a', 'w-b', 'w-c'])
  })
  it('undoing an add removes it; undoing that undo brings it back', () => {
    const f = undoChange(three, 'c3', who(5))
    expect(ids(f)).toEqual(['w-a', 'w-b'])
    const g = undoChange(f, 'c5', who(6))
    expect(ids(g)).toEqual(['w-a', 'w-b', 'w-c'])
    expect(historyOf(g, null).find((h) => h.change.id === 'c3')!.undone).toBe(false)
  })
  it('undo steps further back each time, and refuses the same change twice', () => {
    let f = resizeWidget(moveWidget(three, 'w-c', 0, who(5)), 'w-c', 'l', who(6))
    f = undoChange(f, lastChange(f)!.id, who(7))
    expect(get(f, 'w-c').size).toBe('m')
    expect(ids(f)[0]).toBe('w-c')
    f = undoChange(f, lastChange(f)!.id, who(8))
    expect(ids(f)).toEqual(['w-a', 'w-b', 'w-c'])
    expect(() => undoChange(f, 'c6', who(9))).toThrow(/already undone/)
  })
  // newest first: [change, undone, waits for a later one]
  const lines = (f: WidgetFile, n: number) => historyOf(f, null).slice(0, n).map((h) => [h.change.id, h.undone, h.waits])
  it('undoing an older resize leaves a later move alone, and undoing again takes back the move only', () => {
    let f = moveWidget(resizeWidget(three, 'w-c', 'l', who(5)), 'w-c', 0, who(6))
    f = undoChange(f, 'c5', who(7))
    expect(get(f, 'w-c').size).toBe('m')
    expect(ids(f)).toEqual(['w-c', 'w-a', 'w-b'])
    expect(lines(f, 3)).toEqual([['c7', false, false], ['c6', false, false], ['c5', true, false]])
    expect(lastChange(f)!.id).toBe('c6')
    f = undoChange(f, 'c6', who(8))
    expect(get(f, 'w-c').size).toBe('m')
    expect(ids(f)).toEqual(['w-a', 'w-b', 'w-c'])
    expect(lastChange(f)!.id).toBe('c3')
  })
  it('undoing an older title leaves a later text alone, the other way round too', () => {
    const f = changeWidget(changeWidget(three, 'w-a', { title: 'New' }, who(5)), 'w-a', { settings: { text: 'rewritten' } }, who(6))
    const g = undoChange(f, 'c5', who(7))
    expect(get(g, 'w-a')).toMatchObject({ title: 'w-a', settings: { text: 'rewritten' } })
    expect(get(undoChange(g, lastChange(g)!.id, who(8)), 'w-a')).toMatchObject({ title: 'w-a', settings: { text: 'text of w-a' } })
    expect(get(undoChange(g, 'c7', who(8)), 'w-a')).toMatchObject({ title: 'New', settings: { text: 'rewritten' } })
  })
  it('settings go back one by one', () => {
    let f = addWidget(EMPTY, { id: 'w-l', ticker: null, kind: 'line', title: 'L', settings: { symbols: ['BHP.AX'], range: '1Y', show: 'percent' }, size: 'm' }, who(1))
    f = changeWidget(f, 'w-l', { settings: { range: '5Y', show: 'percent' } }, who(2))
    expect(f.history.at(-1)!.before).toEqual({ settings: { range: '1Y' } }) // only what really changed
    f = changeWidget(f, 'w-l', { settings: { symbols: ['BHP.AX', 'CBA.AX'] } }, who(3))
    expect(get(undoChange(f, 'c2', who(4)), 'w-l').settings).toEqual({ symbols: ['BHP.AX', 'CBA.AX'], range: '1Y', show: 'percent' })
  })
  it('an undo that would leave settings that don’t go together is refused, and changes nothing', () => {
    let f = addWidget(EMPTY, { id: 'w-l', ticker: null, kind: 'line', title: 'L', settings: { symbols: ['BHP.AX'], range: '1Y', show: 'price' }, size: 'm' }, who(1))
    f = changeWidget(f, 'w-l', { settings: { show: 'percent' } }, who(2))
    f = changeWidget(f, 'w-l', { settings: { symbols: ['BHP.AX', 'CBA.AX'] } }, who(3))
    expect(() => undoChange(f, 'c2', who(4))).toThrow(/Can’t undo that on its own: prices can be drawn for one ticker/)
    expect(get(undoChange(undoChange(f, 'c3', who(4)), 'c2', who(5)), 'w-l').settings).toMatchObject({ symbols: ['BHP.AX'], show: 'price' })
  })
  it('the same field changed twice: the older one waits for the later one, then both go back', () => {
    let f = resizeWidget(resizeWidget(three, 'w-a', 'l', who(5)), 'w-a', 's', who(6))
    expect(changedAgain(f, 'c5')!.id).toBe('c6')
    expect(() => undoChange(f, 'c5', who(7))).toThrow(/Undo the later change first/)
    f = undoChange(f, 'c6', who(7))
    expect(get(f, 'w-a').size).toBe('l')
    f = undoChange(f, 'c5', who(8))
    expect(get(f, 'w-a').size).toBe('m')
    // putting the newer one back now would bring the undone older one along: it waits too
    expect(() => undoChange(f, 'c7', who(9))).toThrow(/Undo the later change first/)
    f = undoChange(undoChange(f, 'c8', who(9)), 'c7', who(10))
    expect(get(f, 'w-a').size).toBe('s')
    expect(lines(f, 2).every(([, undone]) => !undone)).toBe(true)
  })
  it('settings that were missing before are taken away again', () => {
    const raw = (w: object) => mergeFile(EMPTY, { v: 1, widgets: [{ ...get(three, 'w-a'), kind: 'line', ...w }], history: [] } as unknown as WidgetFile)
    const fixed = changeWidget(raw({ settings: { symbols: ['BHP.AX'], show: 'price' } }), 'w-a', { settings: { range: '1Y' } }, who(5))
    expect(fixed.history[0]).toMatchObject({ before: {}, unset: ['settings.range'] })
    // that would break it again, so it is refused; a widget with no settings at all is repaired whole
    expect(() => undoChange(fixed, 'c5', who(6))).toThrow(/Can’t undo that on its own: its range/)
    const whole = changeWidget(raw({ settings: undefined }), 'w-a', { settings: { symbols: ['BHP.AX'], range: '1Y', show: 'price' } }, who(5))
    expect(whole.history[0]).toMatchObject({ before: {}, unset: ['settings'] })
    expect(problem(get(whole, 'w-a'))).toBeNull()
    // a missing size on a damaged record does come off again
    const f = mergeFile(EMPTY, { v: 1, widgets: [{ id: 'w-odd', kind: 'heatmap', title: 'Odd' }], history: [] } as unknown as WidgetFile)
    const back = undoChange(resizeWidget(f, 'w-odd', 'l', who(5)), 'c5', who(6))
    expect('size' in get(back, 'w-odd')).toBe(false)
    expect(get(undoChange(back, 'c6', who(7)), 'w-odd').size).toBe('l')
  })
  it('undone, moved and removed in any order, undoing everything newest first always gives the start', () => {
    let f = three
    f = resizeWidget(f, 'w-b', 'l', who(5))
    f = moveWidget(f, 'w-b', 0, who(6))
    f = changeWidget(f, 'w-b', { title: 'T', settings: { text: 'U' } }, who(7))
    f = undoChange(f, 'c5', who(8))
    f = resizeWidget(f, 'w-b', 's', who(9))
    f = removeWidget(f, 'w-b', who(10))
    for (let i = 11; lastChange(f)!.action !== 'add'; i++) f = undoChange(f, lastChange(f)!.id, who(i))
    expect(ids(f)).toEqual(['w-a', 'w-b', 'w-c'])
    expect(get(f, 'w-b')).toMatchObject({ title: 'w-b', size: 'm', settings: { text: 'text of w-b' } })
  })
  it('1,500 random edits and undos: each field always shows the newest change to it that isn’t undone', () => {
    let seed = 7
    const rnd = (n: number) => Math.floor(((seed = (seed * 48271) % 2147483647) / 2147483647) * n)
    const field = (f: WidgetFile, k: string) => { const w = get(f, 'w-b'); return k === 'text' ? (w.settings as { text: string }).text : w[k] }
    let refused = 0
    let redone = 0
    for (let run = 0; run < 100; run++) {
      let f = three
      const start = Object.fromEntries(['size', 'order', 'title', 'text'].map((k) => [k, field(three, k)]))
      const made: { id: string; to: Record<string, unknown> }[] = []
      for (let i = 0; i < 15; i++) {
        const w = who(5 + i)
        const was = f
        if (rnd(2) || !made.length) {
          const pick = rnd(4)
          f = pick === 0 ? resizeWidget(f, 'w-b', (['s', 'm', 'l'] as const)[rnd(3)], w) : pick === 1 ? moveWidget(f, 'w-b', rnd(3), w)
            : changeWidget(f, 'w-b', pick === 2 ? { title: `t${rnd(4)}` } : { title: `t${rnd(4)}`, settings: { text: `x${rnd(4)}` } }, w)
          if (f === was) continue
          made.push({ id: w.id, to: Object.fromEntries(Object.keys(start).filter((k) => field(f, k) !== field(was, k)).map((k) => [k, field(f, k)])) })
        } else {
          const mine = f.history.filter((x) => x.widget === 'w-b' && x.id !== 'c2')
          const c = mine[rnd(mine.length)]
          try {
            f = undoChange(f, c.id, w)
            if (c.action === 'undo') redone++
          } catch (e) {
            expect((e as Error).message).toMatch(/already undone|later change first/)
            refused++
          }
        }
        for (const k of Object.keys(start)) {
          const on = made.findLast((m) => k in m.to && !historyOf(f, null).find((h) => h.change.id === m.id)!.undone)
          expect(field(f, k), `run ${run}, step ${i}, ${k}`).toBe(on ? on.to[k] : start[k])
        }
      }
    }
    expect(Math.min(refused, redone)).toBeGreaterThan(50) // both really happened
  })
  it('moves by hand to any place; a change to nothing is not a history line', () => {
    expect(ids(moveWidget(three, 'w-a', 1, who(5)))).toEqual(['w-b', 'w-a', 'w-c'])
    expect(ids(moveWidget(three, 'w-a', 9, who(5)))).toEqual(['w-b', 'w-c', 'w-a'])
    expect(ids(moveWidget(three, 'w-c', 0, who(5)))).toEqual(['w-c', 'w-a', 'w-b'])
    expect(moveWidget(three, 'w-a', 0, who(5))).toBe(three)
    expect(resizeWidget(three, 'w-a', 'm', who(5))).toBe(three)
  })
  it('stops at 40 on the pages', () => {
    let f = EMPTY
    for (let i = 0; i < 40; i++) f = addWidget(f, note(`w-${i}`), who(i))
    expect(() => addWidget(f, note('w-40'), who(41))).toThrow(/most/)
    expect(() => addWidget(removeWidget(f, 'w-1', who(42)), note('w-40'), who(43))).not.toThrow()
  })
})

describe('joining two devices', () => {
  const both = (a: WidgetFile, b: WidgetFile) => {
    expect(JSON.stringify(mergeFile(a, b))).toBe(JSON.stringify(mergeFile(b, a))) // same file whoever writes it
    const m = mergeFile(a, b)
    expect(JSON.stringify(mergeFile(m, a))).toBe(JSON.stringify(m)) // and joining again changes nothing
    return m
  }
  it('keeps what each one added', () => expect(ids(both(add(three, 'w-mac', 5), addWidget(three, note('w-phone'), who(6), 0.5)))).toEqual(['w-a', 'w-b', 'w-c', 'w-mac', 'w-phone']))
  it('keeps a move, a resize and a change of the same widget', () => {
    const phone = resizeWidget(moveWidget(three, 'w-a', 2, who(5)), 'w-a', 'l', who(6))
    const mac = changeWidget(three, 'w-a', { title: 'New title' }, who(9, 'jarvis'))
    const m = both(phone, mac)
    expect(ids(m)).toEqual(['w-b', 'w-c', 'w-a'])
    expect(get(m, 'w-a')).toMatchObject({ size: 'l', title: 'New title' })
    expect(m.history).toHaveLength(6)
  })
  it('a widget he removed stays removed when the assistant changed it later on another device', () => {
    const m = both(removeWidget(three, 'w-a', who(5)), changeWidget(three, 'w-a', { title: 'Later' }, who(9, 'jarvis')))
    expect(ids(m)).toEqual(['w-b', 'w-c'])
    expect(get(undoChange(m, 'c5', who(10)), 'w-a')).toMatchObject({ title: 'Later', removed: false })
  })
  it('the same undo pressed on two devices can still be passed and put back', () => {
    const f = resizeWidget(three, 'w-a', 'l', who(5))
    let m = both(undoChange(f, 'c5', who(6, 'app', 'c-mac')), undoChange(f, 'c5', who(7, 'app', 'c-phone')))
    expect(get(m, 'w-a').size).toBe('m')
    expect(lastChange(m)!.id).toBe('c3')
    m = undoChange(undoChange(m, 'c-phone', who(8)), 'c-mac', who(9))
    expect(get(m, 'w-a').size).toBe('l')
    expect(lastChange(m)!.id).toBe('c5')
  })
  it('two devices resize the same widget: undoing both ends at the start', () => {
    let m = both(resizeWidget(three, 'w-a', 'l', who(5, 'app', 'c-mac')), resizeWidget(three, 'w-a', 's', who(6, 'app', 'c-phone')))
    expect(get(m, 'w-a').size).toBe('s')
    for (const i of [7, 8]) m = undoChange(m, lastChange(m)!.id, who(i))
    expect(get(m, 'w-a').size).toBe('m')
    expect(lastChange(m)!.id).toBe('c3')
  })
  it('an undo beats what it undoes even on a device with a slow clock', () => {
    const f = removeWidget(three, 'w-a', who(50))
    expect(ids(both(undoChange(f, 'c50', who(1, 'app', 'c-undo')), f))).toEqual(['w-a', 'w-b', 'w-c'])
  })
})

describe('damaged records', () => {
  const broken = { v: 1, widgets: [...three.widgets, { kind: 'line', title: 'No id' }, 'nonsense', null, { ...get(three, 'w-a'), id: 'w-bad', settings: 5, size: 'huge', order: 'x' }], history: [null, { id: 1 }, ...three.history] } as unknown as WidgetFile
  it('keeps them, shows them last, and gives them the same id on every device', () => {
    const f = mergeFile(EMPTY, broken)
    expect(widgetsOn(f, null)).toHaveLength(7)
    expect(ids(f).slice(0, 3)).toEqual(['w-a', 'w-b', 'w-c'])
    expect(JSON.stringify(mergeFile(f, broken))).toBe(JSON.stringify(f))
    expect(f.history).toHaveLength(3)
  })
  it('can still be removed, moved and put back', () => {
    const f = mergeFile(EMPTY, broken)
    for (const w of widgetsOn(f, null).slice(3)) {
      expect(problem(w)).not.toBeNull()
      const gone = removeWidget(f, w.id, who(20))
      expect(ids(gone)).not.toContain(w.id)
      expect(ids(undoChange(gone, 'c20', who(21)))).toContain(w.id)
    }
  })
})
