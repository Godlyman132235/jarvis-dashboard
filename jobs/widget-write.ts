// Writes widget.json from the jarvis-data files (used at the end of the news and map jobs and by
// Jarvis's refreshSnapshot). No new Actions runs. Skips the write when nothing but the time changed.
import { addDays, todayPerth } from '../app/src/lib/dates'
import { gatherHealth, healthOf, type Reader } from '../app/src/lib/health'
import { routineBlocks, type Block } from '../app/src/lib/schedule'
import type { Todo } from '../app/src/lib/todo'
import type { Outlet, Story } from '../app/src/news/core'
import type { DataClient } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'
import { buildWidget, fit, mergeWidget, sameWidget, type PortfolioOffer, type Widget } from './widget'

export function readerOf(data: DataClient): Reader {
  return {
    json: async <T>(p: string) => (await data.readJson<T>(p)).data,
    text: async (p: string) => (await data.readText(p)).text,
    list: (dir: string) => data.list(dir),
  }
}

/**
 * Build and save widget.json. Returns 'written' | 'unchanged'. Callers treat it as best effort.
 * `portfolio`: what this writer knows (see PortfolioOffer); jobs without prices leave it out.
 */
export async function writeWidget(data: DataClient, o: { now?: Date; portfolio?: PortfolioOffer; stories?: Story[] } = {}): Promise<'written' | 'unchanged'> {
  const now = o.now ?? new Date()
  const read = readerOf(data)
  const today = todayPerth(now)
  const [todos, saved, stories, outlets, inputs] = await Promise.all([
    read.json<Todo[]>('todos/items.json'),
    read.json<Block[]>('schedule/blocks.json'),
    o.stories ? Promise.resolve(o.stories) : read.json<Story[]>('news/stories.json'),
    read.json<Outlet[]>('news/outlets.json'),
    gatherHealth(read),
  ])
  // routine (sleep, school, Muay Thai, work) the app has not saved yet, as Jarvis does
  const ids = new Set((saved ?? []).map((b) => b.id))
  const blocks = [...(saved ?? []), ...routineBlocks(addDays(today, -1), 3).filter((b) => !ids.has(b.id))]
  const names = new Map((outlets ?? []).map((x) => [x.id, x.name]))
  const built = buildWidget({ todos: todos ?? [], blocks, stories: stories ?? [], outletName: (id) => names.get(id) ?? id, portfolio: o.portfolio, health: healthOf(inputs, now) }, now)
  // merge with the stored file at save time (re-read on a clash), so a newer portfolio the app or
  // Jarvis saved while this job was reading is kept
  const wrote = await data.rewrite('widget.json', (cur) => {
    let prev: Widget | null = null
    try {
      prev = cur ? (JSON.parse(cur) as Widget) : null
    } catch {
      prev = null
    }
    const next = fit(mergeWidget(prev, built, o.portfolio))
    if (sameWidget(prev, next)) return null
    const problem = validate('widget.json', next)
    if (problem) throw new Error(problem)
    return JSON.stringify(next) + '\n'
  }, 'widget: refresh')
  return wrote ? 'written' : 'unchanged'
}
