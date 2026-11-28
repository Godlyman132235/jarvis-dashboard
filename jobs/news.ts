// Hourly news job (00-core B2: 06:00–23:00 Perth). Plain code, no model:
// fetch every outlet feed → group → tag → badge → rank → write news/stories.json + news/meta.json.
// Run in GitHub Actions (token in JARVIS_GITHUB_TOKEN) or on the Mac: `npm run news`.
import { collect } from '../app/src/news/collect'
import type { Outlet, Story } from '../app/src/news/core'
import type { Lot } from '../app/src/lib/market'
import type { WatchItem } from '../app/src/lib/watchlist'
import { DataClient, noTokenHelp, readToken } from '../mcp/src/github'
import { validate } from '../mcp/src/validate'
import seed from './news-outlets.json'
import { todayPerth } from '../app/src/lib/dates'
import { geocode, type Place } from '../app/src/map/core'
import { writeWidget } from './widget-write'
import { writeQueue } from './reminders-write'
import gazetteer from './gazetteer.json'

interface Meta {
  built: string
  tried?: string
  feeds: { outlet: string; ok: boolean; count: number; error?: string }[]
  extraOutlets?: Record<string, string>
  sentiment?: string
  avDate?: string | null
  stale?: boolean
}

/** Validate, then write only if the file changed (an unchanged hour makes no commit). Big files compact. */
async function save(data: DataClient, path: string, value: unknown, message: string, compact = false) {
  const problem = validate(path, value)
  if (problem) throw new Error(`Not saved: ${problem}`)
  await data.writeText(path, (compact ? JSON.stringify(value) : JSON.stringify(value, null, 2)) + '\n', message)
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
  const prevMeta = (await data.readJson<Meta>('news/meta.json')).data
  const now = o.now ?? new Date()
  const today = todayPerth(now)
  // Alpha Vantage: once a Perth day (2 calls), never on every hourly run
  const avKey = o.avKey && prevMeta?.avDate !== today ? o.avKey : null
  // 3. fetch and build
  const c = await collect({ outlets: outlets.filter((x) => x.feed), watch, held, previous, avKey, now, fetch: o.fetch, extraOutlets: prevMeta?.extraOutlets })
  const bad = c.feeds.filter((f) => !f.ok)
  const okShare = c.feeds.length ? (c.feeds.length - bad.length) / c.feeds.length : 0
  log(`feeds: ${c.feeds.length - bad.length}/${c.feeds.length} ok${bad.length ? ` (failed: ${bad.map((b) => `${b.outlet} ${b.error}`).join('; ')})` : ''}`)
  // 4. guard: with under 70% of feeds working, badges and bars would be wrong, so keep the last good stories
  const partial = okShare < 0.7 && previous.length > 0
  if (partial) log(`only ${Math.round(okShare * 100)}% of feeds worked: kept the last good stories, marked stale`)
  else {
    // place each story on the map only when one place clearly dominates its headlines
    for (const st of c.stories) st.geo = geocode(st.articles.map((a) => `${a.headline}. ${a.description ?? ''}`).join(' \n '), gazetteer.places as Place[])
    log(`stories: ${c.stories.length} (${c.stories.filter((x) => x.geo).length} placed on the map)`)
    await save(data, 'news/stories.json', c.stories, 'news: hourly stories', true)
  }
  // 5. meta: only when feed health changes, the AV day changes, or every 2 hours (the app calls news stale after 3 h)
  const failing = bad.map((b) => b.outlet).sort().join(',')
  const prevFailing = (prevMeta?.feeds ?? []).filter((f) => !f.ok).map((f) => f.outlet).sort().join(',')
  const meta: Meta = {
    built: partial ? prevMeta?.built ?? c.built : c.built,
    tried: c.built,
    feeds: c.feeds,
    extraOutlets: { ...(prevMeta?.extraOutlets ?? {}), ...c.extraOutlets },
    sentiment: o.avKey ? 'alphavantage' : 'none',
    avDate: c.avCalled ? today : prevMeta?.avDate ?? null,
    stale: partial,
  }
  const old = prevMeta ? now.getTime() - Date.parse(prevMeta.tried ?? prevMeta.built) > 2 * 3600_000 : true
  if (!prevMeta || old || partial !== !!prevMeta.stale || failing !== prevFailing || meta.avDate !== prevMeta.avDate) await save(data, 'news/meta.json', meta, 'news: meta')
  // 6. widget.json (iPhone widget, Mac menu bar, Status board): best effort, never fails the job
  await writeWidget(data, { now, stories: partial ? undefined : c.stories }).then((r) => log(`widget: ${r}`)).catch((e) => log(`widget: not written (${(e as Error).message})`))
  // 7. reminders/queue.json: replanned every run, so the timer's file is never more than ~2 h old (best effort)
  await writeQueue(data, { now }).then((r) => log(`reminders queue: ${r}`)).catch((e) => log(`reminders queue: not written (${(e as Error).message})`))
  return { ...c, partial }
}

// CLI
if (process.argv[1] && /news\.(m?js|ts)$/.test(process.argv[1])) {
  const token = readToken()
  if (!token) {
    console.error(noTokenHelp())
    process.exit(1)
  }
  runNews(new DataClient({ token, repo: process.env.JARVIS_DATA_REPO }), { avKey: process.env.ALPHAVANTAGE_API_KEY || null })
    .then(() => process.exit(0))
    .catch((e) => {
      console.error(`news job failed: ${(e as Error).message}`)
      process.exit(1)
    })
}
