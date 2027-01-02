// Morning reads (step J051, Sahaj 25 Dec 2026): one Discord message each morning. Plain code, no model, no browser APIs.
// Two small files feed it: morning/brief.json (his day and the news, made by the news job: buildBrief) and
// morning/latest.json (his emails and school site, saved by his own Claude: jobs/morning-prompt.md). The Cloudflare timer
// (worker-cron/src/morning.ts) checks both, reads his habits and to-dos as they are then, and sends morningMessage() once. Emails are sender and topic only; the rules are
// in jobs/morning-rules.mjs and one broken rule refuses the whole file. Everything from outside is data: it is cleaned, never obeyed.
import { MAX, morningProblems, type Mailbox, type MorningFile, type SchoolItem } from '../../../jobs/morning-rules.mjs'
import type { Outlet, Story } from '../news/core'
import { cleanText, safeUrl } from './alerts'
import { DAY_LONG, todayPerth, weekday } from './dates'
import { LIMITS, type WebhookMessage } from './discord'
import { isDone, scheduledOn, streak, type Habit, type HabitLog } from './habits'
import { nextFree, perthLabel, quietState, type Term } from './quiet'
import { blocksOn, iso, ms, wall, type Block } from './schedule'
import { compareTodos, type Todo } from './todo'

export const BRIEF_PATH = 'morning/brief.json'
export const LATEST_PATH = 'morning/latest.json'

// ---------- his day and the news (written by the news job) ----------
export interface BriefStory {
  title: string
  url: string | null
  outlet: string
  /** how many different outlets have it */
  outlets: number
  /** "one outlet so far", "covered mostly by left-leaning outlets"… */
  note: string | null
  /** markets only: why it is near the top */
  mine: { how: 'hold' | 'watch'; tickers: string[] } | null
}
export interface Brief {
  v: 1
  day: string
  built: string
  blocks: { title: string; start: string; end: string; allDay: boolean }[]
  todos: { id: string; title: string; when: 'overdue' | 'today' | 'important'; time: string | null }[]
  /** open to-dos that match but are not listed */
  moreTodos: number
  /** when the headlines were collected; null = never */
  newsAt: string | null
  world: BriefStory[]
  markets: BriefStory[]
}

const N = { blocks: 12, todos: 12, world: 4, markets: 6, mine: 4 }
const H = 3600_000
/** a story older than this is not this morning's news */
export const NEWS_MAX_H = 24

/** Today's page, from what is already in jarvis-data. `stories` are best first, as the news job ranks them. */
export function buildBrief(d: { blocks: Block[]; todos: Todo[]; stories: Story[]; newsAt: string | null; outlets: Outlet[]; held: string[]; watch: string[] }, now: Date): Brief {
  const day = todayPerth(now)
  const outlets = new Map(d.outlets.map((o) => [o.id, o]))
  const held = new Set(d.held.map((t) => t.toUpperCase()))
  const watch = new Set(d.watch.map((t) => t.toUpperCase()))

  const open = d.todos.filter((t) => !t.done && ((t.due && t.due <= day) || t.priority === 1)).sort((a, b) => compareTodos(a, b, day))
  const fresh = d.stories.filter(
    (s) => now.getTime() - Date.parse(s.last) <= NEWS_MAX_H * H && !s.badges.includes('Opinion') && s.articles.some((a) => !outlets.get(a.outlet)?.stateMedia),
  )
  const brief = (s: Story, mine: BriefStory['mine']): BriefStory => {
    const lead = s.articles.find((a) => a.headline === s.title) ?? s.articles[s.articles.length - 1]
    const note = s.badges.includes('Single-source') ? 'one outlet so far' : s.badges.includes('Blind-spot') && s.blindSide ? `covered mostly by ${s.blindSide}-leaning outlets` : null
    return { title: cleanText(s.title, 140), url: safeUrl(lead?.url), outlet: cleanText(outlets.get(lead?.outlet)?.name ?? lead?.outlet ?? '', 40), outlets: new Set(s.articles.map((a) => a.outlet)).size, note, mine }
  }
  const mineOf = (s: Story): BriefStory['mine'] => {
    const pick = (set: Set<string>) => s.tickers.filter((t) => set.has(t.toUpperCase())).slice(0, 3).map((t) => cleanText(t, 12))
    const h = pick(held)
    if (h.length) return { how: 'hold', tickers: h }
    const w = pick(watch)
    return w.length ? { how: 'watch', tickers: w } : null
  }
  const finance = fresh.filter((s) => s.section === 'finance').map((s) => brief(s, mineOf(s)))
  const mine = [...finance.filter((s) => s.mine?.how === 'hold'), ...finance.filter((s) => s.mine?.how === 'watch')]
  const rest = finance.filter((s) => !s.mine)
  // his own first, but the day's biggest market stories always keep some room
  const own = mine.slice(0, Math.max(N.mine, N.markets - rest.length))
  return {
    v: 1,
    day,
    built: now.toISOString(),
    blocks: blocksOn(d.blocks, day)
      .filter((b) => !(b.source === 'routine' && b.category === 'Rest'))
      .slice(0, N.blocks)
      .map((b) => ({ title: cleanText(b.title, 60), start: b.start, end: b.end, allDay: !!b.allDay })),
    todos: open.slice(0, N.todos).map((t) => ({ id: t.id, title: cleanText(t.title, 80), when: t.due && t.due < day ? 'overdue' : t.due === day ? 'today' : 'important', time: t.due === day ? (t.dueTime ?? null) : null })),
    moreTodos: Math.max(0, open.length - N.todos),
    newsAt: d.newsAt,
    world: fresh.filter((s) => s.section === 'world').slice(0, N.world).map((s) => brief(s, null)),
    markets: [...own, ...rest].slice(0, N.markets),
  }
}

// ---------- reading the two files ----------
export type Part<T> = { state: 'ok'; data: T } | { state: 'missing' } | { state: 'old'; day: string } | { state: 'refused'; problems: string[] }

const json = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** morning/latest.json as text → today's emails and school news, or why there are none. Problems never hold the text. */
export function readLatest(text: string | null, today: string): Part<MorningFile> {
  if (text === null) return { state: 'missing' }
  if (text.length > MAX.bytes) return { state: 'refused', problems: ['the file is too big'] }
  const file = json(text)
  const problems = morningProblems(file)
  if (problems.length) return { state: 'refused', problems }
  const f = file as MorningFile
  return f.day === today ? { state: 'ok', data: f } : { state: 'old', day: f.day }
}

/** morning/brief.json as text. Our own job writes it against a schema, so only the day and the lists are looked at. */
export function readBrief(text: string | null, today: string): Part<Brief> {
  if (text === null) return { state: 'missing' }
  const b = json(text) as Brief | null | undefined
  if (!b || typeof b !== 'object' || typeof b.day !== 'string' || ![b.blocks, b.todos, b.world, b.markets].every(Array.isArray)) return { state: 'refused', problems: ['morning/brief.json is not readable'] }
  return b.day === today ? { state: 'ok', data: b } : { state: 'old', day: b.day }
}

// ---------- when ----------
/** from when "this morning" counts; quiet hours usually move it later (07:45, Saturday after work 13:00) */
export const EARLIEST = '07:00'
/** after this it is no longer a morning read: skip the day */
export const LATEST = '16:00'
/** how long to wait for a half that is late, once he is free: 07:55 at the latest, as he wants it on his phone by 8am (26 Dec) */
export const GRACE_MS = 10 * 60_000

/** May it be sent now, and is it time to stop waiting for a late half? */
export function morningTime(now: number, terms: Term[] | null): { open: boolean; lastCall: boolean } {
  const day = wall(now).date
  const from = nextFree(ms(iso(day, EARLIEST)), terms)
  const open = now >= from && now < ms(iso(day, LATEST)) && quietState(now, terms).kind === 'free'
  return { open, lastCall: now >= from + GRACE_MS }
}

// ---------- the quote of the day (step J052) ----------
// The list is jobs/quotes.json: every line was found word for word on its source page (node jobs/check-quotes.mjs). Plain code
// picks by the date, so a retry gets the same quote and nothing is fetched or remembered.
export const QUOTE_KINDS = ['athlete', 'leader', 'business', 'thinker'] as const
export interface Quote {
  kind: (typeof QUOTE_KINDS)[number]
  name: string
  knownFor: string
  text: string
  source: string
  url: string
  /** the day the words were last found at the source */
  checked: string
}
/** the first day of the first round: lines added to the list wait their turn without disturbing that round */
export const QUOTES_FROM = '2026-12-27'

/** Today's quote, or null when there is no usable list. The kinds take turns, and no line repeats until all have been used. */
export function quoteFor(list: unknown, day: string): Quote | null {
  if (!Array.isArray(list)) return null
  const fields = ['name', 'knownFor', 'text', 'source', 'url'] as const
  const good = (list as Quote[]).filter((q) => q && fields.every((k) => typeof q[k] === 'string' && q[k]))
  const queues = QUOTE_KINDS.map((k) => good.filter((q) => q.kind === k))
  const order: Quote[] = []
  for (let i = 0; queues.some((q) => i < q.length); i++) for (const q of queues) if (i < q.length) order.push(q[i])
  if (!order.length) return null
  const n = Math.round((Date.parse(day) - Date.parse(QUOTES_FROM)) / (24 * H))
  return order[((n % order.length) + order.length) % order.length]
}

function quoteText(q: Quote): string {
  const url = safeUrl(q.url)
  return `“${q.text}”\n— **${q.name}**, ${q.knownFor}\n${url ? `[${q.source}](${url})` : q.source}`
}

// ---------- the message ----------
/** Most room for each list of his own, so one long part cannot push the others out. The news takes what is left. */
const ROOM = { plan: 420, todos: 520, mailbox: 900, school: 700 }

interface Line {
  text: string
  /** the same line with its link; used when there is room */
  linked?: string
}
/** A piece of the box. Only `lines` are ever shortened: the habits and the quote are `pre`, so they always stay whole. */
export interface Chunk {
  /** starts a new part; without one it carries on under the part before */
  head?: string
  pre?: string[]
  lines?: Line[]
  post?: string[]
  room?: number
  more?: (n: number) => string
  /** shortened before anything else */
  news?: boolean
}

/** One box within Discord's limit: every line first, links second, never a line cut in half. */
export function fitBox(chunks: Chunk[], room: number = LIMITS.description): string {
  const linked = new Set<Line>()
  const keep = chunks.map((c) => c.lines?.length ?? 0)
  const shown = (c: Chunk, i: number) => {
    const lines = c.lines ?? []
    return [...lines.slice(0, keep[i]).map((l) => (linked.has(l) ? l.linked! : l.text)), ...(keep[i] < lines.length ? [c.more!(lines.length - keep[i])] : [])]
  }
  const render = () => chunks.map((c, i) => `${c.head ? `${i ? '\n\n' : ''}**${c.head}**\n` : '\n'}${[...(c.pre ?? []), ...shown(c, i), ...(c.post ?? [])].join('\n')}`).join('')

  chunks.forEach((c, i) => {
    while (keep[i] && shown(c, i).join('\n').length > (c.room ?? room)) keep[i]--
  })
  // too long: the news loses a story at a time (the longer list first), and only then his own lists, from the bottom up
  while (render().length > room) {
    const left = keep.flatMap((n, i) => (n ? [i] : []))
    const news = left.filter((i) => chunks[i].news)
    const i = news.length ? news.reduce((a, b) => (keep[b] >= keep[a] ? b : a)) : left.pop()
    if (i === undefined) break
    keep[i]--
  }
  // links with what room is left: emails first, then world and markets taking turns
  const links = chunks.flatMap((c, i) => (c.lines ?? []).slice(0, keep[i]).map((line, n) => ({ line, turn: c.news ? n + 1 : 0 }))).filter((x) => x.line.linked)
  for (const { line } of links.sort((a, b) => a.turn - b.turn)) {
    const before = render().length
    linked.add(line)
    if (render().length > Math.max(room, before)) linked.delete(line)
  }
  return render()
}

const dayLong = (day: string) => `${DAY_LONG[weekday(day)]} ${Number(day.slice(8))} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(day.slice(5, 7)) - 1]}`

const BRIEF_MISSING = "Not ready this morning: Jarvis's news job has not run today. Open Jarvis for your day and the news."
const NOT_READY = 'Not ready this morning.'
const more = (n: number) => `…and ${n} more`

function dayChunks(b: Brief | null, now: number): Chunk[] {
  if (!b) return [{ head: 'Today', pre: [BRIEF_MISSING] }, { head: 'To-dos', pre: [NOT_READY] }]
  const plan: Line[] = b.blocks.filter((x) => Date.parse(x.end) > now).map((x) => ({ text: `${x.allDay ? 'All day' : `${wall(x.start).hm}–${wall(x.end).hm}`} ${cleanText(x.title, 60)}` }))
  const todos: Line[] = b.todos.map((t) => ({ text: `• ${cleanText(t.title, 80)}${t.when === 'overdue' ? ' (overdue)' : t.when === 'important' ? ' (important)' : t.time ? ` (due ${t.time})` : ' (due today)'}` }))
  return [
    { head: 'Today', pre: plan.length ? [] : [b.blocks.length ? 'Nothing else planned today.' : 'Nothing planned today.'], lines: plan, room: ROOM.plan, more },
    { head: 'To-dos', pre: todos.length ? [] : ['Nothing due today.'], lines: todos, post: todos.length && b.moreTodos ? [`Plus ${b.moreTodos} more in Jarvis`] : [], room: ROOM.todos, more },
  ]
}

/** His habits and ticks as they are when it is sent; null = they could not be read. */
export type HabitsNow = { habits: Habit[]; log: HabitLog } | null

/** Today's habits, with the streak the Habits page shows (the same code counts it). */
function habitLines(h: HabitsNow, day: string): string[] {
  if (!h) return ['Could not be read this morning.']
  // one faulty entry must not stop the message
  const due = h.habits.filter((x) => typeof x?.name === 'string' && Array.isArray(x.days) && typeof x.created === 'string' && scheduledOn(x, day))
  if (!due.length) return ['No habits today.']
  return due.map((x) => `${isDone(h.log, day, x.id) ? '✓' : '•'} ${cleanText(x.name, 60)} · ${streak(x, h.log, day)} day streak`)
}

function mailboxChunk(name: string, m: Mailbox, named: boolean): Chunk {
  if (m.status === 'not-connected') return { pre: [`${name}: not connected`] }
  if (m.status === 'failed') return { pre: [`${name}: could not be read this morning`] }
  const lines: Line[] = m.important.map((e) => {
    const text = `• ${e.reply ? '**Reply needed** · ' : ''}${cleanText(e.sender, MAX.sender)}: ${cleanText(e.topic, MAX.topic)}`
    return { text, ...(e.link ? { linked: `${text} · [open](${e.link})` } : {}) }
  })
  return {
    pre: [...(named ? [`${name}:`] : []), ...(lines.length ? [] : ['Nothing important.'])],
    lines,
    post: m.skipped ? [`Newsletters and ads: ${m.skipped}`] : [],
    room: ROOM.mailbox,
    more: (n) => `…and ${n} more important`,
  }
}

const KIND: Record<SchoolItem['kind'], string> = { post: 'New post', mark: 'New mark', timetable: 'Timetable' }
function schoolChunk(r: MorningFile['reconnect']): Chunk {
  if (r.status === 'not-connected') return { pre: ['Reconnect: not connected'] }
  if (r.status === 'failed') return { pre: ['Reconnect: could not be read this morning'] }
  if (!r.items.length) return { pre: ['Nothing new.'] }
  return { lines: r.items.map((i) => ({ text: `• ${KIND[i.kind]} · ${cleanText(i.className, MAX.className)}: ${cleanText(i.title, MAX.topic)}` })), room: ROOM.school, more }
}

function storyLines(list: BriefStory[]): Line[] {
  return list.map((s) => {
    const title = cleanText(s.title, 140)
    const url = safeUrl(s.url)
    const mine = s.mine ? `${s.mine.how === 'hold' ? 'you hold' : 'on your watchlist'}: ${s.mine.tickers.map((t) => cleanText(t, 12)).join(', ')}` : ''
    const tail = ` (${[`${cleanText(s.outlet, 40)}${s.outlets > 1 ? ` + ${s.outlets - 1} more` : ''}`, s.note ? cleanText(s.note, 60) : '', mine].filter(Boolean).join('; ')})`
    return { text: `• ${title}${tail}`, ...(url ? { linked: `• [${title}](${url})${tail}` } : {}) }
  })
}

/** Why there is no email or school part today, in one line. */
function whyNone(p: Exclude<Part<unknown>, { state: 'ok' }>): string {
  if (p.state === 'refused') return "Not shown: this morning's file broke the privacy rules, so Jarvis refused it."
  if (p.state === 'old') return `Not read yet this morning (last read ${perthLabel(ms(iso(p.day, '12:00'))).slice(0, 3)} ${Number(p.day.slice(8))}/${Number(p.day.slice(5, 7))}).`
  return "Not read this morning: Claude's morning routine has not saved anything."
}

/** The one message: one box, each heading with its part under it, always in the same order (Sahaj, 1 Jan 2027). */
export function morningMessage(o: { now: number; brief: Part<Brief>; latest: Part<MorningFile>; habits: HabitsNow; quotes?: unknown }): WebhookMessage {
  const { now, brief, latest } = o
  const day = wall(now).date
  const b = brief.state === 'ok' ? brief.data : null
  const at = b?.newsAt ? Date.parse(b.newsAt) : NaN
  const old = Number.isFinite(at) && now - at > 5 * H ? [`Headlines from ${perthLabel(at)}: the news check since then did not work.`] : []
  const news = (head: string, list: BriefStory[] | undefined, none: string): Chunk => {
    if (!list) return { head, pre: [NOT_READY] }
    if (!Number.isFinite(at)) return { head, pre: ['No news collected yet.'] }
    return { head, pre: [...old, ...(list.length ? [] : [none])], lines: storyLines(list), more: (n) => `+${n} more`, news: true }
  }
  let emails: Chunk[]
  let school: Chunk
  if (latest.state === 'ok') {
    const f = latest.data
    const two = f.outlook.status !== 'not-connected'
    emails = [mailboxChunk('Gmail', f.gmail, two), ...(two ? [mailboxChunk('School email', f.outlook, two)] : [])]
    school = schoolChunk(f.reconnect)
  } else {
    emails = [{ pre: [whyNone(latest)] }]
    school = { pre: ['See Emails above: the same routine reads both.'] }
  }
  const quote = quoteFor(o.quotes, day)
  const box = fitBox([
    ...dayChunks(b, now),
    { head: 'Habits', pre: habitLines(o.habits, day) },
    { ...emails[0], head: 'Emails' },
    ...emails.slice(1),
    { ...school, head: 'School' },
    news('World news', b?.world, 'No big world stories in the last day.'),
    news('Markets', b?.markets, 'No big market stories in the last day.'),
    { head: 'Quote of the day', pre: [quote ? quoteText(quote) : 'No quote today.'] },
  ])
  return { content: `☀️ Morning reads · ${dayLong(day)}`, embeds: [{ description: box, footer: { text: 'Research only. Not financial advice.' } }] }
}
