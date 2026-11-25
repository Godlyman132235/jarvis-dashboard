// What each tool does, as plain functions over the data client (so tests can run them
// against a fake GitHub). Reuses the app's own to-do and habit logic so Jarvis and the
// app agree on dates, repeats and streaks.
import { buildSnapshot, type RequestLite } from '../../jobs/snapshot'
import { DAY_SHORT, todayPerth } from '../../app/src/lib/dates'
import { isDone, streak, toggleLog, type Habit, type HabitLog } from '../../app/src/lib/habits'
import {
  compareTodos,
  DEFAULT_SETTINGS,
  dueInfo,
  firstDue,
  newId,
  nextDue,
  parseQuickAdd,
  parseRepeat,
  tabItems,
  type Priority,
  type Todo,
  type TodoSettings,
} from '../../app/src/lib/todo'
import { cardId, checkCard, renderCard, type Card } from './cards'
import { DataClient, DataError } from './github'
import { validate } from './validate'

const ITEMS = 'todos/items.json'
const SETTINGS = 'todos/settings.json'
const HABITS = 'habits/habits.json'
const LOG = 'habits/log.json'

export interface Request {
  id: string
  text: string
  created: string
  device: string
  status: 'pending' | 'done'
  doneAt?: string | null
  result?: string | null
}

const iso = () => new Date().toISOString()

export class Jarvis {
  constructor(
    private data: DataClient,
    private now: () => Date = () => new Date(),
  ) {}

  private today() {
    return todayPerth(this.now())
  }

  // ---------- reading ----------

  async todos(): Promise<Todo[]> {
    return (await this.data.readJson<Todo[]>(ITEMS)).data ?? []
  }
  async settings(): Promise<TodoSettings> {
    return (await this.data.readJson<TodoSettings>(SETTINGS)).data ?? DEFAULT_SETTINGS
  }
  async habits(): Promise<Habit[]> {
    return (await this.data.readJson<Habit[]>(HABITS)).data ?? []
  }
  async log(): Promise<HabitLog> {
    return (await this.data.readJson<HabitLog>(LOG)).data ?? {}
  }
  async requests(): Promise<Request[]> {
    const names = (await this.data.list('requests')).filter((n) => n.endsWith('.json')).slice(0, 100)
    const out: Request[] = []
    for (const n of names) {
      const r = (await this.data.readJson<Request>(`requests/${n}`)).data
      if (r) out.push(r)
    }
    return out.sort((a, b) => (a.created < b.created ? -1 : 1))
  }

  row(t: Todo): string {
    const today = this.today()
    const bits = [
      dueInfo(t, today).label,
      `P${t.priority}`,
      t.categories.length ? t.categories.map((c) => `#${c}`).join(' ') : '',
      t.labels.map((l) => `@${l}`).join(' '),
      t.repeat ? `repeats ${t.repeat}` : '',
      t.subtasks.length ? `${t.subtasks.filter((s) => s.done).length}/${t.subtasks.length} subtasks` : '',
      t.done ? 'done' : '',
    ].filter(Boolean)
    return `${t.id} | ${t.title} | ${bits.join(', ')}`
  }

  async listTodos(o: { view: 'today' | 'important' | 'all' | 'done'; category?: string; limit: number }): Promise<string> {
    const today = this.today()
    const all = await this.todos()
    let list =
      o.view === 'done'
        ? all.filter((t) => t.done).sort((a, b) => ((b.doneAt ?? '') < (a.doneAt ?? '') ? -1 : 1))
        : tabItems(all, o.view, today, [])
    if (o.category) {
      const c = o.category.toLowerCase()
      list = list.filter((t) => t.categories.some((x) => x.toLowerCase() === c))
    }
    if (!list.length) return `No ${o.view === 'all' ? 'open' : o.view} tasks${o.category ? ` in ${o.category}` : ''}.`
    const shown = list.slice(0, o.limit)
    const head = `${list.length} ${o.view === 'all' ? 'open' : o.view} task${list.length === 1 ? '' : 's'}${o.category ? ` in ${o.category}` : ''} (id | title | details):`
    const more = list.length > shown.length ? `\n…${list.length - shown.length} more. Ask with a higher limit or a category.` : ''
    return `${head}\n${shown.map((t) => this.row(t)).join('\n')}${more}`
  }

  /** Find one task by id or by title (exact, then unique partial match). */
  private find(todos: Todo[], ref: string): Todo {
    const byId = todos.find((t) => t.id === ref)
    if (byId) return byId
    const r = ref.trim().toLowerCase()
    const exact = todos.filter((t) => t.title.toLowerCase() === r)
    const open = (l: Todo[]) => (l.filter((t) => !t.done).length ? l.filter((t) => !t.done) : l)
    if (open(exact).length === 1) return open(exact)[0]
    const partial = open(todos.filter((t) => t.title.toLowerCase().includes(r)))
    if (exact.length === 0 && partial.length === 1) return partial[0]
    const matches = exact.length ? open(exact) : partial
    if (!matches.length) throw new DataError(`No task matches "${ref}". Use list_todos to see ids.`)
    throw new DataError(
      `"${ref}" matches ${matches.length} tasks. Use the id:\n${matches.slice(0, 8).map((t) => this.row(t)).join('\n')}`,
    )
  }

  private async categoryNames(): Promise<string[]> {
    return (await this.settings()).categories.map((c) => c.name)
  }

  private matchCategories(want: string[], valid: string[]): string[] {
    return want.map((w) => {
      const hit = valid.find((v) => v.toLowerCase() === w.trim().toLowerCase().replace(/^#/, ''))
      if (!hit) throw new DataError(`There's no "${w}" category. Pick from: ${valid.join(', ')}. (New ones are made in the app: Settings → To-do.)`)
      return hit
    })
  }

  /** "2026-11-27", "today", "tomorrow", "fri", "12 Dec" -> YYYY-MM-DD */
  private parseDue(text: string): string {
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text
    const q = parseQuickAdd(`x ${text}`, this.today(), [])
    if (!q.due) throw new DataError(`Couldn't read the date "${text}". Use YYYY-MM-DD, today, tomorrow, a weekday or "12 Dec".`)
    return q.due
  }

  private checkRepeat(r: string | null | undefined): string | null {
    if (!r) return null
    const clean = r.trim().toLowerCase()
    if (!parseRepeat(clean)) throw new DataError(`Repeat "${r}" isn't understood. Try "every day", "every mon, thu", "every 2 weeks".`)
    return clean
  }

  // ---------- to-do writes ----------

  async addTodo(i: {
    title: string
    description?: string
    due?: string
    due_time?: string
    priority?: number
    categories?: string[]
    labels?: string[]
    repeat?: string
  }): Promise<string> {
    const valid = await this.categoryNames()
    const categories = this.matchCategories(i.categories ?? [], valid)
    const repeat = this.checkRepeat(i.repeat)
    let due = i.due ? this.parseDue(i.due) : null
    if (repeat && !due) due = firstDue(parseRepeat(repeat)!, this.today())
    if (i.due_time && !due) due = this.today()
    const t: Todo = {
      id: newId('t'),
      title: i.title.trim(),
      desc: i.description?.trim() || null,
      due,
      dueTime: i.due_time ?? null,
      priority: (i.priority ?? 4) as Priority,
      categories,
      labels: [...new Set((i.labels ?? []).map((l) => l.replace(/^@/, '').trim()).filter(Boolean))],
      section: null,
      repeat,
      subtasks: [],
      done: false,
      doneAt: null,
      created: iso(),
      updated: iso(),
    }
    await this.data.update<Todo[]>(ITEMS, [], (cur) => [...cur, t], validate, `jarvis: add "${t.title}"`)
    return `Added: ${this.row(t)}`
  }

  async updateTodo(i: {
    task: string
    title?: string
    description?: string | null
    due?: string | null
    due_time?: string | null
    priority?: number
    categories?: string[]
    labels?: string[]
    repeat?: string | null
    section?: string | null
    add_subtasks?: string[]
  }): Promise<string> {
    const valid = await this.categoryNames()
    const cats = i.categories ? this.matchCategories(i.categories, valid) : undefined
    const repeat = i.repeat === undefined ? undefined : this.checkRepeat(i.repeat)
    const due = i.due === undefined ? undefined : i.due === null ? null : this.parseDue(i.due)
    let changed: Todo | null = null
    await this.data.update<Todo[]>(
      ITEMS,
      [],
      (cur) => {
        const t = this.find(cur, i.task)
        const next: Todo = { ...t, updated: iso() }
        if (i.title !== undefined) next.title = i.title.trim()
        if (i.description !== undefined) next.desc = i.description?.trim() || null
        if (due !== undefined) next.due = due
        if (i.due_time !== undefined) next.dueTime = i.due_time
        if (due === null && i.due_time === undefined) next.dueTime = null // clearing the date clears its time
        if (next.dueTime && !next.due) next.due = this.today()
        if (i.priority !== undefined) next.priority = i.priority as Priority
        if (cats) next.categories = cats
        if (i.labels) next.labels = [...new Set(i.labels.map((l) => l.replace(/^@/, '').trim()).filter(Boolean))]
        if (repeat !== undefined) next.repeat = repeat
        if (next.repeat && !next.due) next.due = firstDue(parseRepeat(next.repeat)!, this.today())
        if (i.section !== undefined) next.section = i.section?.trim() || null
        if (i.add_subtasks?.length)
          next.subtasks = [...next.subtasks, ...i.add_subtasks.filter((s) => s.trim()).map((s) => ({ id: newId('s'), title: s.trim(), done: false }))]
        changed = next
        return cur.map((x) => (x.id === t.id ? next : x))
      },
      validate,
      `jarvis: update task`,
    )
    return `Updated: ${this.row(changed!)}`
  }

  /** Same as ticking in the app: repeating tasks move to their next date. */
  async completeTodo(i: { task: string }): Promise<string> {
    let msg = ''
    await this.data.update<Todo[]>(
      ITEMS,
      [],
      (cur) => {
        const t = this.find(cur, i.task)
        if (t.done) {
          msg = `Already done: ${t.title}.`
          return cur
        }
        const rule = parseRepeat(t.repeat)
        const next: Todo = rule
          ? { ...t, due: nextDue(rule, t.due, this.today()), subtasks: t.subtasks.map((s) => ({ ...s, done: false })), updated: iso() }
          : { ...t, done: true, doneAt: iso(), updated: iso() }
        msg = rule ? `Done for now: ${t.title}. It repeats ${t.repeat}, next ${dueInfo(next, this.today()).label}.` : `Completed: ${t.title}.`
        return cur.map((x) => (x.id === t.id ? next : x))
      },
      validate,
      `jarvis: complete task`,
    )
    return msg
  }

  // ---------- habits ----------

  async addHabit(i: { name: string; days?: (string | number)[]; remind_at?: string }): Promise<string> {
    const days = (i.days?.length ? i.days : ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']).map((d) => {
      if (typeof d === 'number') return d
      const n = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].findIndex((x) => d.trim().toLowerCase().startsWith(x))
      if (n < 0) throw new DataError(`"${d}" isn't a day. Use mon, tue, wed, thu, fri, sat, sun.`)
      return n
    })
    const h: Habit = {
      id: newId('h'),
      name: i.name.trim(),
      days: [...new Set(days)].sort(),
      remindAt: i.remind_at ?? '18:00',
      created: iso(),
      updated: iso(),
    }
    await this.data.update<Habit[]>(
      HABITS,
      [],
      (cur) => {
        if (cur.some((x) => x.name.toLowerCase() === h.name.toLowerCase())) throw new DataError(`There's already a habit called "${h.name}".`)
        return [...cur, h]
      },
      validate,
      `jarvis: add habit "${h.name}"`,
    )
    return `Added habit: ${h.name} (${h.days.map((d) => DAY_SHORT[d]).join(', ')}), reminder ${h.remindAt} [${h.id}]`
  }

  async tickHabit(i: { habit: string; date?: string; untick?: boolean }): Promise<string> {
    const habits = await this.habits()
    const r = i.habit.trim().toLowerCase()
    const h = habits.find((x) => x.id === i.habit) ?? habits.find((x) => x.name.toLowerCase() === r) ?? (() => {
      const p = habits.filter((x) => x.name.toLowerCase().includes(r))
      return p.length === 1 ? p[0] : undefined
    })()
    if (!h) throw new DataError(`No habit matches "${i.habit}". Habits: ${habits.map((x) => x.name).join(', ') || 'none yet'}.`)
    const date = i.date ? this.parseDue(i.date) : this.today()
    if (date > this.today()) throw new DataError("Can't tick a habit for a future day.")
    const log = await this.data.update<HabitLog>(
      LOG,
      {},
      (cur) => (isDone(cur, date, h.id) === !i.untick ? cur : toggleLog(cur, date, h.id)),
      validate,
      `jarvis: ${i.untick ? 'untick' : 'tick'} habit`,
    )
    const n = streak(h, log, this.today())
    return `${i.untick ? 'Unticked' : 'Ticked'} ${h.name} for ${date === this.today() ? 'today' : date}. Streak: ${n} day${n === 1 ? '' : 's'}.`
  }

  // ---------- requests ----------

  async listRequests(i: { status: 'pending' | 'done' | 'all' }): Promise<string> {
    const all = await this.requests()
    const list = i.status === 'all' ? all : all.filter((r) => r.status === i.status)
    if (!list.length) return i.status === 'pending' ? 'No requests waiting.' : `No ${i.status} requests.`
    return [
      `${list.length} ${i.status === 'all' ? '' : `${i.status} `}request${list.length === 1 ? '' : 's'} (id | sent | from | text):`,
      ...list.map(
        (r) =>
          `${r.id} | ${r.created.slice(0, 16).replace('T', ' ')} UTC | ${r.device} | ${r.text}${r.status === 'done' ? ` → done: ${r.result ?? ''}` : ''}`,
      ),
      i.status === 'pending' ? 'Do each one, then call complete_request with a one-line result.' : '',
    ]
      .filter(Boolean)
      .join('\n')
  }

  async completeRequest(i: { id: string; result: string }): Promise<string> {
    if (!/^r[0-9a-z]{6,40}$/.test(i.id)) throw new DataError(`"${i.id}" isn't a request id. Use list_requests.`)
    const path = `requests/${i.id}.json`
    const { data } = await this.data.readJson<Request>(path)
    if (!data) throw new DataError(`Request ${i.id} doesn't exist. Use list_requests.`)
    await this.data.update<Request>(
      path,
      data,
      (cur) => ({ ...cur, status: 'done', doneAt: iso(), result: i.result.trim().slice(0, 500) }),
      validate,
      `jarvis: complete request`,
    )
    return `Marked done: "${data.text}" → ${i.result.trim()}`
  }

  // ---------- cards ----------

  async addCard(c: Card): Promise<string> {
    const problems = checkCard(c)
    if (problems.length) throw new DataError(`Card not saved. Fix: ${problems.join('; ')}.`)
    const now = this.now()
    const id = cardId(now, c.title)
    const created = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Australia/Perth',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).format(now).replace(' ', 'T') + '+08:00'
    await this.data.writeText(`cards/${id}.md`, renderCard(c, id, created), `jarvis: add card ${id}`, true)
    return `Saved card cards/${id}.md (${c.kind} for the ${c.panel} panel). It shows in the app when that panel is built.`
  }

  // ---------- snapshot ----------

  async snapshot(): Promise<string> {
    const [todos, habits, log, requests] = await Promise.all([this.todos(), this.habits(), this.log(), this.requests()])
    return buildSnapshot({ todos, habits, log, requests: requests as RequestLite[] }, this.now())
  }

  /** Keep snapshot.md fresh after a change (best effort: a failure here never fails the change). */
  async refreshSnapshot(): Promise<void> {
    try {
      await this.data.writeText('snapshot.md', await this.snapshot(), 'jarvis: refresh snapshot')
    } catch {
      /* the change itself already succeeded */
    }
  }

  /** For tests and the snapshot. */
  sortedOpen(todos: Todo[]): Todo[] {
    return todos.filter((t) => !t.done).sort((a, b) => compareTodos(a, b, this.today()))
  }
}
