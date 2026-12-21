// Plans the next 48 hours of reminders and saves reminders/queue.json (Phase 7d). Used at the end of
// the news job (so the file is never more than ~2 h old) and by jarvis-mcp after it changes a block,
// a to-do or a habit. Plain code: planReminders() in app/src/lib/reminders.ts decides everything.
// Skips the write when the plan is unchanged, and re-reads on a clash (DataClient.rewrite).
import type { AlertSettings } from '../app/src/lib/alerts'
import type { Habit, HabitLog } from '../app/src/lib/habits'
import type { Term } from '../app/src/lib/quiet'
import { planReminders, sameQueue } from '../app/src/lib/reminders'
import { QUEUE_PATH, type Queue } from '../app/src/lib/remindersend'
import type { Block } from '../app/src/lib/schedule'
import type { Todo } from '../app/src/lib/todo'
import type { DataClient } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'

export async function writeQueue(data: DataClient, o: { now?: Date } = {}): Promise<'written' | 'unchanged'> {
  const now = o.now ?? new Date()
  const [blocks, todos, habits, log, settings, terms] = await Promise.all([
    data.readJson<Block[]>('schedule/blocks.json'),
    data.readJson<Todo[]>('todos/items.json'),
    data.readJson<Habit[]>('habits/habits.json'),
    data.readJson<HabitLog>('habits/log.json'),
    data.readJson<AlertSettings>('alerts/settings.json'),
    data.readJson<Term[]>('schedule/terms.json'),
  ])
  const next = planReminders({ blocks: blocks.data ?? [], todos: todos.data ?? [], habits: habits.data ?? [], habitLog: log.data ?? {}, settings: settings.data, terms: terms.data, now })
  const problem = validate(QUEUE_PATH, next)
  if (problem) throw new Error(problem)
  const wrote = await data.rewrite(
    QUEUE_PATH,
    (cur) => {
      let prev: Queue | null = null
      try {
        prev = cur ? (JSON.parse(cur) as Queue) : null
      } catch {
        prev = null
      }
      return sameQueue(prev, next) ? null : JSON.stringify(next) + '\n'
    },
    'reminders: refresh queue',
  )
  return wrote ? 'written' : 'unchanged'
}
