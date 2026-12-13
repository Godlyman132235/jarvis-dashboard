import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { todayPerth } from '../lib/dates'
import { importTodos, skipImport, useStore } from '../lib/store'
import { tabItems, type TabId, type Todo } from '../lib/todo'
import { toast } from '../ui/Toast'
import { IS_JARVIS } from '../edition'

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
            <span className={`num ml-1.5 text-[11px] ${on ? 'text-arc-hot' : 'text-faint'}`}>{n}</span>
            {on && (
              <motion.span
                layoutId={`tab-${layoutKey}`}
                className="absolute inset-x-1.5 -bottom-px h-[2px] rounded-full bg-arc shadow-[0_0_12px_rgb(28_203_232/0.7)]"
                transition={{ type: 'spring', stiffness: 500, damping: 40 }}
              />
            )}
          </button>
        )
      })}
    </div>
  )
}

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
    if (done || !IS_JARVIS) return // Sahaj's one-off Todoist import
    fetch('/seed/todoist-import.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => j?.items?.length && setSeed(j))
      .catch(() => {})
  }, [done])
  if (done || !seed) return null
  return (
    <div className="mb-3 rounded-lg border border-arc/30 bg-dim-arc/40 p-3 text-[13px]">
      <p className="m-0">
        <span className="num text-arc-hot">{seed.items.length}</span> tasks from Todoist are ready to bring in.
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
          className="btn btn-arc min-h-8! text-[12.5px]"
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
