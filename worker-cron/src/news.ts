// Starts the news job on time. GitHub's own schedule ran it once or twice a day instead of nine times
// (Dec 2026), so this 5-minute timer asks GitHub to start it. The job itself still runs on GitHub (free).
// Four slots land just before Claude's news routines (7:07am, 1:37pm, 5:15pm and 9:15pm Perth), so they read fresh stories:
// 06:50, 13:20, 17:00 and 21:00. Those runs also collect the articles' text (jobs/article-text.ts).
// Needs the secret JARVIS_ACTIONS_TOKEN (Actions: read and write, jarvis-dashboard only). Without it, nothing happens.
import { redact } from '../../app/src/lib/discord'
import type { KvLike } from './run'

export interface NewsEnv {
  JARVIS_ACTIONS_TOKEN?: string
  JARVIS_APP_REPO: string
  REMINDERS_KV: KvLike
}

/** Perth times, 9 a day: the same number the news job's free GitHub minutes were planned for. */
export const NEWS_SLOTS = ['06:50', '09:00', '11:00', '13:20', '15:00', '17:00', '19:00', '21:00', '22:50'] as const
export const KV_NEWS = 'newsSlot'
/** keep trying a missed or failed start for this long, then wait for the next slot */
export const NEWS_LATE_MIN = 20
const PERTH_MS = 8 * 3600_000 // UTC+8 all year

/** The slot that is due at `now` ("2026-12-16 06:50"), or null between slots. */
export function dueSlot(now: number): string | null {
  const d = new Date(now + PERTH_MS).toISOString()
  const min = Number(d.slice(11, 13)) * 60 + Number(d.slice(14, 16))
  for (const s of NEWS_SLOTS) {
    const at = Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
    if (min >= at && min < at + NEWS_LATE_MIN) return `${d.slice(0, 10)} ${s}`
  }
  return null
}

/** Start the news job once per slot. The note goes to the Worker logs and never holds the token. */
export async function startNews(env: NewsEnv, o: { now?: number; fetch?: typeof fetch } = {}): Promise<{ started: boolean; note: string }> {
  const slot = dueSlot(o.now ?? Date.now())
  if (!slot) return { started: false, note: 'no news slot now' }
  const token = env.JARVIS_ACTIONS_TOKEN
  if (!token) return { started: false, note: 'JARVIS_ACTIONS_TOKEN is not set' }
  if ((await env.REMINDERS_KV.get(KV_NEWS)) === slot) return { started: false, note: 'already started' }
  try {
    const res = await (o.fetch ?? fetch)(`https://api.github.com/repos/${env.JARVIS_APP_REPO}/actions/workflows/news.yml/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'jarvis-reminders-worker',
      },
      body: JSON.stringify({ ref: 'main' }),
      signal: AbortSignal.timeout(8000),
    })
    // not marked as done, so the next 5-minute run tries again
    if (!res.ok) return { started: false, note: `GitHub refused to start the news job (${res.status}); check JARVIS_ACTIONS_TOKEN` }
  } catch (e) {
    return { started: false, note: redact(`could not reach GitHub (${(e as Error).message})`, token) }
  }
  await env.REMINDERS_KV.put(KV_NEWS, slot, { expirationTtl: 2 * 24 * 3600 })
  return { started: true, note: `news job started for ${slot}` }
}
