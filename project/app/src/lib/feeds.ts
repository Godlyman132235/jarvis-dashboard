// Shared feeds (news, map layers, stock research): files the plain-code jobs write to Sahaj's
// jarvis-data. Jarvis reads them with the Sync token; the friend's Dashboard reads them through its
// own site's read-only feed link /api/feeds (api/_lib/feeds.js), so it needs no token for them and
// never touches Sahaj's repo directly. Claude's summaries are not shared feeds.
import { IS_JARVIS } from '../edition'
import { getToken, readFile } from './sync'

/** Can this device read the shared feeds right now? */
export function feedsReady(): boolean {
  return IS_JARVIS ? !!getToken() : true
}

/** One shared feed file; data is null when it has not been written yet. */
export async function readFeed<T>(path: string): Promise<{ data: T | null }> {
  if (IS_JARVIS) return readFile<T>(path)
  const res = await fetch(`/api/feeds?path=${encodeURIComponent(path)}`, { cache: 'no-store', credentials: 'same-origin' })
  if (res.status === 404) return { data: null }
  if (!res.ok) {
    const why = await res.json().then((b: { error?: string }) => b.error, () => null)
    throw new Error(`the shared feed is unavailable${why ? `: ${why}` : ` (${res.status})`}`)
  }
  return { data: (await res.json()) as T }
}

/** Why there is nothing to show yet, in the app's words. */
export const feedMissing = (job: string): string =>
  IS_JARVIS ? (getToken() ? `the ${job} job has not run yet` : 'connect jarvis-data in Settings → Sync') : `the ${job} feed has nothing yet; try again later`
