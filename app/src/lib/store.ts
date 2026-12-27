import { useSyncExternalStore } from 'react'
import { todayPerth } from './dates'
import { toggleLog, type Habit, type HabitLog } from './habits'
import {
  applyRoutineEdits,
  applyTemplate as stampTemplate,
  DEFAULT_SCHED_CATEGORIES,
  findOccurrence,
  migrateSeries,
  ms,
  routineBlocks,
  routineEditFrom,
  seriesDelete,
  seriesUpdate,
  weekToTemplate,
  type Scope,
  type Block,
  type Mark,
  type Pin,
  type RepeatRule,
  type RoutineEdit,
  type SchedCategory,
  type TemplateItem,
} from './schedule'
import { addDays } from './dates'
import type { Lot } from './market'
import type { AlertSettings } from './alerts'
import type { Term } from './quiet'
import { DEFAULT_HABIT_TIME } from './reminders'
import type { WatchItem } from './watchlist'
import type { Decision } from '../finance/decisions'
import { NO_LIMITS, type Limits } from '../finance/limits'
import { EMPTY as NO_WIDGETS, type WidgetFile } from '../finance/widgets/core'
import {
  DEFAULT_SETTINGS,
  firstDue,
  newId,
  nextDue,
  parseQuickAdd,
  parseRepeat,
  type Priority,
  type RepeatEvery,
  type Todo,
  type TodoRemind,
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
  base: { todos: string[]; habits: string[]; log: string[]; blocks: string[]; schedCats: string[]; pins: string[]; marks: string[]; template: string[]; lots: string[]; watch: string[]; terms: string[]; routineEdits: string[] }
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
  /** schedule/routine.json: routine times changed by dragging (every week from a date) */
  routineEdits: RoutineEdit[]
  /** Settings → Schedule "Hours shown" (this device only): week grid and Today strip */
  schedHours: SchedHours
  /** ids of answered requests whose answer has been seen */
  seen: string[]
  /** holdings/lots.json */
  lots: Lot[]
  /** watchlist.json */
  watch: WatchItem[]
  /** alerts/settings.json: pause (snooze), reminder lead time, health address of the reminders timer */
  alertSettings: AlertSettings
  /** schedule/terms.json: school term dates */
  terms: Term[]
  /** portfolio/widgets.json: pinned widgets and their history (finance/widgets/) */
  widgets: WidgetFile
  /** portfolio/limits.json: his own limits (finance/limits.ts) */
  limits: Limits
  /** portfolio/decisions.json: the decision journal (finance/decisions.ts) */
  decisions: Decision[]
}

const KEY = 'jarvis.v1'

export interface SchedHours {
  start: string
  end: string
}
/** Whole day by default (Sahaj, 30 Nov 2026: 06:00 start hid the night, e.g. sleep from 10pm). */
export const DEFAULT_SCHED_HOURS: SchedHours = { start: '00:00', end: '24:00' }
/** The old default: a device still on it never chose hours, so it moves to the whole day. */
export function migrateSchedHours(h: SchedHours | undefined): SchedHours {
  return !h || (h.start === '06:00' && h.end === '24:00') ? DEFAULT_SCHED_HOURS : h
}

function initial(): State {
  return {
    todos: [],
    settings: { ...DEFAULT_SETTINGS, updated: new Date(0).toISOString() },
    habits: [],
    log: {},
    glow: 'default',
    base: { todos: [], habits: [], log: [], blocks: [], schedCats: [], pins: [], marks: [], template: [], lots: [], watch: [], terms: [], routineEdits: [] },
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
    routineEdits: [],
    schedHours: DEFAULT_SCHED_HOURS,
    lots: [],
    watch: [],
    alertSettings: { updated: new Date(0).toISOString() },
    terms: [],
    widgets: NO_WIDGETS,
    limits: NO_LIMITS,
    decisions: [],
  }
}

function load(): State {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const saved = JSON.parse(raw)
      const s: State = { ...initial(), ...saved, base: { ...initial().base, ...(saved.base ?? {}) } }
      s.schedHours = migrateSchedHours(s.schedHours)
      // older copied-out repeats become one block with a rule, before any merge or sync
      const blocks = migrateSeries(s.blocks)
      return blocks === s.blocks ? s : { ...s, blocks, rev: s.rev + 1 }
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
export const CACHES = ['jarvis.api.v1', 'jarvis.quotes.v1', 'jarvis.news.v1', 'jarvis.summaries.v1', 'jarvis.scores.v1', 'jarvis.house.v1', 'jarvis.widgets.v1', 'jarvis.investors.v1']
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
  const get = () => select(state)
  return useSyncExternalStore(subscribe, get, get) // the last one: tests render to plain HTML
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
  /** Discord reminder; leave out when the user did not touch it, null = "No" */
  remind?: TodoRemind | null
}

/**
 * Create a task from the New task section (or from a chat's OK button, chat/proposals.ts).
 * Shortcuts typed in the title ("fri 5pm", "p1", "#School") fill any field left empty; `exact` keeps the title as it is.
 */
export function createTodo(input: NewTask, { exact = false } = {}): Todo | null {
  const today = todayPerth()
  const q = parseQuickAdd(exact ? '' : input.title, today, state.settings.categories.map((c) => c.name))
  if (exact) q.title = input.title.trim()
  if (!q.title) return null
  const repeat = input.repeat ?? q.repeat
  let due = input.due ?? q.due
  if (repeat && !due) {
    const r = parseRepeat(repeat)
    if (r) due = firstDue(r, today)
  }
  const dueTime = input.dueTime ?? q.dueTime
  const remind = input.remind !== undefined ? input.remind : q.remind
  // a reminder time or a due time with no day means today
  if (!due && (dueTime || (remind && 'time' in remind))) due = today
  const labels = [...new Set([...input.labels, ...q.labels])]
  const t: Todo = {
    id: newId('t'),
    title: q.title,
    desc: input.desc.trim() ? input.desc : null,
    due,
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
    ...(remind !== undefined ? { remind } : {}),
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

/** `remind` left out = the Settings default time (habitTime, 18:00); remindAt null = no reminder. */
export function addHabit(name: string, days: number[], remind?: { remindAt: string | null; remindEvery?: RepeatEvery | null }): void {
  const n = name.trim()
  if (!n) return
  const remindAt = remind ? remind.remindAt : (state.alertSettings.habitTime ?? DEFAULT_HABIT_TIME)
  const h: Habit = {
    id: newId('h'),
    name: n,
    days: [...days].sort(),
    remindAt,
    ...(remindAt && remind?.remindEvery ? { remindEvery: remind.remindEvery } : {}),
    created: now(),
    updated: now(),
  }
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

// ---------- alerts, reminders and school terms (Settings → Alerts) ----------

/** Change alerts/settings.json. A key set to undefined is removed. */
export function updateAlertSettings(patch: Partial<AlertSettings>): void {
  setState((s) => {
    const next: AlertSettings = { ...s.alertSettings, ...patch, updated: now() }
    for (const k of Object.keys(next) as (keyof AlertSettings)[]) if (next[k] === undefined) delete next[k]
    return { alertSettings: next }
  })
}

/** Pause every ping until `until` (ISO), or resume with null. */
export function setSnooze(until: string | null): void {
  updateAlertSettings({ snoozeUntil: until })
}

export function upsertTerm(t: Omit<Term, 'id' | 'updated'> & { id?: string }): Term {
  const term: Term = { ...t, id: t.id ?? newId('term'), updated: now() }
  setState((s) => ({ terms: s.terms.some((x) => x.id === term.id) ? s.terms.map((x) => (x.id === term.id ? term : x)) : [...s.terms, term] }))
  return term
}

export function deleteTerm(id: string): void {
  setState((s) => ({ terms: s.terms.filter((t) => t.id !== id) }))
}

/** His own limits, in % of everything he holds; null = not set. */
export function setLimits(patch: Partial<Pick<Limits, 'company' | 'us'>>): void {
  setState((s) => ({ limits: { ...s.limits, ...patch, updated: now() } }))
}

/** A new decision (id null), or a change to one: a look back, or removing it (kept, only marked). */
export function saveDecision(id: string | null, patch: Partial<Omit<Decision, 'id' | 'created' | 'updated'>>): void {
  const at = now()
  setState((s) => ({
    decisions: id
      ? s.decisions.map((d) => (d.id === id ? { ...d, ...patch, updated: at > d.updated ? at : new Date(Date.parse(d.updated) + 1).toISOString() } : d))
      : [...s.decisions, { later: '', price: null, ...patch, id: newId('d'), created: at, updated: at } as Decision],
  }))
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

export function deviceName(): string {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent
  if (/iPhone/.test(ua)) return 'iPhone'
  if (/iPad/.test(ua)) return 'iPad'
  if (/Macintosh|Mac OS X/.test(ua)) return 'Mac'
  if (/Android/.test(ua)) return 'Android'
  return 'Browser'
}

/** `id`: a fixed id, so the same ask is filed once however often it is sent (chat/store.ts sendToMac). */
export function addRequest(text: string, id = newId('r')): Req | null {
  const t = text.trim().slice(0, 2000)
  if (!t) return null
  const old = state.requests.find((r) => r.id === id)
  if (old) return old
  const r: Req = { id, text: t, created: now(), device: deviceName(), status: 'pending', doneAt: null, result: null, synced: false }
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
  const fresh = routineBlocks(from, days, state.routineEdits).filter((b) => !have.has(b.id) && !state.base.blocks.includes(b.id))
  setState((s) => ({ blocks: [...s.blocks, ...fresh], routineUntil: horizon }))
}

/** Saved routine blocks follow the routine edits (after a sync brings one from another device). */
export function syncRoutineEdits(): void {
  const next = applyRoutineEdits(state.blocks, state.routineEdits)
  if (next !== state.blocks) setState(() => ({ blocks: next }))
}

/**
 * A routine block was dragged or resized: it changes for every week from that day on
 * (Sahaj, 4 Dec 2026). Returns an undo, or null if `id` isn't a routine block.
 */
export function moveRoutine(id: string, start: string, end: string): (() => void) | null {
  const edit = routineEditFrom(id, start, end, now())
  if (!edit || !(ms(end) > ms(start))) return null
  const prevEdits = state.routineEdits
  const prevBlocks = state.blocks
  // an older change for the same block from this day on is replaced by this one
  const edits = [...prevEdits.filter((e) => !(e.kind === edit.kind && e.weekday === edit.weekday && e.from >= edit.from)), edit]
  const before = new Map(prevBlocks.map((b) => [b.id, b]))
  const blocks = applyRoutineEdits(prevBlocks, edits)
  const changed = blocks.filter((b) => before.get(b.id) !== b).map((b) => before.get(b.id)!)
  setState(() => ({ routineEdits: edits, blocks }))
  // the old edits it replaced (one may share this edit's id) come back with a fresh stamp,
  // so a sync can't bring the undone version back
  const replaced = prevEdits.filter((e) => !edits.includes(e))
  return () => {
    const stamp = now()
    setState((s) => {
      const rest = s.routineEdits.filter((e) => e.id !== edit.id && !replaced.some((r) => r.id === e.id))
      return { routineEdits: [...rest, ...replaced.map((e) => ({ ...e, updated: stamp }))] }
    })
    restoreBlocks(changed)
  }
}

export function addBlock(b: Omit<Block, 'id' | 'updated' | 'source'> & { source?: Block['source'] }): Block {
  const blk: Block = { source: 'app', templateId: null, seriesId: null, color: null, note: null, pins: [], ...b, id: newId('b'), updated: blockStamp() }
  setState((s) => ({ blocks: [...s.blocks, blk] }))
  return blk
}

export type { Scope }

/** What a schedule change did, so Undo can put it back exactly. */
export interface Change {
  /** old copies of every block changed or removed */
  prev: Block[]
  /** ids of blocks this change created */
  added: string[]
}
const NO_CHANGE: Change = { prev: [], added: [] }

/** Undo a change: drop what it made, put back old copies (replacing newer versions). Accepts a plain list too. */
export function restoreBlocks(c: Change | Block[]): void {
  const { prev, added } = Array.isArray(c) ? { prev: c, added: [] as string[] } : c
  const gone = new Set(added)
  const byId = new Map(prev.map((b) => [b.id, { ...b, updated: blockStamp() }]))
  setState((s) => ({ blocks: [...s.blocks.filter((b) => !byId.has(b.id) && !gone.has(b.id)), ...byId.values()] }))
}

/** Apply a set of edits in one step: `put` replaces/creates by id, `del` removes. */
function commit(put: Block[], del: string[] = []): Change {
  const cur = new Map(state.blocks.map((b) => [b.id, b]))
  const prev = [...put.map((b) => cur.get(b.id)), ...del.map((id) => cur.get(id))].filter((b): b is Block => !!b)
  const added = put.filter((b) => !cur.has(b.id)).map((b) => b.id)
  const stamp = blockStamp()
  const puts = new Map(put.map((b) => [b.id, { ...b, updated: stamp }]))
  const dels = new Set(del)
  setState((s) => ({
    blocks: [...s.blocks.filter((b) => !dels.has(b.id)).map((b) => puts.get(b.id) ?? b), ...[...puts.values()].filter((b) => !cur.has(b.id))],
  }))
  return { prev, added }
}

/** Is this (shown) block one occurrence of a repeating series? */
export function isSeriesOccurrence(id: string): boolean {
  return !!findOccurrence(state.blocks, id)
}

/**
 * Change a block. For one occurrence of a repeating series (id "<master>@<date>"):
 * 'one' = skip that date on the master + a detached copy with the change;
 * 'following' = end the old rule the day before + a new master from here;
 * 'all' = change the master (a time change moves the whole series by the same amount).
 * Returns what changed, for Undo.
 */
export function updateBlock(id: string, patch: Partial<Block>, scope: Scope = 'one'): Change {
  const r = seriesUpdate(state.blocks, id, patch, scope, () => newId('b'))
  return r ? commit(r.put, r.del) : NO_CHANGE
}

/**
 * Delete a block. For one occurrence of a series: 'one' skips that date, 'following' ends
 * the rule the day before, 'all' removes the master and its detached copies.
 */
export function deleteBlock(id: string, scope: Scope = 'one'): Change {
  const r = seriesDelete(state.blocks, id, scope)
  return r ? commit(r.put, r.del) : NO_CHANGE
}

/** Set (or clear) the repeat rule on a block. Returns what changed. */
export function setRepeat(id: string, rule: RepeatRule | null): Change {
  const b = state.blocks.find((x) => x.id === id)
  if (!b) return NO_CHANGE
  return commit([{ ...b, repeat: rule, seriesId: rule ? null : b.seriesId, recurrenceId: rule ? null : b.recurrenceId }])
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
  // repeating blocks already repeat, so the standard week leaves them out
  const items = weekToTemplate(state.blocks.filter((b) => !b.repeat), weekStart, () => newId('w'), now())
  setState(() => ({ template: items }))
  return items.length
}
export function applyStandardWeek(weekStart: string): Block[] {
  const fresh = stampTemplate(state.template, weekStart, state.blocks, () => newId('b'), now())
  setState((s) => ({ blocks: [...s.blocks, ...fresh] }))
  return fresh
}

/** Settings → Schedule "Hours shown". Kept on this device (not a data file). */
export function setSchedHours(h: SchedHours): void {
  setState(() => ({ schedHours: h }), false)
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
