import { AnimatePresence } from 'motion/react'
import { forwardRef, useState } from 'react'
import { todayPerth } from '../lib/dates'
import { useStore } from '../lib/store'
import { tabItems, type TabId } from '../lib/todo'
import { Panel } from '../ui/Panel'
import type { PageId } from '../ui/nav'
import { ImportBanner, QuickAdd, Tabs } from './parts'
import { TodoRow } from './TodoRow'

const EMPTY: Record<string, string> = {
  important: 'Nothing marked P1. Add p1 to a task to pin it here.',
  today: 'Clear for today.',
  all: 'No open tasks. Add one above.',
}

/** Home: left rail. Today's tasks with Important / Today / All tabs. */
export const TodoSection = forwardRef<HTMLInputElement, { onOpen: (p: PageId) => void; openTask: (id: string) => void }>(
  function TodoSection({ onOpen, openTask }, quickRef) {
    const [tab, setTab] = useState<TabId>('today')
    const todos = useStore((s) => s.todos)
    const filters = useStore((s) => s.settings.filters)
    const today = todayPerth()
    const items = tabItems(todos, tab, today, filters)
    return (
      <Panel id="todo" title="To-do" onOpen={onOpen} variant="rail" className="min-h-0 flex-1">
        <ImportBanner />
        <Tabs tab={tab} setTab={setTab} layoutKey="home" />
        <div className="pt-3 pb-2">
          <QuickAdd ref={quickRef} />
        </div>
        <ul className="scroll-quiet -mx-2 m-0 min-h-0 flex-1 overflow-y-auto p-0 lg:max-h-none">
          <AnimatePresence initial={false}>
            {items.map((t) => (
              <TodoRow key={t.id} todo={t} today={today} onOpen={() => openTask(t.id)} />
            ))}
          </AnimatePresence>
          {!items.length && (
            <li className="list-none px-2 py-4 text-[13px] text-mute">{EMPTY[tab] ?? 'Nothing matches this filter.'}</li>
          )}
        </ul>
      </Panel>
    )
  },
)
