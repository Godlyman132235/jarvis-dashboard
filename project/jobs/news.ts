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
import { mergeOutlets, outletChanges } from '../app/src/news/outletMerge'
import { todayPerth } from '../app/src/lib/dates'
import type { WherePlace } from '../app/src/news/where'
import { runMap } from './map'
import { runBreaking } from './breaking'
import { runDigest } from './digest'
import { collectText, textDue } from './article-text'
import { runFriendBreaking } from './friend'
import { redact } from '../app/src/lib/discord'
import { writeWidget } from './widget-write'
import { writeQueue } from './reminders-write'
import { writeBrief } from './morning-write'
import wherePlaces from './where-places.json'

interface Meta {
  built: string
  tried?: string
  feeds: { outlet: string; ok: boolean; count: number; error?: string }[]
  extraOutlets?: Record<string, string>
  sentiment?: string
  avDate?: string | null
  /** Alpha Vantage runs that brought articles back today (max 2), attempts today (max 3), last attempt */
  avRuns?: number
  avTries?: number
  avAt?: string | null
  /** what Alpha Vantage said when it gave nothing (rate limit, 0 articles); null when fine */
  avNote?: string | null
  /** finance articles in the stories file that carry an Alpha Vantage score */
  avScored?: number
  stale?: boolean
}

/** Alpha Vantage: at most 2 good runs and 3 attempts a Perth day, at least 5 h apart (~25 free calls a day, shared with the research job). */
export function avDue(prev: Meta | null | undefined, today: string, now: Date): boolean {
  // the free key can't use the news feed (Alpha Vantage calls it premium): check again weekly, not daily
  if (prev?.avNote && /premium/i.test(prev.avNote) && prev.avAt && now.getTime() - Date.parse(prev.avAt) < 7 * 86400_000) return false
  if (!prev || prev.avDate !== today) return true
  if ((prev.avRuns ?? 1) >= 2 || (prev.avTries ?? 1) >= 3) return false
  return !prev.avAt || now.getTime() - Date.parse(prev.avAt) >= 5 * 3600_000
}

/** Validate, then write only if the file changed (an unchanged hour makes no commit). Big files compact. */
async function save(data: DataClient, path: string, value: unknown, message: string, compact = false) {
  const problem = validate(path, value)
  if (problem) throw new Error(`Not saved: ${problem}`)
  await data.writeText(path, (compact ? JSON.stringify(value) : JSON.stringify(value, null, 2)) + '\n', message)
}

/** The Alpha Vantage part of news/meta.json after this run. */
export function avMeta(prev: Meta | null | undefined, av: { calls: number; notes: string[]; kept: number } | null, today: string, now: Date, hasKey: boolean, scored = 0): Pick<Meta, 'avDate' | 'avRuns' | 'avTries' | 'avAt' | 'avNote' | 'avScored'> {
  const sameDay = prev?.avDate === today
  const base = { avDate: prev?.avDate ?? null, avRuns: sameDay ? prev?.avRuns ?? 1 : 0, avTries: sameDay ? prev?.avTries ?? 1 : 0, avAt: prev?.avAt ?? null, avNote: prev?.avNote ?? null, avScored: scored }
  if (!hasKey) return { ...base, avNote: 'no ALPHAVANTAGE_API_KEY on GitHub' }
  if (!av) return base
  const good = av.kept > 0 || (av.notes.length === 0 && av.calls > 0)
  return {
    avDate: today,
    avRuns: base.avRuns + (good ? 1 : 0),
    avTries: base.avTries + 1,
    avAt: now.toISOString(),
    avNote: good ? null : av.notes.join(' | ').slice(0, 300) || 'no articles matched Jarvis news',
    avScored: scored,
  }
}

export async function runNews(data: DataClient, o: { avKey?: string | null; now?: Date; fetch?: typeof fetch; log?: (s: string) => void; avPauseMs?: number } = {}) {
  const log = o.log ?? ((s: string) => console.error(s))
  // 1. outlets: seed once, then add new seed outlets and refresh ones the seed has re-checked since
  //    (a newer "checked" date in jobs/news-outlets.json); an outlet edited in jarvis-data later keeps its edit
  const have = (await data.readJson<Outlet[]>('news/outlets.json')).data ?? []
  const { missing, refreshed } = outletChanges(have, seed as Outlet[])
  let outlets = have
  if (missing.length || refreshed.length) {
    outlets = await data.update<Outlet[]>('news/outlets.json', [], (cur) => mergeOutlets(cur, seed as Outlet[]), validate, `news: outlets (${missing.length} added, ${refreshed.length} re-checked)`)
    log(`outlets: added ${missing.length}, re-checked ${refreshed.length}`)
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
  // Alpha Vantage: up to twice a Perth day (3 calls each), never on every run
  const avKey = o.avKey && avDue(prevMeta, today, now) ? o.avKey : null
  // where Claude's read says each article happened (the stories cover 48 h: the last 3 day files)
  const reads = new Map<string, { where?: string | null }>()
  for (const back of [2, 1, 0]) {
    const day = await data.readJson<{ items: Record<string, { where?: string | null }> }>(`news/scores/${todayPerth(new Date(now.getTime() - back * 86400_000))}.json`).catch(() => ({ data: null }))
    for (const [url, r] of Object.entries(day.data?.items ?? {})) reads.set(url, r)
  }
  // 3. fetch and build
  const c = await collect({ outlets: outlets.filter((x) => x.feed), watch, held, previous, avKey, now, fetch: o.fetch, extraOutlets: prevMeta?.extraOutlets, avPauseMs: o.avPauseMs, places: wherePlaces.places as WherePlace[], reads })
  if (c.av) log(`alpha vantage: ${c.av.calls} calls, ${c.av.kept} articles matched our news, ${c.avScored} finance articles scored${c.av.notes.length ? `; said: ${c.av.notes.join(' | ')}` : ''}`)
  else if (o.avKey) log(prevMeta?.avNote && /premium/i.test(prevMeta.avNote) ? 'alpha vantage: skipped (its news feed is paid-only; asking again weekly)' : 'alpha vantage: not due (twice a day at most)')
  const bad = c.feeds.filter((f) => !f.ok)
  const okShare = c.feeds.length ? (c.feeds.length - bad.length) / c.feeds.length : 0
  log(`feeds: ${c.feeds.length - bad.length}/${c.feeds.length} ok${bad.length ? ` (failed: ${bad.map((b) => `${b.outlet} ${b.error}`).join('; ')})` : ''}`)
  // 4. guard: with under 70% of feeds working, badges and bars would be wrong, so keep the last good stories
  const partial = okShare < 0.7 && previous.length > 0
  if (partial) log(`only ${Math.round(okShare * 100)}% of feeds worked: kept the last good stories, marked stale`)
  else {
    const placed = c.stories.filter((x) => x.geo)
    log(`stories: ${c.stories.length} (${placed.length} placed on the map, ${placed.filter((x) => x.geo!.by === 'claude').length} by Claude's read)`)
    await save(data, 'news/stories.json', c.stories, 'news: hourly stories', true)
    // the articles' own words for Claude's routine, only in the run just before it (best effort)
    if (textDue(now))
      await collectText(c.stories, new Set(reads.keys()), { now, fetch: o.fetch, log })
        .then((t) => save(data, 'news/text.json', t, 'news: article text for the scoring run', true))
        .catch((e) => log(`article text: not saved (${(e as Error).message})`))
    // breaking-news pings to Discord #breaking-news (best effort: a Discord problem never fails the news job)
    await runBreaking(data, { stories: c.stories, outlets, now, log }).catch((e) => log((e as Error).message))
    await runFriendBreaking(data, { stories: c.stories, outlets, now, log }).catch((e) => log(redact((e as Error).message)))
    // the map's green dots are these stories: refresh them now, not at the map job's next 6-hourly run (best effort)
    await runMap(data, { now, log, only: ['economic'] }).catch((e) => log(`map dots: not refreshed (${(e as Error).message})`))
  }
  // Sunday portfolio digest (J18): keeps the week's stories about his names each run, posts on Sunday (best effort)
  await runDigest(data, { stories: partial ? previous : c.stories, outlets, now, log }).catch((e) => log(redact((e as Error).message)))
  // 5. meta: only when feed health changes, the AV day changes, or every 2 hours (the app calls news stale after 3 h)
  const failing = bad.map((b) => b.outlet).sort().join(',')
  const prevFailing = (prevMeta?.feeds ?? []).filter((f) => !f.ok).map((f) => f.outlet).sort().join(',')
  const meta: Meta = {
    built: partial ? prevMeta?.built ?? c.built : c.built,
    tried: c.built,
    feeds: c.feeds,
    extraOutlets: { ...(prevMeta?.extraOutlets ?? {}), ...c.extraOutlets },
    sentiment: o.avKey ? 'alphavantage' : 'none',
    // feeds mostly down: the stories (and the Alpha Vantage matches) were not saved, so this was a try, not a run
    ...avMeta(prevMeta, c.av && partial ? { ...c.av, kept: 0, notes: ['most news feeds were down, so the scores were not saved'] } : c.av, today, now, !!o.avKey, c.avScored),
    stale: partial,
  }
  const old = prevMeta ? now.getTime() - Date.parse(prevMeta.tried ?? prevMeta.built) > 2 * 3600_000 : true
  if (!prevMeta || old || partial !== !!prevMeta.stale || failing !== prevFailing || meta.avTries !== prevMeta.avTries || meta.avDate !== prevMeta.avDate || meta.avAt !== prevMeta.avAt) await save(data, 'news/meta.json', meta, 'news: meta')
  // 6. widget.json (iPhone widget, Mac menu bar, Status board): best effort, never fails the job
  await writeWidget(data, { now, stories: partial ? undefined : c.stories }).then((r) => log(`widget: ${r}`)).catch((e) => log(`widget: not written (${(e as Error).message})`))
  // 7. reminders/queue.json: replanned every run, so the timer's file is never more than ~2 h old (best effort)
  await writeQueue(data, { now }).then((r) => log(`reminders queue: ${r}`)).catch((e) => log(`reminders queue: not written (${(e as Error).message})`))
  // 8. morning/brief.json: his day and the biggest stories for the one morning message (best effort; morning runs only)
  await writeBrief(data, { now, stories: partial ? previous : c.stories, newsAt: meta.built, outlets, held, watch: watch.map((w) => w.ticker) })
    .then((r) => log(`morning brief: ${r}`))
    .catch((e) => log(`morning brief: not written (${(e as Error).message})`))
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
