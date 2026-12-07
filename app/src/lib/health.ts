// Status board (Phase 8): is every part of Jarvis working? One pure healthOf() shared by the
// Status tab, the Glance window, widget.json (iPhone widget, Mac menu bar) and Jarvis.
// Plain rules, Perth time, a reason in words for every status. A part whose files don't exist
// yet is "off" ("not set up yet"), never a made-up value.

export type HealthStatus = 'ok' | 'warn' | 'bad' | 'off'
export interface HealthItem {
  status: HealthStatus
  label: string
  at?: string | null
  detail?: string | null
}
export const PARTS = ['news', 'map', 'prices', 'alerts', 'reminders', 'summaries', 'jarvis', 'requests'] as const
export type Part = (typeof PARTS)[number]
export type Health = Record<Part, HealthItem>

export const PART_NAME: Record<Part, string> = {
  news: 'News', map: 'Map', prices: 'Prices', alerts: 'Alerts', reminders: 'Reminders', summaries: 'Summaries', jarvis: 'Jarvis', requests: 'Requests',
}

/** Thresholds in one place (defaults from docs/spec/phase-8.md). */
export const T = {
  // news/meta.json is only re-saved every 2 h when nothing changed, so `built` lags up to ~3 h
  newsOkH: 4, newsWarnH: 7,
  mapOkShare: 0.8, mapWarnShare: 0.5, mapOkH: 8, mapWarnH: 16,
  pricesOkMin: 45, pricesWarnMin: 90,
  alertsOkMin: 90, alertsBadMin: 180,
  remindersOkMin: 15, remindersWarnMin: 30,
  summariesAfter: '07:15',
  jarvisOkH: 24, jarvisWarnH: 72,
  requestsWarnMax: 3, requestsOldH: 24,
}

export interface HealthInputs {
  news: { built: string; tried?: string; stale?: boolean } | null
  map: { layers: Record<string, { asOf: string; ok: boolean; stale?: boolean }> } | null
  /** newest price time from market/quotes.json (Phase 7 prices job) */
  prices: { newest: string } | null
  alerts: { lastRun: string; held?: number } | null
  /** the reminders timer's heartbeat (its /health page). null = no address saved yet; lastRun null = it did not answer */
  reminders: { lastRun: string | null; problem?: string; doneReplies?: string } | null
  /** newest summaries day file: its Perth date and when it was written */
  summaries: { day: string; written: string } | null
  /** `written:` line of snapshot.md */
  jarvis: { written: string } | null
  requests: { pending: number; oldest: string | null }
}

const H = 3600_000
const perth = (d: Date) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Australia/Perth', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}`, hour: Number(p.hour) }
}
const ageText = (ms: number) => (ms < 90_000 ? 'just now' : ms < H ? `${Math.round(ms / 60000)} min ago` : ms < 48 * H ? `${Math.round(ms / H)} h ago` : `${Math.round(ms / (24 * H))} days ago`)
const off = (label: string): HealthItem => ({ status: 'off', label, at: null })

/**
 * How much of [from, to] falls in the news job's quiet hours, 23:00–06:00 Perth (15:00–22:00 UTC;
 * Perth has no daylight saving). A 23:07 run is then still "fresh" at 06:30 the next morning.
 */
export function quietOverlap(from: number, to: number): number {
  if (!(to > from)) return 0
  let sum = 0
  const day = 24 * H
  for (let d = Math.floor(from / day) - 1; d * day <= to; d++) {
    const a = Math.max(from, d * day + 15 * H)
    const z = Math.min(to, d * day + 22 * H)
    if (z > a) sum += z - a
  }
  return sum
}

/** Is the ASX or the US market open now? Exchange-local hours, Mon–Fri (public holidays not counted). */
export function marketOpen(now: Date): { open: boolean; which: string | null } {
  const local = (tz: string) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now).map((x) => [x.type, x.value]))
    return { day: p.weekday, min: Number(p.hour) * 60 + Number(p.minute) }
  }
  const asx = local('Australia/Sydney')
  const us = local('America/New_York')
  const weekday = (d: string) => !['Sat', 'Sun'].includes(d)
  if (weekday(asx.day) && asx.min >= 600 && asx.min < 960) return { open: true, which: 'ASX' }
  if (weekday(us.day) && us.min >= 570 && us.min < 960) return { open: true, which: 'US market' }
  return { open: false, which: null }
}

export function healthOf(i: HealthInputs, now: Date = new Date()): Health {
  const t = now.getTime()
  const age = (iso: string) => t - Date.parse(iso)
  const p = perth(now)

  // news: the job runs hourly 06:07–23:07 Perth, so the quiet night hours don't count as late
  let news: HealthItem
  if (!i.news) news = off('Not set up yet: the news job has not run')
  else {
    const a = age(i.news.built) - quietOverlap(Date.parse(i.news.built), t)
    news = i.news.stale
      ? { status: 'bad', label: 'Feeds failing: showing the last good stories', at: i.news.built, detail: `Last good stories ${ageText(age(i.news.built))}; under 70% of feeds worked on the last try.` }
      : a < T.newsOkH * H
        ? { status: 'ok', label: `Updated ${ageText(age(i.news.built))}`, at: i.news.built }
        : a < T.newsWarnH * H
          ? { status: 'warn', label: `Late: updated ${ageText(age(i.news.built))}`, at: i.news.built, detail: 'The hourly news job missed a run or two.' }
          : { status: 'bad', label: `Stopped: updated ${ageText(age(i.news.built))}`, at: i.news.built, detail: 'The news job has not finished for over 7 hours. Check GitHub → Actions → news.' }
  }

  // map: share of layers ok and the newest layer time
  let map: HealthItem
  const layers = i.map ? Object.values(i.map.layers) : []
  if (!i.map || !layers.length) map = off('Not set up yet: the map job has not run')
  else {
    const okShare = layers.filter((l) => l.ok && !l.stale).length / layers.length
    const newest = layers.map((l) => l.asOf).sort().at(-1)!
    const a = age(newest)
    const share = `${layers.filter((l) => l.ok && !l.stale).length} of ${layers.length} layers fresh`
    map = okShare >= T.mapOkShare && a < T.mapOkH * H
      ? { status: 'ok', label: `${share}, updated ${ageText(a)}`, at: newest }
      : okShare >= T.mapWarnShare && a < T.mapWarnH * H
        ? { status: 'warn', label: `${share}, updated ${ageText(a)}`, at: newest, detail: 'Some map sources failed and show their last good data.' }
        : { status: 'bad', label: `${share}, updated ${ageText(a)}`, at: newest, detail: 'The map job is failing or stopped. Check GitHub → Actions → map.' }
  }

  // prices: only judged while a market is open
  let prices: HealthItem
  if (!i.prices) prices = off('Not set up yet: no prices job (Phase 7)')
  else {
    const m = marketOpen(now)
    const a = age(i.prices.newest)
    prices = !m.open
      ? { status: 'ok', label: `Markets closed; last price ${ageText(a)}`, at: i.prices.newest }
      : a < T.pricesOkMin * 60000
        ? { status: 'ok', label: `${m.which} open; prices ${ageText(a)}`, at: i.prices.newest }
        : a < T.pricesWarnMin * 60000
          ? { status: 'warn', label: `${m.which} open; prices ${ageText(a)}`, at: i.prices.newest, detail: 'The 30-minute prices job is running late.' }
          : { status: 'bad', label: `${m.which} open; prices ${ageText(a)}`, at: i.prices.newest, detail: 'Prices have stopped updating while a market is open.' }
  }

  // alerts (Phase 7)
  let alerts: HealthItem
  if (!i.alerts) alerts = off('Not set up yet (Phase 7)')
  else {
    const a = age(i.alerts.lastRun)
    const held = i.alerts.held ? `, ${i.alerts.held} held for quiet hours` : ''
    alerts = !marketOpen(now).open || a < T.alertsOkMin * 60000
      ? { status: 'ok', label: `Checked ${ageText(a)}${held}`, at: i.alerts.lastRun }
      : a < T.alertsBadMin * 60000
        ? { status: 'warn', label: `Last check ${ageText(a)}${held}`, at: i.alerts.lastRun, detail: 'The alert check is running late while a market is open.' }
        : { status: 'bad', label: `Last check ${ageText(a)}${held}`, at: i.alerts.lastRun, detail: 'Alert checks stopped while a market is open.' }
  }

  // reminders (Phase 7): the Cloudflare timer saves a heartbeat every 5 minutes
  let reminders: HealthItem
  if (!i.reminders) reminders = off('Not set up yet: the reminders timer (see docs/reminders-setup.md)')
  else if (!i.reminders.lastRun) {
    reminders = { status: 'bad', label: 'Reminders timer not answering', at: null, detail: i.reminders.problem ?? 'Its health page did not answer. Check the address in Settings → Alerts and that the Worker is deployed.' }
  } else {
    const a = age(i.reminders.lastRun)
    const stopped = 'No heartbeat from the 5-minute timer. In Cloudflare, check the Worker "jarvis-reminders" is deployed and its secrets are set (JARVIS_READ_TOKEN may have expired).'
    reminders = a < T.remindersOkMin * 60000
      ? i.reminders.doneReplies
        ? { status: 'warn', label: 'Reply done is not working', at: i.reminders.lastRun, detail: i.reminders.doneReplies }
        : { status: 'ok', label: `Checked ${ageText(a)}`, at: i.reminders.lastRun }
      : a < T.remindersWarnMin * 60000
        ? { status: 'warn', label: `Reminders timer stopped (last check ${ageText(a)})`, at: i.reminders.lastRun, detail: stopped }
        : { status: 'bad', label: `Reminders timer stopped (last check ${ageText(a)})`, at: i.reminders.lastRun, detail: stopped }
  }

  // summaries: written once a day at 07:00 Perth
  let summaries: HealthItem
  if (!i.summaries) summaries = off('Not set up yet: no daily summaries')
  else {
    const yesterday = perth(new Date(t - 24 * H)).date
    const beforeRun = p.hm < T.summariesAfter
    summaries = i.summaries.day === p.date || (beforeRun && i.summaries.day === yesterday)
      ? { status: 'ok', label: i.summaries.day === p.date ? "Today's summaries are in" : "Yesterday's summaries; today's arrive after 7:00am", at: i.summaries.written }
      : i.summaries.day === yesterday
        ? { status: 'warn', label: "Today's 7:00am summaries are missing", at: i.summaries.written, detail: 'The daily summary task did not run this morning.' }
        : { status: 'bad', label: `Last summaries ${i.summaries.day}`, at: i.summaries.written, detail: 'The daily summary task has stopped.' }
  }

  // jarvis: snapshot.md written line
  let jarvis: HealthItem
  if (!i.jarvis) jarvis = off('Not set up yet: no snapshot written')
  else {
    const a = age(i.jarvis.written)
    jarvis = a < T.jarvisOkH * H
      ? { status: 'ok', label: `Daily page refreshed ${ageText(a)}`, at: i.jarvis.written }
      : a < T.jarvisWarnH * H
        ? { status: 'warn', label: `Daily page ${ageText(a)}`, at: i.jarvis.written, detail: 'Jarvis has not refreshed its page today.' }
        : { status: 'bad', label: `Daily page ${ageText(a)}`, at: i.jarvis.written, detail: 'Jarvis has not run for days.' }
  }

  // requests waiting for Jarvis
  const r = i.requests
  const oldAge = r.oldest ? age(r.oldest) : 0
  const requests: HealthItem = r.pending === 0
    ? { status: 'ok', label: 'No asks waiting' }
    : r.pending > T.requestsWarnMax || oldAge > T.requestsOldH * H
      ? { status: 'bad', label: `${r.pending} ask${r.pending === 1 ? '' : 's'} waiting`, at: r.oldest, detail: `The oldest is ${ageText(oldAge)}. Ask Jarvis to "check my requests".` }
      : { status: 'warn', label: `${r.pending} ask${r.pending === 1 ? '' : 's'} waiting`, at: r.oldest, detail: `The oldest is ${ageText(oldAge)}.` }

  return { news, map, prices, alerts, reminders, summaries, jarvis, requests }
}

/** Ask the reminders Worker's /health page. No address saved = null (not set up). Never throws. */
export async function heartbeat(url: string | null | undefined, f: typeof fetch = globalThis.fetch): Promise<HealthInputs['reminders']> {
  const u = (url ?? '').trim()
  if (!u) return null
  if (!/^https:\/\/\S{4,300}$/.test(u)) return { lastRun: null, problem: 'The reminders address in Settings → Alerts must start with https://.' }
  try {
    const res = await f(u, { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    if (!res.ok) return { lastRun: null, problem: `Its health page answered HTTP ${res.status}. Check the address in Settings → Alerts.` }
    const body = (await res.json()) as { lastRun?: unknown; doneReplies?: { note?: unknown } }
    const t = typeof body.lastRun === 'string' ? Date.parse(body.lastRun) : NaN
    const note = body.doneReplies?.note
    const doneReplies = typeof note === 'string' && note.trim() ? { doneReplies: note.slice(0, 300) } : {}
    return Number.isFinite(t) ? { lastRun: new Date(t).toISOString(), ...doneReplies } : { lastRun: null, problem: 'The timer is deployed but has not saved a heartbeat yet. Wait 5 minutes, then check again.' }
  } catch {
    return { lastRun: null, problem: 'Its health page did not answer. Check the address in Settings → Alerts and that the Worker is deployed.' }
  }
}

// ---------- gathering the inputs (same code for the app, the jobs and Jarvis) ----------
export interface Reader {
  json<T>(path: string): Promise<T | null>
  text(path: string): Promise<string | null>
  list(dir: string): Promise<string[]>
}

/**
 * Read the files health depends on. Missing files (404) stay null (→ "off"). Any other failure
 * (token refused, GitHub's hourly limit, offline, a broken file) throws "Couldn't check…", so a
 * GitHub problem is never shown as "not set up yet".
 */
export async function gatherHealth(read: Reader, o: { fetch?: typeof fetch } = {}): Promise<HealthInputs> {
  let failed: string | null = null
  const safe = async <T>(p: Promise<T>, fallback: T): Promise<T> =>
    p.catch((e: unknown) => {
      failed ??= e instanceof Error ? e.message : String(e)
      return fallback
    })
  const [newsMeta, mapMeta, quotes, alerts, alertSettings, sumNames, snapshot, reqNames] = await Promise.all([
    safe(read.json<HealthInputs['news']>('news/meta.json'), null),
    safe(read.json<HealthInputs['map']>('map/meta.json'), null),
    safe(read.json<Record<string, { asOf?: string }>>('market/quotes.json'), null),
    safe(read.json<{ lastRun?: string; held?: unknown[] | number }>('alerts/state.json'), null),
    safe(read.json<{ remindersUrl?: string | null }>('alerts/settings.json'), null),
    safe(read.list('news/summaries'), [] as string[]),
    safe(read.text('snapshot.md'), null),
    safe(read.list('requests'), [] as string[]),
  ])
  const quoteTimes = quotes ? Object.values(quotes).map((q) => q?.asOf).filter((x): x is string => !!x).sort() : []
  const day = sumNames.map((n) => /^(\d{4}-\d{2}-\d{2})\.json$/.exec(n)?.[1]).filter((x): x is string => !!x).sort().at(-1) ?? null
  const dayFile = day ? await safe(read.json<{ written?: string }>(`news/summaries/${day}.json`), null) : null
  const written = /^written: (\S+)$/m.exec(snapshot ?? '')?.[1] ?? null
  // request ids grow with time (r + base-36 time), so newest first; finished files are never
  // deleted, so only the newest 40 are opened
  const recent = reqNames.filter((n) => /^r[0-9a-z]+\.json$/.test(n)).sort((a, b) => b.length - a.length || (a < b ? 1 : -1)).slice(0, 40)
  const reqs = (await Promise.all(recent.map((n) => safe(read.json<{ status?: string; created?: string }>(`requests/${n}`), null))))
    .filter((x): x is { status?: string; created?: string } => !!x && x.status === 'pending')
  // the reminders timer's own heartbeat: a tiny open page that answers {lastRun} and nothing else
  const timer = await heartbeat(alertSettings?.remindersUrl, o.fetch)
  if (failed) throw new Error(`Couldn't check every part: ${failed}`)
  return {
    news: newsMeta?.built ? newsMeta : null,
    map: mapMeta?.layers ? mapMeta : null,
    prices: quoteTimes.length ? { newest: quoteTimes.at(-1)! } : null,
    alerts: alerts?.lastRun ? { lastRun: alerts.lastRun, held: Array.isArray(alerts.held) ? alerts.held.length : typeof alerts.held === 'number' ? alerts.held : 0 } : null,
    reminders: timer,
    summaries: day ? { day, written: dayFile?.written ?? `${day}T00:00:00.000Z` } : null,
    jarvis: written && Number.isFinite(Date.parse(written)) ? { written } : null,
    requests: { pending: reqs.length, oldest: reqs.map((r) => r.created).filter((x): x is string => !!x).sort()[0] ?? null },
  }
}
