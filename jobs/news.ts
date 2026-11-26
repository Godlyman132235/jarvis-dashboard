// Hourly news job (00-core B2: 06:00–23:00 Perth). Plain code, no model:
// fetch every outlet feed → group → tag → badge → rank → write news/stories.json + news/meta.json.
// Run in GitHub Actions (token in JARVIS_GITHUB_TOKEN) or on the Mac: `npm run news`.
import { collect } from '../app/src/news/collect'
import type { Outlet, Story } from '../app/src/news/core'
import type { Lot } from '../app/src/lib/market'
import type { WatchItem } from '../app/src/lib/watchlist'
import { DataClient, readToken, NO_TOKEN } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'
import seed from './news-outlets.json'

/** Validate, then write only if the file changed (an unchanged hour makes no commit). */
async function save(data: DataClient, path: string, value: unknown, message: string) {
  const problem = validate(path, value)
  if (problem) throw new Error(`Not saved: ${problem}`)
  await data.writeText(path, JSON.stringify(value, null, 2) + '\n', message)
}

export async function runNews(data: DataClient, o: { avKey?: string | null; now?: Date; fetch?: typeof fetch; log?: (s: string) => void } = {}) {
  const log = o.log ?? ((s: string) => console.error(s))
  // 1. outlets: seed once, then add any new seed outlets; ratings edited in jarvis-data win
  const have = (await data.readJson<Outlet[]>('news/outlets.json')).data ?? []
  const missing = (seed as Outlet[]).filter((s) => !have.some((h) => h.id === s.id))
  let outlets = have
  if (missing.length) {
    outlets = await data.update<Outlet[]>('news/outlets.json', [], (cur) => [...cur.filter((c) => c.id), ...missing.filter((m) => !cur.some((c) => c.id === m.id))], validate, `news: add ${missing.length} outlets`)
    log(`outlets: added ${missing.length}`)
  }
  // 2. what Sahaj holds and watches (for "My stocks" and ranking)
  const lots = (await data.readJson<Lot[]>('holdings/lots.json')).data ?? []
  const watchlist = (await data.readJson<WatchItem[]>('watchlist.json')).data ?? []
  const held = [...new Set(lots.map((l) => l.ticker.toUpperCase()))]
  const watch = [
    ...watchlist.filter((w) => w.ticker).map((w) => ({ ticker: w.ticker!.toUpperCase(), name: w.name })),
    ...held.filter((t) => !watchlist.some((w) => w.ticker?.toUpperCase() === t)).map((t) => ({ ticker: t, name: t })),
  ]
  const previous = (await data.readJson<Story[]>('news/stories.json')).data ?? []
  // 3. fetch and build
  const c = await collect({ outlets: outlets.filter((x) => x.feed), watch, held, previous, avKey: o.avKey, now: o.now, fetch: o.fetch })
  const bad = c.feeds.filter((f) => !f.ok)
  log(`feeds: ${c.feeds.length - bad.length}/${c.feeds.length} ok${bad.length ? ` (failed: ${bad.map((b) => `${b.outlet} ${b.error}`).join('; ')})` : ''}`)
  log(`stories: ${c.stories.length}`)
  // 4. write (whole-file replace: only this job writes these two files)
  await save(data, 'news/stories.json', c.stories, 'news: hourly stories')
  await save(data, 'news/meta.json', { built: c.built, feeds: c.feeds, extraOutlets: c.extraOutlets, sentiment: o.avKey ? 'alphavantage' : 'none' }, 'news: meta')
  return c
}

// CLI
if (process.argv[1] && /news\.(m?js|ts)$/.test(process.argv[1])) {
  const token = readToken()
  if (!token) {
    console.error(NO_TOKEN)
    process.exit(1)
  }
  runNews(new DataClient({ token, repo: process.env.JARVIS_DATA_REPO }), { avKey: process.env.ALPHAVANTAGE_API_KEY || null })
    .then(() => process.exit(0))
    .catch((e) => {
      console.error(`news job failed: ${(e as Error).message}`)
      process.exit(1)
    })
}
