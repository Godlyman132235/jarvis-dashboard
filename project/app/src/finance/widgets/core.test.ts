import { describe, expect, it } from 'vitest'
import samples from '../../../../tests/fixtures/widgets.json'
import {
  addWidget, changeWidget, EMPTY, fileOk, historyOf, lastChange, mergeFile, moveWidget, problem, removeWidget, resizeWidget, undoChange, widgetsOn,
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
