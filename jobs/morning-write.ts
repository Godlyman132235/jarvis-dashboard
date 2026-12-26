// morning/brief.json (step J051): his day and the biggest stories, for the one morning message on Discord. Made by the
// news job on its morning runs, so the Cloudflare timer that sends it has one small file to read. Jarvis only: his friend's
// copy has no morning reads. Tickers and titles only: no share counts, no dollar value of what he holds.
import { minutesNowPerth, todayPerth } from '../app/src/lib/dates'
import { BRIEF_PATH, buildBrief } from '../app/src/lib/morning'
import { blocksForDays, type Block } from '../app/src/lib/schedule'
import type { Todo } from '../app/src/lib/todo'
import type { Outlet, Story } from '../app/src/news/core'
import type { DataClient } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'

/** the message goes out at 07:45, or Saturday 13:00 after work: later runs have nobody to write for */
const FROM = 5 * 60
const TO = 13 * 60

export async function writeBrief(data: DataClient, o: { now: Date; stories: Story[]; newsAt: string | null; outlets: Outlet[]; held: string[]; watch: string[] }): Promise<'written' | 'not morning'> {
  const m = minutesNowPerth(o.now)
  if (m < FROM || m >= TO) return 'not morning'
  const [todos, blocks] = await Promise.all([data.readJson<Todo[]>('todos/items.json'), data.readJson<Block[]>('schedule/blocks.json')])
  const brief = buildBrief({ ...o, todos: todos.data ?? [], blocks: blocksForDays(blocks.data ?? [], todayPerth(o.now), 1) }, o.now)
  const problem = validate(BRIEF_PATH, brief)
  if (problem) throw new Error(problem)
  await data.writeText(BRIEF_PATH, JSON.stringify(brief) + '\n', 'morning: today and the news')
  return 'written'
}
