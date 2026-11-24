import { AnimatePresence } from 'motion/react'
import { Fragment, useEffect, useState } from 'react'
import { todayPerth } from '../lib/dates'
import { clearDone, useStore } from '../lib/store'
import { tabItems, type TabId, type Todo } from '../lib/todo'
import { Habits } from '../habits/Habits'
import { Tabs, ImportBanner } from './parts'
import { Plus } from '../ui/icons'
import { TodoEditor } from './TodoEditor'
import { TodoRow } from './TodoRow'

function useWide() {
  const q = '(min-width: 1024px)'
  const [wide, setWide] = useState(() => matchMedia(q).matches)
  useEffect(() => {
    const m = matchMedia(q)
    const on = () => setWide(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return wide
}

/** Full To-do page: big descriptions, inline edit of everything, filter by category, habits. */
export function TodoPage({ initialTask, onNewTask }: { initialTask: string | null; onNewTask: () => void }) {
  const [tab, setTab] = useState<TabId>('all')
  const [cat, setCat] = useState<string | null>(null)
  const [showDone, setShowDone] = useState(false)
  const [sel, setSel] = useState<string | null>(initialTask)
  const todos = useStore((s) => s.todos)
  const settings = useStore((s) => s.settings)
  const wide = useWide()
  const today = todayPerth()

  let items = tabItems(todos, tab, today, settings.filters)
  if (cat) items = items.filter((t) => t.categories.includes(cat))
  const done = todos.filter((t) => t.done && (!cat || t.categories.includes(cat)))
  const selected = todos.find((t) => t.id === sel) ?? null

  // group by section when looking at one category (Todoist-style sections)
  const groups: [string | null, Todo[]][] = []
  if (cat) {
    const map = new Map<string | null, Todo[]>()
    for (const t of items) map.set(t.section, [...(map.get(t.section) ?? []), t])
    groups.push(...[...map.entries()].sort(([a], [b]) => (a === null ? -1 : b === null ? 1 : a.localeCompare(b))))
  } else groups.push([null, items])

  const editor = (t: Todo) => <TodoEditor todo={t} onClose={() => setSel(null)} />

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <ImportBanner />
        <Tabs tab={tab} setTab={setTab} layoutKey="page" />
        <div className="flex flex-wrap gap-1.5 pt-3" role="group" aria-label="Filter by category">
          {[{ name: 'Every category', color: '' }, ...settings.categories].map((c) => {
            const on = c.color ? cat === c.name : cat === null
            return (
              <button
                key={c.name}
                aria-pressed={on}
                onClick={() => setCat(c.color ? (on ? null : c.name) : null)}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] transition-colors ${
                  on ? 'border-ember/70 bg-ember/10 text-ink' : 'border-rule text-mute hover:text-ink'
                }`}
              >
                {c.color && <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />}
                {c.name}
              </button>
            )
          })}
        </div>
        <div className="flex items-center gap-3 pt-4 pb-2">
          <button className="btn" onClick={onNewTask}>
            <Plus className="text-ember" /> New task
          </button>
          <span className="text-[12px] text-faint">Hover a task and press Edit to change anything about it.</span>
        </div>
        <ul className="m-0 p-0">
          {groups.map(([section, list]) => (
            <Fragment key={section ?? '_'}>
              {cat && section && (
                <li className="list-none border-b border-rule px-3 pt-5 pb-1.5 text-[13px] font-medium text-mute">{section}</li>
              )}
              <AnimatePresence initial={false}>
                {list.map((t) => (
                  <Fragment key={t.id}>
                    <TodoRow todo={t} today={today} big selected={t.id === sel} onEdit={() => setSel(t.id === sel ? null : t.id)} />
                    {!wide && t.id === sel && (
                      <li className="mx-1 my-2 list-none rounded-xl border border-rule bg-slate-2 p-4">{editor(t)}</li>
                    )}
                  </Fragment>
                ))}
              </AnimatePresence>
            </Fragment>
          ))}
          {!items.length && <li className="list-none px-3 py-6 text-mute">Nothing here. Press New task to add one.</li>}
        </ul>

        {done.length > 0 && (
          <div className="mt-6 border-t border-rule pt-3">
            <div className="flex items-center">
              <button className="btn btn-quiet px-2! text-[12.5px]" onClick={() => setShowDone((s) => !s)}>
                {showDone ? 'Hide' : 'Show'} completed <span className="num text-faint">{done.length}</span>
              </button>
              {showDone && (
                <button className="btn btn-quiet ml-auto text-[12.5px]" onClick={clearDone}>
                  Clear completed
                </button>
              )}
            </div>
            {showDone && (
              <ul className="m-0 p-0 opacity-70">
                {done.map((t) => (
                  <TodoRow key={t.id} todo={t} today={today} selected={t.id === sel} onEdit={() => setSel(t.id)} />
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="mt-10 border-t border-rule pt-5">
          <Habits wide />
        </div>
      </div>

      {wide && (
        <aside className="min-w-0">
          <div className="sticky top-0 rounded-xl border border-rule bg-slate-2/80 p-5">
            {selected ? (
              editor(selected)
            ) : (
              <div className="py-10 text-center">
                <p className="subtitle m-0 text-[18px]">Press Edit on a task to change it here.</p>
                <p className="mt-2 text-[13px] text-faint">
                  Name, description, dates, repeat, priority, categories, labels, section and subtasks.
                </p>
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  )
}
