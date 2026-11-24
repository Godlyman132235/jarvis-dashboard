import { motion } from 'motion/react'
import { forwardRef, useEffect, useState } from 'react'
import { todayPerth } from '../lib/dates'
import { addTodo, importTodos, skipImport, useStore } from '../lib/store'
import { dueInfo, parseQuickAdd, tabItems, type TabId, type Todo } from '../lib/todo'
import { toast } from '../ui/Toast'

export function Tabs({ tab, setTab, layoutKey }: { tab: TabId; setTab: (t: TabId) => void; layoutKey: string }) {
  const todos = useStore((s) => s.todos)
  const filters = useStore((s) => s.settings.filters)
  const today = todayPerth()
  const tabs: { id: TabId; label: string }[] = [
    { id: 'important', label: 'Important' },
    { id: 'today', label: 'Today' },
    { id: 'all', label: 'All' },
    ...filters.map((f) => ({ id: `filter:${f.id}` as TabId, label: f.name })),
  ]
  return (
    <div role="tablist" className="scroll-quiet -mx-1 flex gap-0.5 overflow-x-auto border-b border-rule">
      {tabs.map((t) => {
        const n = tabItems(todos, t.id, today, filters).length
        const on = t.id === tab
        return (
          <button
            key={t.id}
            role="tab"
            aria-selected={on}
            onClick={() => setTab(t.id)}
            className={`relative shrink-0 px-2.5 pt-1.5 pb-2 text-[13px] transition-colors ${on ? 'text-ink' : 'text-mute hover:text-ink'}`}
          >
            {t.label}
            <span className={`num ml-1.5 text-[11px] ${on ? 'text-ember-hot' : 'text-faint'}`}>{n}</span>
            {on && (
              <motion.span
                layoutId={`tab-${layoutKey}`}
                className="absolute inset-x-1.5 -bottom-px h-[2px] rounded-full bg-ember shadow-[0_0_12px_rgb(242_107_43/0.7)]"
                transition={{ type: 'spring', stiffness: 500, damping: 40 }}
              />
            )}
          </button>
        )
      })}
    </div>
  )
}

/** Todoist-style quick add. Enter saves. Shows what it understood before you press Enter. */
export const QuickAdd = forwardRef<HTMLInputElement, { defaults?: Partial<Todo>; big?: boolean }>(function QuickAdd(
  { defaults, big },
  ref,
) {
  const [text, setText] = useState('')
  const [focus, setFocus] = useState(false)
  const cats = useStore((s) => s.settings.categories)
  const today = todayPerth()
  const parsed = text.trim() ? parseQuickAdd(text, today, cats.map((c) => c.name)) : null
  const bits: string[] = []
  if (parsed) {
    if (parsed.due) bits.push(dueInfo(parsed, today).label)
    if (parsed.repeat) bits.push(parsed.repeat)
    if (parsed.priority < 4) bits.push(`P${parsed.priority}`)
    bits.push(...parsed.categories.map((c) => `#${c}`), ...parsed.labels.map((l) => `@${l}`))
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const t = addTodo(text, defaults)
        if (t) {
          setText('')
          toast(`Added: ${t.title}`)
        }
      }}
    >
      <label className="sr-only" htmlFor={big ? 'qa-big' : 'qa'}>
        Add a task
      </label>
      <input
        id={big ? 'qa-big' : 'qa'}
        ref={ref}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        onKeyDown={(e) => e.key === 'Escape' && (e.currentTarget.blur(), e.stopPropagation())}
        placeholder="Add a task"
        autoComplete="off"
        enterKeyHint="done"
        className={`field ${big ? 'py-3 text-[15px]' : 'text-[13.5px]'}`}
      />
      {(focus || text) && (
        <p className="mt-1.5 px-1 text-[11.5px] text-faint">
          {bits.length ? (
            <span className="num text-ember-hot">{bits.join('  ')}</span>
          ) : (
            <>
              Try <span className="num text-mute">essay p1 #School fri 5pm</span> or{' '}
              <span className="num text-mute">stretch every day</span>
            </>
          )}
        </p>
      )}
    </form>
  )
})

interface Seed {
  items: Todo[]
  projects: Record<string, string>
}

/** One-off Todoist import: shows a preview, writes nothing until you confirm. */
export function ImportBanner() {
  const done = useStore((s) => s.importDone)
  const [seed, setSeed] = useState<Seed | null>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (done) return
    fetch('/seed/todoist-import.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j?.items?.length && setSeed(j))
      .catch(() => {})
  }, [done])
  if (done || !seed) return null
  return (
    <div className="mb-3 rounded-lg border border-ember/30 bg-dim-ember/40 p-3 text-[13px]">
      <p className="m-0">
        <span className="num text-ember-hot">{seed.items.length}</span> tasks from Todoist are ready to bring in.
      </p>
      {open && (
        <ul className="scroll-quiet mt-2 max-h-48 space-y-1 overflow-auto pl-0 text-[12px] text-mute">
          {seed.items.map((t) => (
            <li key={t.id} className="flex list-none gap-2">
              <span className="num w-6 shrink-0 text-faint">P{t.priority}</span>
              <span className="min-w-0 truncate">{t.title}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2.5 flex flex-wrap gap-2">
        <button
          className="btn btn-ember min-h-8! text-[12.5px]"
          onClick={() => toast(`Imported ${importTodos(seed.items)} tasks from Todoist`)}
        >
          Import all
        </button>
        <button className="btn min-h-8! text-[12.5px]" onClick={() => setOpen((o) => !o)}>
          {open ? 'Hide list' : 'Preview'}
        </button>
        <button className="btn btn-quiet min-h-8! text-[12.5px]" onClick={skipImport}>
          Not now
        </button>
      </div>
    </div>
  )
}
