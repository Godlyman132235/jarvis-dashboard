// Keeps reminders/queue.json fresh from the app (Phase 7d). Whenever blocks, to-dos, habits, the
// habit ticks, alert settings or school terms change, the next 48 hours are planned again with
// planReminders() and saved (after a short wait, so a burst of edits is one save). The save is
// skipped when the plan did not change. Jarvis (mcp) and the news job do the same from their side.
import { getState, subscribe, type State } from './store'
import { DASHBOARD_HORIZON_MS, planReminders, sameQueue } from './reminders'
import { IS_JARVIS } from '../edition'
import { QUEUE_PATH, type Queue } from './remindersend'
import { getToken, writeWhole } from './sync'

const WAIT_MS = 6000
const EVERY_MS = 30 * 60_000

const watched = (s: State) => [s.blocks, s.todos, s.habits, s.log, s.alertSettings, s.terms]

/** Plan from this device's data and save if it differs. Does nothing before the first full sync. */
export async function writeQueue(now: Date = new Date()): Promise<'written' | 'unchanged' | 'skipped'> {
  const s = getState()
  if (!getToken() || !s.lastSync) return 'skipped' // never plan from data that has not been merged with jarvis-data yet
  // Sahaj's queue is also replanned by the news job and jarvis-mcp; the friend's only by his app, so a week ahead
  const next = planReminders({ blocks: s.blocks, todos: s.todos, habits: s.habits, habitLog: s.log, settings: s.alertSettings, terms: s.terms, now, horizonMs: IS_JARVIS ? undefined : DASHBOARD_HORIZON_MS })
  return writeWhole<Queue>(QUEUE_PATH, (cur) => (sameQueue(cur, next) ? null : next))
}

export function startReminderSync(): () => void {
  let timer: number | undefined
  let prev = watched(getState())
  const run = () => void writeQueue().catch(() => undefined) // best effort: the next change or the half-hourly run tries again
  const unsub = subscribe(() => {
    const cur = watched(getState())
    if (cur.some((x, i) => x !== prev[i])) {
      prev = cur
      window.clearTimeout(timer)
      timer = window.setTimeout(run, WAIT_MS)
    }
  })
  const every = window.setInterval(() => document.visibilityState === 'visible' && run(), EVERY_MS)
  const first = window.setTimeout(run, 20_000) // after the first sync has had time to finish
  return () => {
    unsub()
    window.clearInterval(every)
    window.clearTimeout(timer)
    window.clearTimeout(first)
  }
}
