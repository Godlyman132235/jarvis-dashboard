import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { todayPerth } from '../lib/dates'
import { useStore } from '../lib/store'
import { tabItems, type TabId } from '../lib/todo'
import { useReducedMotionSafe } from '../ui/motion'
import { Panel } from '../ui/Panel'
import type { PageId } from '../ui/nav'
import { NewTask } from './NewTask'
import { ImportBanner, Tabs } from './parts'
import { TodoRow } from './TodoRow'

const EMPTY: Record<string, string> = {
  important: 'Nothing marked P1. Add p1 to a task to pin it here.',
  today: 'Clear for today.',
  all: 'No open tasks. Press New task to add one.',
}

/** Home: left rail. Today's tasks with Important / Today / All tabs. */
export function TodoSection({ onOpen, openTask }: { onOpen: (p: PageId) => void; openTask: (id: string) => void }) {
    const [tab, setTab] = useState<TabId>('today')
    const todos = useStore((s) => s.todos)
    const filters = useStore((s) => s.settings.filters)
    const today = todayPerth()
    const items = tabItems(todos, tab, today, filters)
    const m = useReducedMotionSafe()
    return (
      <Panel id="todo" title="To-do" onOpen={onOpen} variant="rail" className="min-h-0 flex-1 xl:min-h-[230px]">
        <ImportBanner />
        <div className="pb-3 xl:flex xl:min-h-0 xl:flex-col">
          <NewTask />
        </div>
        <Tabs tab={tab} setTab={setTab} layoutKey="home" />
        <div className="h-1" />
        <ul className="scroll-quiet -mx-2 m-0 min-h-0 flex-1 overflow-y-auto p-0 lg:max-h-none">
          <AnimatePresence initial={false}>
            {items.map((t) => (
              <TodoRow key={t.id} todo={t} today={today} onEdit={() => openTask(t.id)} />
            ))}
            {!items.length && (
              <motion.li key={`empty-${tab}`} {...m.listItem} layout={false} className="empty list-none overflow-hidden px-2 py-4">
                {EMPTY[tab] ?? 'Nothing matches this filter.'}
              </motion.li>
            )}
          </AnimatePresence>
        </ul>
      </Panel>
    )
}
