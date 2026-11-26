import { useSyncExternalStore } from 'react'
import { todayPerth } from './dates'
import { toggleLog, type Habit, type HabitLog } from './habits'
import {
  applyTemplate as stampTemplate,
  DEFAULT_SCHED_CATEGORIES,
  expandRepeat,
  ms,
  routineBlocks,
  toPerthIso,
  weekToTemplate,
  type Block,
  type Mark,
  type Pin,
  type RepeatKind,
  type SchedCategory,
  type TemplateItem,
} from './schedule'
import { addDays } from './dates'
import type { Lot } from './market'
import type { WatchItem } from './watchlist'
import {
  DEFAULT_SETTINGS,
  firstDue,
  newId,
  nextDue,
  parseQuickAdd,
  parseRepeat,
  type Priority,
  type Todo,
  type TodoSettings,
} from './todo'

export type Glow = 'calm' | 'default' | 'bold'

/** One ask typed into the Ask Jarvis bubble. Stored in jarvis-data as requests/<id>.json. */
export interface Req {
  id: string
  text: string
  created: string
  device: string
  status: 'pending' | 'done'
  doneAt: string | null
  result: string | null
  /** true once the file exists in jarvis-data */
  synced: boolean
}

export interface State {
  todos: Todo[]
  settings: TodoSettings
  habits: Habit[]
  log: HabitLog
  glow: Glow
  /** ids present at the last successful sync (for the three-way merge) */
  base: { todos: string[]; habits: string[]; log: string[]; blocks: string[]; schedCats: string[]; pins: string[]; marks: string[]; template: string[]; lots: string[]; watch: string[] }
  lastSync: string | null
  /** true once the one-off Todoist import has been accepted or declined */
  importDone: boolean
  /** bumped on every local data change; sync pushes when it differs from syncedRev */
  rev: number
  syncedRev: number
  requests: Req[]
  blocks: Block[]
  schedCats: SchedCategory[]
  pins: Pin[]
  marks: Mark[]
  template: TemplateItem[]
  /** routine blocks have been generated up to (not including) this date on this device */
  routineUntil: string | null
  /** ids of answered requests whose answer has been seen */
  seen: string[]
  /** holdings/lots.json */
  lots: Lot[]
  /** watchlist.json */
  watch: WatchItem[]
}

const KEY = 'jarvis.v1'

function initial(): State {
  return {
    todos: [],
    settings: { ...DEFAULT_SETTINGS, updated: new Date(0).toISOString() },
    habits: [],
    log: {},
    glow: 'default',
    base: { todos: [], habits: [], log: [], blocks: [], schedCats: [], pins: [], marks: [], template: [], lots: [], watch: [] },
    lastSync: null,
    importDone: false,
    rev: 0,
    syncedRev: 0,
    requests: [],
    seen: [],
    blocks: [],
    schedCats: DEFAULT_SCHED_CATEGORIES.map((c) => ({ ...c, updated: new Date(0).toISOString() })),
    pins: [],
    marks: [],
    template: [],
    routineUntil: null,
    lots: [],
    watch: [],
  }
}

function load(): State {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const saved = JSON.parse(raw)
      return { ...initial(), ...saved, base: { ...initial().base, ...(saved.base ?? {}) } }
    }
  } catch {
    /* corrupt storage: start fresh rather than crash */
  }
  return initial()
}

let state: State = typeof localStorage === 'undefined' ? initial() : load()
const listeners = new Set<() => void>()

export function getState(): State {
  return state
}

/** Replace state. `data: true` marks a user data change (queued for sync). */
export function setState(fn: (s: State) => Partial<State>, data = true): void {
  const patch = fn(state)
  state = { ...state, ...patch, ...(data ? { rev: state.rev + 1 } : {}) }
  saveState()
  listeners.forEach((l) => l())
}

/** Caches that may be dropped to make room for your own data (they refill from the network). */
const CACHES = ['jarvis.api.v1', 'jarvis.quotes.v1', 'jarvis.news.v1', 'jarvis.summaries.v1', 'jarvis.house.v1']
let warned = false
function saveState() {
  if (typeof localStorage === 'undefined') return
  const text = JSON.stringify(state)
  try {
    localStorage.setItem(KEY, text)
    return
  } catch {
    /* full: drop caches, then try again */
  }
  for (const k of CACHES) localStorage.removeItem(k)
  try {
    localStorage.setItem(KEY, text)
  } catch {
    // still full: keep running in memory and say so once (sync still saves it to jarvis-data)
    if (!warned) {
      warned = true
      window.dispatchEvent(new CustomEvent('jarvis:storage-full'))
    }
  }
}

export function subscribe(l: () => void): () => void {
  listeners.add(l)
  return () => listeners.delete(l)
}

export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => select(state))
}

const now = () => new Date().toISOString()

// ---------- to-do actions ----------

export interface NewTask {
  title: string
  desc: string
  due: string | null
  dueTime: string | null
  priority: Priority
  categories: string[]
  labels: string[]
  repeat: string | null
}

/**
 * Create a task from the New task section (the only place tasks are created).
 * Shortcuts typed in the title ("fri 5pm", "p1", "#School") fill any field left empty.
 */
export function createTodo(input: NewTask): Todo | null {
  const today = todayPerth()
  const q = parseQuickAdd(input.title, today, state.settings.categories.map((c) => c.name))
  if (!q.title) return null
  const repeat = input.repeat ?? q.repeat
  let due = input.due ?? q.due
  if (repeat && !due) {
    const r = parseRepeat(repeat)
    if (r) due = firstDue(r, today)
  }
  const dueTime = input.dueTime ?? q.dueTime
  const labels = [...new Set([...input.labels, ...q.labels])]
  const t: Todo = {
    id: newId('t'),
    title: q.title,
    desc: input.desc.trim() ? input.desc : null,
    due: dueTime && !due ? today : due,
    dueTime,
    priority: input.priority !== 4 ? input.priority : q.priority,
    categories: [...new Set([...input.categories, ...q.categories])],
    labels,
    section: null,
    repeat,
    subtasks: [],
    done: false,
    doneAt: null,
    created: now(),
    updated: now(),
  }
  const newLabels = labels.filter((l) => !state.settings.labels.includes(l))
  setState((s) => ({
    todos: [...s.todos, t],
    ...(newLabels.length ? { settings: { ...s.settings, labels: [...s.settings.labels, ...newLabels], updated: now() } } : {}),
  }))
  return t
}

export function updateTodo(id: string, patch: Partial<Todo>): void {
  setState((s) => ({
    todos: s.todos.map((t) => {
      if (t.id !== id) return t
      const next = { ...t, ...patch, updated: now() }
      // a repeat rule set on a dateless task gets its first date
      if (patch.repeat && !next.due) {
        const r = parseRepeat(patch.repeat)
        if (r) next.due = firstDue(r, todayPerth())
      }
      return next
    }),
  }))
}

/** Tick or untick. Repeating tasks move to their next date instead of closing. Returns the old copy for Undo. */
export function toggleTodo(id: string): Todo | undefined {
  const prev = state.todos.find((t) => t.id === id)
  if (!prev) return
  const rule = !prev.done ? parseRepeat(prev.repeat) : null
  if (rule) {
    updateTodo(id, {
      due: nextDue(rule, prev.due, todayPerth()),
      subtasks: prev.subtasks.map((st) => ({ ...st, done: false })),
    })
  } else {
    updateTodo(id, { done: !prev.done, doneAt: prev.done ? null : now() })
  }
  return prev
}

export function restoreTodo(prev: Todo): void {
  setState((s) => {
    const exists = s.todos.some((t) => t.id === prev.id)
    const copy = { ...prev, updated: now() }
    return { todos: exists ? s.todos.map((t) => (t.id === prev.id ? copy : t)) : [...s.todos, copy] }
  })
}

export function deleteTodo(id: string): Todo | undefined {
  const prev = state.todos.find((t) => t.id === id)
  setState((s) => ({ todos: s.todos.filter((t) => t.id !== id) }))
  return prev
}

export function clearDone(): void {
  setState((s) => ({ todos: s.todos.filter((t) => !t.done) }))
}

// ---------- settings ----------

export function updateSettings(patch: Partial<TodoSettings>): void {
  setState((s) => ({ settings: { ...s.settings, ...patch, updated: now() } }))
}

/** Rename a category everywhere it is used. */
export function renameCategory(from: string, to: string): void {
  const name = to.trim()
  if (!name || state.settings.categories.some((c) => c.name === name)) return
  setState((s) => ({
    settings: {
      ...s.settings,
      categories: s.settings.categories.map((c) => (c.name === from ? { ...c, name } : c)),
      filters: s.settings.filters.map((f) => ({ ...f, categories: f.categories?.map((c) => (c === from ? name : c)) })),
      updated: now(),
    },
    todos: s.todos.map((t) =>
      t.categories.includes(from) ? { ...t, categories: t.categories.map((c) => (c === from ? name : c)), updated: now() } : t,
    ),
  }))
}

export function deleteCategory(name: string): void {
  setState((s) => ({
    settings: { ...s.settings, categories: s.settings.categories.filter((c) => c.name !== name), updated: now() },
    todos: s.todos.map((t) =>
      t.categories.includes(name) ? { ...t, categories: t.categories.filter((c) => c !== name), updated: now() } : t,
    ),
  }))
}

export function deleteLabel(name: string): void {
  setState((s) => ({
    settings: { ...s.settings, labels: s.settings.labels.filter((l) => l !== name), updated: now() },
    todos: s.todos.map((t) => (t.labels.includes(name) ? { ...t, labels: t.labels.filter((l) => l !== name), updated: now() } : t)),
  }))
}

// ---------- habits ----------

export function addHabit(name: string, days: number[]): void {
  const n = name.trim()
  if (!n) return
  const h: Habit = { id: newId('h'), name: n, days: [...days].sort(), remindAt: '18:00', created: now(), updated: now() }
  setState((s) => ({ habits: [...s.habits, h] }))
}

export function updateHabit(id: string, patch: Partial<Habit>): void {
  setState((s) => ({ habits: s.habits.map((h) => (h.id === id ? { ...h, ...patch, updated: now() } : h)) }))
}

export function deleteHabit(id: string): void {
  setState((s) => ({
    habits: s.habits.filter((h) => h.id !== id),
    log: Object.fromEntries(
      Object.entries(s.log)
        .map(([d, ids]) => [d, ids.filter((x) => x !== id)] as const)
        .filter(([, ids]) => ids.length),
    ),
  }))
}

export function toggleHabit(id: string, date = todayPerth()): void {
  setState((s) => ({ log: toggleLog(s.log, date, id) }))
}

// ---------- look ----------

export function setGlow(glow: Glow): void {
  setState(() => ({ glow }), false)
}

// ---------- Todoist one-off import ----------

export function importTodos(items: Todo[]): number {
  const have = new Set(state.todos.map((t) => t.id))
  const fresh = items.filter((t) => !have.has(t.id)).map((t) => ({ ...t, updated: now() }))
  setState((s) => ({ todos: [...s.todos, ...fresh], importDone: true }))
  return fresh.length
}

export function skipImport(): void {
  setState(() => ({ importDone: true }), false)
}

// ---------- Ask Jarvis requests ----------

function deviceName(): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac'
  if (/Android/.test(ua)) return 'Android'
  return 'Browser'
}

export function addRequest(text: string): Req | null {
  const t = text.trim().slice(0, 2000)
  if (!t) return null
  const r: Req = { id: newId('r'), text: t, created: now(), device: deviceName(), status: 'pending', doneAt: null, result: null, synced: false }
  setState((s) => ({ requests: [...s.requests, r] }))
  return r
}

export function markAnswersSeen(): void {
  const done = state.requests.filter((r) => r.status === 'done').map((r) => r.id)
  if (done.every((id) => state.seen.includes(id))) return
  setState(() => ({ seen: done }), false)
}

// ---------- schedule ----------

const blockStamp = () => now()

/** Make routine blocks (sleep, Muay Thai, work, school) up to 8 weeks ahead. Same ids on every device. */
export function topUpRoutine(today: string): void {
  const horizon = addDays(today, 56)
  const weekStart = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7))
  const from = state.routineUntil && state.routineUntil > weekStart ? state.routineUntil : addDays(weekStart, -1)
  if (from >= horizon) return
  const days = Math.round((Date.parse(horizon) - Date.parse(from)) / 86400000)
  const have = new Set(state.blocks.map((b) => b.id))
  const fresh = routineBlocks(from, days).filter((b) => !have.has(b.id) && !state.base.blocks.includes(b.id))
  setState((s) => ({ blocks: [...s.blocks, ...fresh], routineUntil: horizon }))
}

export function addBlock(b: Omit<Block, 'id' | 'updated' | 'source'> & { source?: Block['source'] }): Block {
  const blk: Block = { source: 'app', templateId: null, seriesId: null, color: null, note: null, pins: [], ...b, id: newId('b'), updated: blockStamp() }
  setState((s) => ({ blocks: [...s.blocks, blk] }))
  return blk
}

export type Scope = 'one' | 'following' | 'all'

function inScope(b: Block, target: Block, scope: Scope): boolean {
  if (b.id === target.id) return true
  if (scope === 'one' || !target.seriesId || b.seriesId !== target.seriesId) return false
  return scope === 'all' || ms(b.start) >= ms(target.start)
}

/**
 * Change a block (or its series). Time changes move every block in scope by the same amount;
 * other fields are copied. Returns the old copies for Undo.
 */
export function updateBlock(id: string, patch: Partial<Block>, scope: Scope = 'one'): Block[] {
  const target = state.blocks.find((b) => b.id === id)
  if (!target) return []
  const dStart = patch.start ? ms(patch.start) - ms(target.start) : 0
  const dEnd = patch.end ? ms(patch.end) - ms(target.end) : 0
  const { start: _s, end: _e, ...rest } = patch
  const prev: Block[] = []
  setState((s) => ({
    blocks: s.blocks.map((b) => {
      if (!inScope(b, target, scope)) return b
      prev.push(b)
      const start = b.id === id && patch.start ? patch.start : dStart ? toPerthIso(ms(b.start) + dStart) : b.start
      const end = b.id === id && patch.end ? patch.end : dEnd ? toPerthIso(ms(b.end) + dEnd) : b.end
      // a routine block that is edited becomes Sahaj's own, so it no longer looks like the default
      return { ...b, ...rest, start, end, updated: blockStamp() }
    }),
  }))
  return prev
}

export function deleteBlock(id: string, scope: Scope = 'one'): Block[] {
  const target = state.blocks.find((b) => b.id === id)
  if (!target) return []
  const gone = state.blocks.filter((b) => inScope(b, target, scope))
  const ids = new Set(gone.map((b) => b.id))
  setState((s) => ({ blocks: s.blocks.filter((b) => !ids.has(b.id)) }))
  return gone
}

/** Undo: put back old copies (replacing any newer versions with the same id). */
export function restoreBlocks(prev: Block[]): void {
  const byId = new Map(prev.map((b) => [b.id, { ...b, updated: blockStamp() }]))
  setState((s) => ({ blocks: [...s.blocks.filter((b) => !byId.has(b.id)), ...byId.values()] }))
}

/** Turn one block into a repeating series until a date. Returns how many were added. */
export function repeatBlock(id: string, kind: RepeatKind, until: string): number {
  const b = state.blocks.find((x) => x.id === id)
  if (!b) return 0
  const series = expandRepeat(b, kind, until, () => newId('b'), blockStamp())
  setState((s) => ({ blocks: [...s.blocks.filter((x) => x.id !== id), ...series] }))
  return series.length - 1
}

// categories (schedule)
export function upsertSchedCategory(c: SchedCategory, oldName?: string): void {
  const id = c.id ?? c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  setState((s) => ({
    schedCats: s.schedCats.some((x) => x.id === id)
      ? s.schedCats.map((x) => (x.id === id ? { ...c, id, updated: now() } : x))
      : [...s.schedCats, { ...c, id, updated: now() }],
    blocks:
      oldName && oldName !== c.name
        ? s.blocks.map((b) => (b.category === oldName ? { ...b, category: c.name, updated: now() } : b))
        : s.blocks,
  }))
}
export function deleteSchedCategory(id: string): void {
  setState((s) => ({ schedCats: s.schedCats.filter((x) => x.id !== id) }))
}

// pins
export function upsertPin(p: Omit<Pin, 'id' | 'updated'> & { id?: string }): Pin {
  const pin: Pin = { ...p, id: p.id ?? newId('p'), updated: now() }
  setState((s) => ({ pins: s.pins.some((x) => x.id === pin.id) ? s.pins.map((x) => (x.id === pin.id ? pin : x)) : [...s.pins, pin] }))
  return pin
}
export function deletePin(id: string): void {
  setState((s) => ({
    pins: s.pins.filter((p) => p.id !== id),
    marks: s.marks.filter((m) => m.pinId !== id),
    blocks: s.blocks.map((b) => (b.pins?.includes(id) ? { ...b, pins: b.pins.filter((x) => x !== id), updated: now() } : b)),
  }))
}
export function addMark(pinId: string, date: string, time: string | null): Mark {
  const m: Mark = { id: newId('m'), pinId, date, time, updated: now() }
  setState((s) => ({ marks: [...s.marks, m] }))
  return m
}
export function deleteMark(id: string): void {
  setState((s) => ({ marks: s.marks.filter((m) => m.id !== id) }))
}

// standard week
export function saveStandardWeek(weekStart: string): number {
  const items = weekToTemplate(state.blocks, weekStart, () => newId('w'), now())
  setState(() => ({ template: items }))
  return items.length
}
export function applyStandardWeek(weekStart: string): Block[] {
  const fresh = stampTemplate(state.template, weekStart, state.blocks, () => newId('b'), now())
  setState((s) => ({ blocks: [...s.blocks, ...fresh] }))
  return fresh
}

// ---------- holdings (Settings → Holdings) ----------
export function upsertLot(l: Omit<Lot, 'id' | 'updated'> & { id?: string }): Lot {
  const lot: Lot = { ...l, ticker: l.ticker.trim().toUpperCase(), id: l.id ?? newId('l'), updated: now() }
  setState((s) => ({ lots: s.lots.some((x) => x.id === lot.id) ? s.lots.map((x) => (x.id === lot.id ? lot : x)) : [...s.lots, lot] }))
  return lot
}
export function deleteLot(id: string): Lot | undefined {
  const prev = getState().lots.find((l) => l.id === id)
  setState((s) => ({ lots: s.lots.filter((l) => l.id !== id) }))
  return prev
}
export function restoreLot(l: Lot): void {
  setState((s) => ({ lots: [...s.lots.filter((x) => x.id !== l.id), { ...l, updated: now() }] }))
}

// ---------- watchlist ----------
export function upsertWatch(w: Omit<WatchItem, 'updated'>): WatchItem {
  const item: WatchItem = { ...w, updated: now() }
  setState((s) => ({ watch: s.watch.some((x) => x.id === item.id) ? s.watch.map((x) => (x.id === item.id ? item : x)) : [...s.watch, item] }))
  return item
}
export function deleteWatch(id: string): void {
  setState((s) => ({ watch: s.watch.filter((w) => w.id !== id) }))
}
/** Add research rows that are not there yet (same id = already there; Sahaj's edits win). */
export function addWatchRows(rows: Omit<WatchItem, 'updated'>[]): number {
  const have = new Set(getState().watch.map((w) => w.id))
  const add = rows.filter((r) => !have.has(r.id)).map((r) => ({ ...r, updated: now() }))
  if (add.length) setState((s) => ({ watch: [...s.watch, ...add] }))
  return add.length
}
