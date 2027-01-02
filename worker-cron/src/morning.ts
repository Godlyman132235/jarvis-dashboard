// Sends Morning reads (step J051): one Discord message each morning. The heavy half is done before it runs: the news job on
// GitHub makes morning/brief.json, and his own Claude saves morning/latest.json. This only reads small files, checks them
// and posts once a Perth day, in his free time (quiet hours). The quote at the end comes from a list in the code (no web).
// Needs the secret DISCORD_WEBHOOK_URL_MORNING; without it nothing happens.
// Notes go to the Worker logs: never an email's sender or topic, the webhook address or a token.
import quotes from '../../jobs/quotes.json'
import { isSnoozed, type AlertSettings } from '../../app/src/lib/alerts'
import { isWebhookUrl, redact, sendWebhook } from '../../app/src/lib/discord'
import type { Habit, HabitLog } from '../../app/src/lib/habits'
import { BRIEF_PATH, LATEST_PATH, morningMessage, morningTime, readBrief, readLatest, type Brief, type HabitsNow, type Part } from '../../app/src/lib/morning'
import type { Term } from '../../app/src/lib/quiet'
import { wall } from '../../app/src/lib/schedule'
import type { Todo } from '../../app/src/lib/todo'
import { parse, readRepoFile, type KvLike, type RunOptions } from './run'

export interface MorningEnv {
  DISCORD_WEBHOOK_URL_MORNING?: string
  JARVIS_READ_TOKEN: string
  JARVIS_DATA_REPO: string
  REMINDERS_KV: KvLike
}

/** the Perth day the last message was for */
export const KV_MORNING = 'morning:sent'

/** To-dos ticked since the brief was made are left out. */
export function dropDone(brief: Part<Brief>, todos: Todo[] | null): Part<Brief> {
  if (brief.state !== 'ok' || !Array.isArray(todos)) return brief
  const open = new Set(todos.filter((t) => !t.done).map((t) => t.id))
  return { state: 'ok', data: { ...brief.data, todos: brief.data.todos.filter((t) => open.has(t.id)) } }
}

/** habits/habits.json and habits/log.json as text (null = no file yet). Unreadable gives null: never a made-up streak. */
function habitsNow(habits: string | null, log: string | null): HabitsNow {
  const h = habits === null ? [] : parse<Habit[]>(habits)
  const l = log === null ? {} : parse<HabitLog>(log)
  return Array.isArray(h) && l && typeof l === 'object' ? { habits: h, log: l } : null
}

export async function runMorning(env: MorningEnv, o: RunOptions = {}): Promise<{ sent: boolean; note: string }> {
  const now = o.now ?? Date.now()
  const f = o.fetch ?? fetch
  const url = env.DISCORD_WEBHOOK_URL_MORNING
  if (!url) return { sent: false, note: 'not set up (DISCORD_WEBHOOK_URL_MORNING)' }
  if (!isWebhookUrl(url)) return { sent: false, note: 'DISCORD_WEBHOOK_URL_MORNING is not a Discord webhook address' }
  // the cheap checks first: most runs stop here (no terms = the widest it can be open)
  const { date: day, hm } = wall(now)
  if (hm < '07:00' || hm >= '16:00') return { sent: false, note: 'not morning' }
  if ((await env.REMINDERS_KV.get(KV_MORNING)) === day) return { sent: false, note: 'already sent today' }

  const read = async (path: string): Promise<string | null> => {
    const r = await readRepoFile({ repo: env.JARVIS_DATA_REPO, token: env.JARVIS_READ_TOKEN }, path, f)
    if (r.text === null && r.status !== 404) throw new Error(`GitHub ${r.status}`)
    return r.text
  }
  /** a file that can't be read counts as not there: the rest is still sent */
  const soft = (path: string) => read(path).catch(() => null)

  // his Pause switch must be known: a failed read waits for the next run
  let settings: AlertSettings | null
  try {
    settings = parse<AlertSettings>(await read('alerts/settings.json'))
  } catch (e) {
    return { sent: false, note: redact(`could not read alerts/settings.json (${(e as Error).message})`, url).split(env.JARVIS_READ_TOKEN).join('key …***') }
  }
  // no term dates, or unreadable: quiet.ts then takes it as term time, the safe side
  const list = parse<Term[]>(await soft('schedule/terms.json'))
  const time = morningTime(now, Array.isArray(list) ? list : null)
  if (!time.open) return { sent: false, note: 'waiting for free time' }
  if (isSnoozed(settings, now)) return { sent: false, note: 'pings are paused' }

  const [briefText, latestText, todos, habits] = await Promise.all([
    soft(BRIEF_PATH),
    soft(LATEST_PATH),
    soft('todos/items.json'),
    // as they are now, like the to-dos: a habit ticked or added since the news job ran is right in the message
    Promise.all([read('habits/habits.json'), read('habits/log.json')]).then(
      ([h, l]) => habitsNow(h, l),
      () => null,
    ),
  ])
  const brief = readBrief(briefText, day)
  const latest = readLatest(latestText, day)
  if (!time.lastCall && (brief.state !== 'ok' || latest.state !== 'ok')) return { sent: false, note: `waiting for ${brief.state !== 'ok' ? BRIEF_PATH : LATEST_PATH} (${brief.state !== 'ok' ? brief.state : latest.state})` }

  // mark first, so a second run at the same moment stops above
  await env.REMINDERS_KV.put(KV_MORNING, day, { expirationTtl: 3 * 24 * 3600 })
  const res = await sendWebhook(url, morningMessage({ now, brief: dropDone(brief, parse<Todo[]>(todos)), latest, habits, quotes }), { fetch: f, sleep: o.sleep })
  if (!res.ok) {
    // Discord said no: try again next run. No answer at all: it may have arrived, and once a day wins over twice.
    if (res.status !== null) await env.REMINDERS_KV.put(KV_MORNING, '', { expirationTtl: 3 * 24 * 3600 })
    return { sent: false, note: redact(res.error, url) }
  }
  return { sent: true, note: `sent (day and news: ${brief.state}, emails: ${latest.state}${latest.state === 'refused' ? `: ${latest.problems.slice(0, 3).join('; ')}` : ''})` }
}
