import { useSyncExternalStore } from 'react'
import { todayPerth } from './dates'
import { toggleLog, type Habit, type HabitLog } from './habits'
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
  base: { todos: string[]; habits: string[]; log: string[] }
  lastSync: string | null
  /** true once the one-off Todoist import has been accepted or declined */
  importDone: boolean
  /** bumped on every local data change; sync pushes when it differs from syncedRev */
  rev: number
  syncedRev: number
  requests: Req[]
  /** ids of answered requests whose answer has been seen */
  seen: string[]
}

const KEY = 'jarvis.v1'

function initial(): State {
  return {
    todos: [],
    settings: { ...DEFAULT_SETTINGS, updated: new Date(0).toISOString() },
    habits: [],
    log: {},
    glow: 'default',
    base: { todos: [], habits: [], log: [] },
    lastSync: null,
    importDone: false,
    rev: 0,
    syncedRev: 0,
    requests: [],
    seen: [],
  }
}

function load(): State {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...initial(), ...JSON.parse(raw) }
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
  try {
    localStorage.setItem(KEY, JSON.stringify(state))
  } catch {
    /* storage full: keep running in memory */
  }
  listeners.forEach((l) => l())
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
