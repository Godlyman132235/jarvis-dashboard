// Schedule logic with no browser APIs, so the app, jarvis-mcp and jobs/ all share it.
// Perth has no daylight saving: every time is stored as ISO with +08:00.
import { addDays, DAY_SHORT, diffDays, shortDate, todayPerth, weekday } from './dates'
import { FEATURES } from '../edition'

export const OFFSET = '+08:00'
export const SCHED_TZ = 'Australia/Perth'

/** How a block ends repeating (RFC 5545 UNTIL / COUNT, or never). `date` is inclusive, Perth. */
export type RepeatEnds = { type: 'never' } | { type: 'until'; date: string } | { type: 'count'; n: number }

/**
 * A repeat rule, stored once on the series' first ("master") block. RFC 5545-like:
 * FREQ=DAILY|WEEKLY, INTERVAL, BYDAY (0 Sun … 6 Sat, weeks start Monday), UNTIL/COUNT, EXDATE.
 * COUNT counts skipped (exdate) days too, as in RFC 5545.
 */
export interface RepeatRule {
  freq: 'daily' | 'weekly'
  interval: number
  byDay?: number[]
  ends: RepeatEnds
  /** Perth dates (YYYY-MM-DD) left out: deleted or edited on their own */
  exdates?: string[]
  tz: string
}

/** jarvis-data schedule/blocks.json item */
export interface Block {
  id: string
  title: string
  category: string
  start: string
  end: string
  source: 'app' | 'jarvis' | 'reconnect' | 'routine'
  templateId?: string | null
  /** on a detached exception: the master block's id (older data: shared by every copy of a series) */
  seriesId?: string | null
  /** on a detached exception: the Perth date of the occurrence it replaces */
  recurrenceId?: string | null
  /** only on a series master */
  repeat?: RepeatRule | null
  allDay?: boolean
  location?: string | null
  /** reminder lead time in minutes; missing = 5, null = no reminder */
  remindMin?: number | null
  color?: string | null
  note?: string | null
  pins?: string[]
  updated: string
}

export const REMIND_DEFAULT = 5
/** Minutes before start to remind, or null for none. Routine and all-day blocks never remind. */
export function remindLead(b: Pick<Block, 'remindMin' | 'source' | 'allDay'>): number | null {
  if (b.source === 'routine' || b.allDay) return null
  return b.remindMin === undefined ? REMIND_DEFAULT : b.remindMin
}

export interface SchedCategory {
  id?: string
  name: string
  color: string
  updated?: string
}

/** A pin Sahaj makes: name, emoji/icon, colour, note. */
export interface Pin {
  id: string
  name: string
  icon: string
  color: string
  note: string | null
  updated: string
}

/** A pin placed on a whole day (time null) or a time on a day. Pins on blocks live in block.pins. */
export interface Mark {
  id: string
  pinId: string
  date: string
  time: string | null
  updated: string
}

/** One block of the standard week. day: 0 = Sun … 6 = Sat. */
export interface TemplateItem {
  id: string
  title: string
  category: string
  day: number
  start: string
  end: string
  color?: string | null
  updated?: string
}

export const DEFAULT_SCHED_CATEGORIES: SchedCategory[] = [
  { id: 'school', name: 'School', color: '#4C7DF0' },
  { id: 'study', name: 'Study', color: '#7A5AF0' },
  { id: 'training', name: 'Training', color: '#E5484D' },
  { id: 'work', name: 'Work', color: '#F26B2B' },
  { id: 'gym', name: 'Gym', color: '#2BB673' },
  { id: 'projects', name: 'Projects', color: '#00A7B5' },
  { id: 'social', name: 'Social', color: '#D94C8E' },
  { id: 'rest', name: 'Rest', color: '#9A9AA8' },
]

// ---------- time helpers ----------

export const iso = (date: string, hm: string) => `${date}T${hm}:00${OFFSET}`
export const ms = (isoStr: string) => new Date(isoStr).getTime()
/** Perth wall date + time of an instant */
export function wall(t: string | number | Date): { date: string; hm: string; min: number } {
  const d = new Date(typeof t === 'string' ? ms(t) : t)
  const p = new Date(d.getTime() + 8 * 3600_000).toISOString()
  const hm = p.slice(11, 16)
  return { date: p.slice(0, 10), hm, min: Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5)) }
}
export const toPerthIso = (t: number) => {
  const w = wall(t)
  return iso(w.date, w.hm)
}
export const hmToMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5))
export const minToHm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

/** Monday of the week containing `date` (weeks start Monday, firstDay 1). */
export function startOfWeek(date: string): string {
  return addDays(date, -((weekday(date) + 6) % 7))
}

export const durationMin = (b: Pick<Block, 'start' | 'end'>) => Math.round((ms(b.end) - ms(b.start)) / 60000)

// ---------- routine (00-core B1.5) ----------
// One place for these times: Phase 7's quiet-hours code reuses ROUTINE.

export const ROUTINE = {
  sleep: { start: '22:00', end: '07:45', fridayStart: '20:00' },
  school: { days: [1, 2, 3, 4, 5], start: '08:20', end: '15:05', terms: [{ start: '2027-02-02', end: null as string | null }] },
  muayThai: { days: [1, 2, 4], start: '19:00', end: '21:00' },
  work: { day: 6, start: '04:00', end: '13:00' },
}

/** Fixed stamp so every device makes identical routine blocks (merge sees no conflict). */
export const ROUTINE_STAMP = '2026-01-01T00:00:00.000Z'

function inTerm(date: string): boolean {
  return ROUTINE.school.terms.some((t) => date >= t.start && (t.end === null || date <= t.end))
}

export type RoutineKind = 'sleep' | 'school' | 'muaythai' | 'work'

/**
 * A routine change made by dragging a routine block: from `from` on, every `kind` block on
 * this weekday (0 = Sunday) takes these times. Minutes count from midnight of the routine's
 * own day, so a night's sleep ends past 1440 and a block dragged to the next day keeps moving
 * there. Stored in jarvis-data as schedule/routine.json.
 */
export interface RoutineEdit {
  id: string
  kind: RoutineKind
  weekday: number
  from: string
  startMin: number
  endMin: number
  updated: string
}

const ROUTINE_ID = /^routine-([a-z]+)-(\d{4}-\d\d-\d\d)$/
/** `routine-sleep-2026-12-04` -> { kind: 'sleep', date: '2026-12-04' } */
export function parseRoutineId(id: string): { kind: RoutineKind; date: string } | null {
  const m = ROUTINE_ID.exec(id)
  return m ? { kind: m[1] as RoutineKind, date: m[2] } : null
}

/** The edit that applies to `kind` on `date`: the latest one starting on or before it. */
export function routineEditFor(edits: RoutineEdit[], kind: string, date: string): RoutineEdit | null {
  const wd = weekday(date)
  let best: RoutineEdit | null = null
  for (const e of edits) if (e.kind === kind && e.weekday === wd && e.from <= date && (!best || e.from > best.from)) best = e
  return best
}

const atMin = (date: string, min: number) => toPerthIso(ms(iso(date, '00:00')) + min * 60000)

/**
 * Bring saved routine blocks in line with the routine edits. Newest wins: a block changed
 * after the edit (e.g. one day in the editor) keeps its own times. Same object when nothing changes.
 */
export function applyRoutineEdits(blocks: Block[], edits: RoutineEdit[]): Block[] {
  if (!edits.length) return blocks
  let changed = false
  const out = blocks.map((b) => {
    const r = b.source === 'routine' ? parseRoutineId(b.id) : null
    const e = r && routineEditFor(edits, r.kind, r.date)
    if (!r || !e || (b.updated ?? '') >= e.updated) return b
    changed = true
    return { ...b, start: atMin(r.date, e.startMin), end: atMin(r.date, e.endMin), updated: e.updated }
  })
  return changed ? out : blocks
}

/** Make the edit for a routine block dragged to `start`-`end` (applies from that block's day on). */
export function routineEditFrom(id: string, start: string, end: string, updated: string): RoutineEdit | null {
  const r = parseRoutineId(id)
  if (!r) return null
  const mid = ms(iso(r.date, '00:00'))
  const wd = weekday(r.date)
  return { id: `${r.kind}-${wd}-${r.date}`, kind: r.kind, weekday: wd, from: r.date, startMin: Math.round((ms(start) - mid) / 60000), endMin: Math.round((ms(end) - mid) / 60000), updated }
}

/** Routine blocks for each night/day from `from` (inclusive) for `days` days. Deterministic ids. */
export function routineBlocks(from: string, days: number, edits: RoutineEdit[] = []): Block[] {
  const out: Block[] = []
  if (!FEATURES.routine) return out // Sahaj's routine only; the friend's copy has none (edition.ts)
  const mk = (kind: string, title: string, category: string, date: string, s: string, eDate: string, e: string): Block => {
    const ed = edits.length ? routineEditFor(edits, kind, date) : null
    return {
      id: `routine-${kind}-${date}`,
      title,
      category,
      start: ed ? atMin(date, ed.startMin) : iso(date, s),
      end: ed ? atMin(date, ed.endMin) : iso(eDate, e),
      source: 'routine',
      templateId: null,
      // same stamp on every device, so merges never see a conflict
      updated: ed ? ed.updated : ROUTINE_STAMP,
    }
  }
  for (let i = 0; i < days; i++) {
    const d = addDays(from, i)
    const wd = weekday(d)
    const next = addDays(d, 1)
    // night starting on d: Fri from 20:00; Friday night ends when Saturday work starts (04:00)
    const sleepStart = wd === 5 ? ROUTINE.sleep.fridayStart : ROUTINE.sleep.start
    const sleepEnd = weekday(next) === ROUTINE.work.day ? ROUTINE.work.start : ROUTINE.sleep.end
    out.push(mk('sleep', 'Sleep', 'Rest', d, sleepStart, next, sleepEnd))
    if (ROUTINE.school.days.includes(wd) && inTerm(d)) out.push(mk('school', 'School', 'School', d, ROUTINE.school.start, d, ROUTINE.school.end))
    if (ROUTINE.muayThai.days.includes(wd)) out.push(mk('muaythai', 'Muay Thai', 'Training', d, ROUTINE.muayThai.start, d, ROUTINE.muayThai.end))
    if (wd === ROUTINE.work.day) out.push(mk('work', 'Work', 'Work', d, ROUTINE.work.start, d, ROUTINE.work.end))
  }
  return out
}

/**
 * Saved blocks for `days` days from `from` (repeats expanded) plus routine the app hasn't
 * saved yet. What the widget, Glance and Jarvis show.
 */
export function blocksForDays(saved: Block[], from: string, days: number, edits: RoutineEdit[] = []): Block[] {
  const ids = new Set(saved.map((b) => b.id))
  const routine = routineBlocks(from, days, edits).filter((b) => !ids.has(b.id))
  return [...expandRepeats(saved, iso(from, '00:00'), iso(addDays(from, days), '00:00')), ...routine]
}

/** Which routine period covers an instant (for quiet hours later). */
export function routineAt(t: number): Block | null {
  const d = wall(t).date
  return routineBlocks(addDays(d, -1), 2).find((b) => ms(b.start) <= t && t < ms(b.end)) ?? null
}

// ---------- repeats (rule on the master, expanded only for the range on screen) ----------

export type RepeatKind = 'daily' | 'weekdays' | 'weekly' | 'fortnightly'

/** The quick presets as rules. `date` = the first day (sets the weekday for weekly ones). */
export function ruleFromKind(kind: RepeatKind, date: string, ends: RepeatEnds = { type: 'never' }): RepeatRule {
  const wd = weekday(date)
  if (kind === 'daily') return { freq: 'daily', interval: 1, ends, tz: SCHED_TZ }
  if (kind === 'weekdays') return { freq: 'weekly', interval: 1, byDay: [1, 2, 3, 4, 5], ends, tz: SCHED_TZ }
  return { freq: 'weekly', interval: kind === 'fortnightly' ? 2 : 1, byDay: [wd], ends, tz: SCHED_TZ }
}

const DAY_MS = 86400_000
/** Mon-first order of a weekday (Mon 0 … Sun 6) */
const monFirst = (wd: number) => (wd + 6) % 7

// Time zones without a library: this file is also bundled into the GitHub Actions jobs, which only
// install mcp/'s packages, so it must not import app-only packages (e.g. temporal-polyfill).
// Perth (no daylight saving) takes the exact fixed-offset path; any other zone goes through Intl,
// which is correct across daylight-saving changes.
const fmts = new Map<string, Intl.DateTimeFormat>()
function wallIn(t: number, tz: string): { date: string; hms: string; offMin: number } {
  if (tz === SCHED_TZ) {
    const p = new Date(t + 8 * 3600_000).toISOString()
    return { date: p.slice(0, 10), hms: p.slice(11, 19), offMin: 480 }
  }
  let f = fmts.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
    fmts.set(tz, f)
  }
  const p = Object.fromEntries(f.formatToParts(new Date(t)).map((x) => [x.type, x.value]))
  const date = `${p.year}-${p.month}-${p.day}`
  const hms = `${p.hour}:${p.minute}:${p.second}`
  const offMin = Math.round((Date.parse(`${date}T${hms}Z`) - Math.floor(t / 1000) * 1000) / 60000)
  return { date, hms, offMin }
}
/** The instant of a wall date + time in a zone. */
function epochIn(date: string, hms: string, tz: string): number {
  const asUtc = Date.parse(`${date}T${hms}Z`)
  let t = asUtc - wallIn(asUtc, tz).offMin * 60000
  const o2 = wallIn(t, tz).offMin // the offset can differ on the far side of a DST change
  t = asUtc - o2 * 60000
  return t
}
/** ISO with the zone's offset, seconds included, like every other block time */
function isoIn(t: number, tz: string): string {
  const w = wallIn(t, tz)
  const o = Math.abs(w.offMin)
  return `${w.date}T${w.hms}${w.offMin < 0 ? '-' : '+'}${String(Math.floor(o / 60)).padStart(2, '0')}:${String(o % 60).padStart(2, '0')}`
}

/**
 * The dates a rule makes, in order, from the master's first date. `from` (optional) lets
 * never/until rules jump ahead instead of walking from the start (it may yield a little early).
 */
function* ruleDates(rule: RepeatRule, startDate: string, from?: string): Generator<string> {
  const interval = Math.max(1, Math.floor(rule.interval || 1))
  if (rule.freq === 'daily') {
    let k = 0
    if (from && from > startDate) k = Math.max(0, Math.floor(diffDays(from, startDate) / interval) - 1)
    for (let i = 0; i < 200_000; i++, k++) yield addDays(startDate, k * interval)
    return
  }
  const days = [...new Set((rule.byDay?.length ? rule.byDay : [weekday(startDate)]).filter((d) => d >= 0 && d <= 6))].sort((a, b) => monFirst(a) - monFirst(b))
  const monday = addDays(startDate, -monFirst(weekday(startDate)))
  let w = 0
  if (from && from > startDate) w = Math.max(0, Math.floor(diffDays(from, monday) / 7 / interval) - 1) * interval
  for (let i = 0; i < 100_000; i++, w += interval) {
    for (const d of days) {
      const date = addDays(monday, w * 7 + monFirst(d))
      if (date >= startDate) yield date
    }
  }
}

/** Every occurrence date of a master's rule from its start, stopping at `stopDate` (inclusive) or the rule's end. */
export function ruleDatesUntil(rule: RepeatRule, startDate: string, stopDate: string): string[] {
  const out: string[] = []
  const until = rule.ends.type === 'until' ? rule.ends.date : null
  const count = rule.ends.type === 'count' ? rule.ends.n : Infinity
  for (const d of ruleDates(rule, startDate)) {
    if (d > stopDate || (until && d > until) || out.length >= count) break
    out.push(d)
  }
  return out
}

/** "b1@2026-12-02" -> { masterId: 'b1', date: '2026-12-02' } for an occurrence made by expandRepeats. */
export function occurrenceRef(id: string): { masterId: string; date: string } | null {
  const m = /^(.+)@(\d{4}-\d{2}-\d{2})$/.exec(id)
  return m ? { masterId: m[1], date: m[2] } : null
}

/** Concrete occurrences of one master that touch [a, z). */
function occurrences(m: Block, a: number, z: number, detached: Set<string>): Block[] {
  const rule = m.repeat!
  const tz = rule.tz || SCHED_TZ
  const s0 = wallIn(ms(m.start), tz)
  const startDate = s0.date
  const time = s0.hms
  const len = Math.max(0, ms(m.end) - ms(m.start))
  const ex = new Set(rule.exdates ?? [])
  const until = rule.ends.type === 'until' ? rule.ends.date : null
  const count = rule.ends.type === 'count' ? Math.max(0, rule.ends.n) : Infinity
  // with no count we may start near the range (a block can run past midnight, so back off a few days)
  const from = count === Infinity ? wallIn(a - len - 2 * DAY_MS, tz).date : undefined
  const { repeat: _r, ...base } = m
  const out: Block[] = []
  let n = 0
  for (const date of ruleDates(rule, startDate, from)) {
    if (until && date > until) break
    if (n++ >= count) break
    const st = epochIn(date, time, tz)
    if (st >= z) break
    if (st + len <= a || ex.has(date) || detached.has(`${m.id}@${date}`)) continue
    out.push({ ...base, id: `${m.id}@${date}`, seriesId: m.id, recurrenceId: date, start: isoIn(st, tz), end: isoIn(st + len, tz) })
  }
  return out
}

/**
 * Concrete blocks that touch [rangeStart, rangeEnd): single blocks as they are, plus each
 * repeating master's occurrences in that window (ids "<masterId>@<YYYY-MM-DD>", with
 * seriesId = master id and recurrenceId = that date). Detached exceptions replace their
 * occurrence. Pure; works for any window (a weekly block with no end still shows in 2028).
 * Phase 7 reminders: expandRepeats(blocks, now, now + 48 * 3600_000).
 */
export function expandRepeats(blocks: Block[], rangeStart: string | number, rangeEnd: string | number): Block[] {
  const a = typeof rangeStart === 'number' ? rangeStart : ms(rangeStart)
  const z = typeof rangeEnd === 'number' ? rangeEnd : ms(rangeEnd)
  const detached = new Set(blocks.filter((b) => b.seriesId && b.recurrenceId && !b.repeat).map((b) => `${b.seriesId}@${b.recurrenceId}`))
  const out: Block[] = []
  for (const b of blocks) {
    if (b.repeat) out.push(...occurrences(b, a, z, detached))
    else if (ms(b.end) > a && ms(b.start) < z) out.push(b)
  }
  return out.sort((x, y) => ms(x.start) - ms(y.start))
}

/** Plain-English rule: "Every 2 weeks on Mon, Wed · forever". */
export function describeRepeat(rule: RepeatRule): string {
  const n = Math.max(1, rule.interval || 1)
  let head: string
  if (rule.freq === 'daily') head = n === 1 ? 'Every day' : `Every ${n} days`
  else {
    const days = [...new Set(rule.byDay ?? [])].sort((a, b) => monFirst(a) - monFirst(b))
    const weekdays = days.length === 5 && days.every((d) => d >= 1 && d <= 5)
    const list = days.length === 7 ? 'every day' : weekdays ? 'weekdays' : days.map((d) => DAY_SHORT[d]).join(', ')
    head = `${n === 1 ? 'Every week' : `Every ${n} weeks`}${list ? ` on ${list}` : ''}`
    if (n === 1 && weekdays) head = 'Every weekday (Mon–Fri)'
    if (n === 1 && days.length === 7) head = 'Every day'
  }
  const e = rule.ends
  const tail = e.type === 'never' ? 'forever' : e.type === 'until' ? `until ${shortDate(e.date)} ${e.date.slice(0, 4)}` : `${e.n} time${e.n === 1 ? '' : 's'}`
  return `${head} · ${tail}`
}

// ---------- editing a series: this one / this and following / all (pure, shared with jarvis-mcp) ----------

export type Scope = 'one' | 'following' | 'all'
/** An edit to apply to blocks.json: write `put` (replace by id or add), remove `del`. */
export interface SeriesEdit {
  put: Block[]
  del: string[]
}

/** Apply a SeriesEdit to a list (for code that writes the whole file, like jarvis-mcp). */
export function applyEdit(blocks: Block[], e: SeriesEdit, stamp: string): Block[] {
  const puts = new Map(e.put.map((b) => [b.id, { ...b, updated: stamp }]))
  const dels = new Set(e.del)
  const have = new Set(blocks.map((b) => b.id))
  return [...blocks.filter((b) => !dels.has(b.id)).map((b) => puts.get(b.id) ?? b), ...[...puts.values()].filter((b) => !have.has(b.id))]
}

const shiftDate = (d: string, days: number) => addDays(d, days)
const shiftDays = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86400000)

/** The master and the occurrence (start/end as on screen) behind an occurrence id "<master>@<date>". */
export function findOccurrence(blocks: Block[], id: string): { master: Block; date: string; start: string; end: string } | null {
  const ref = occurrenceRef(id)
  const master = ref && blocks.find((b) => b.id === ref.masterId && b.repeat)
  if (!ref || !master) return null
  const day = ms(iso(ref.date, '00:00'))
  const o = expandRepeats([master], day - DAY_MS, day + 2 * DAY_MS).find((x) => x.id === id)
  return o ? { master, date: ref.date, start: o.start, end: o.end } : null
}

const withEx = (r: RepeatRule, dates: string[]): RepeatRule => ({ ...r, exdates: [...new Set([...(r.exdates ?? []), ...dates])].sort() })

/** The rule cut so its last occurrence is before `date`. */
function endBefore(master: Block, date: string): RepeatRule {
  const r = master.repeat!
  const before = addDays(date, -1)
  if (r.ends.type === 'count') {
    const n = ruleDatesUntil(r, wall(master.start).date, before).length
    return { ...r, ends: { type: 'count', n }, exdates: (r.exdates ?? []).filter((d) => d < date) }
  }
  const until = r.ends.type === 'until' && r.ends.date < before ? r.ends.date : before
  return { ...r, ends: { type: 'until', date: until }, exdates: (r.exdates ?? []).filter((d) => d < date) }
}

/** The rest of the rule from `date` on, for a new master starting there. */
function restFrom(master: Block, date: string): RepeatRule {
  const r = master.repeat!
  const ex = (r.exdates ?? []).filter((d) => d >= date)
  if (r.ends.type === 'count') {
    const used = ruleDatesUntil(r, wall(master.start).date, addDays(date, -1)).length
    return { ...r, ends: { type: 'count', n: Math.max(1, r.ends.n - used) }, exdates: ex }
  }
  return { ...r, exdates: ex }
}

/** Move a rule's weekdays/exdates by a whole number of days (dragging the series to another day). */
function shiftRule(r: RepeatRule, days: number): RepeatRule {
  if (!days) return r
  return {
    ...r,
    byDay: r.byDay?.map((d) => (((d + days) % 7) + 7) % 7),
    exdates: r.exdates?.map((d) => shiftDate(d, days)),
    ends: r.ends.type === 'until' ? { type: 'until', date: shiftDate(r.ends.date, days) } : r.ends,
  }
}

/**
 * Change a block. For one occurrence of a repeating series (id "<master>@<date>"):
 * 'one' = skip that date on the master + a detached copy with the change;
 * 'following' = end the old rule the day before + a new master from here;
 * 'all' = change the master (a time change moves the whole series by the same amount).
 * Pure: returns the blocks to write (`put`, by id) and the ids to remove (`del`).
 */
export function seriesUpdate(blocks: Block[], id: string, patch: Partial<Block>, scope: Scope, newId: () => string): SeriesEdit | null {
  const occ = findOccurrence(blocks, id)
  if (!occ) {
    const target = blocks.find((b) => b.id === id)
    if (!target) return null
    // a routine block that is edited becomes Sahaj's own, so it no longer looks like the default
    return { put: [{ ...target, ...patch }], del: [] }
  }
  const { master, date } = occ
  const { repeat: _r, ...plain } = master
  const start = patch.start ?? occ.start
  const end = patch.end ?? occ.end
  if (scope === 'one') {
    const own: Block = { ...plain, ...patch, repeat: null, id: newId(), seriesId: master.id, recurrenceId: date, start, end }
    return { put: [{ ...master, repeat: withEx(master.repeat!, [date]) }, own], del: [] }
  }
  const first = wall(master.start).date
  if (scope === 'following' && date > first) {
    const fresh: Block = { ...plain, ...patch, id: newId(), seriesId: null, recurrenceId: null, start, end, repeat: patch.repeat === undefined ? restFrom(master, date) : patch.repeat }
    const days = shiftDays(date, wall(start).date)
    if (fresh.repeat && patch.repeat === undefined) fresh.repeat = shiftRule(fresh.repeat, days)
    const moved = blocks.filter((b) => b.seriesId === master.id && b.recurrenceId && b.recurrenceId >= date && !b.repeat).map((b) => ({ ...b, seriesId: fresh.id }))
    return { put: [{ ...master, repeat: endBefore(master, date) }, fresh, ...moved], del: [] }
  }
  // all (or "following" from the very first one)
  const dStart = ms(start) - ms(occ.start)
  const dEnd = ms(end) - ms(occ.end)
  const nStart = toPerthIso(ms(master.start) + dStart)
  const days = shiftDays(wall(master.start).date, wall(nStart).date)
  const { start: _s, end: _e, ...rest } = patch
  const repeat = patch.repeat === undefined ? shiftRule(master.repeat!, days) : patch.repeat
  const kids = days ? blocks.filter((b) => b.seriesId === master.id && b.recurrenceId && !b.repeat).map((b) => ({ ...b, recurrenceId: shiftDate(b.recurrenceId!, days) })) : []
  return { put: [{ ...master, ...rest, start: nStart, end: toPerthIso(ms(master.end) + dEnd), repeat }, ...kids], del: [] }
}

/**
 * Delete a block. For one occurrence of a series: 'one' skips that date, 'following' ends
 * the rule the day before, 'all' removes the master and its detached copies.
 */
export function seriesDelete(blocks: Block[], id: string, scope: Scope): SeriesEdit | null {
  const occ = findOccurrence(blocks, id)
  const target = occ?.master ?? blocks.find((b) => b.id === id)
  if (!target) return null
  if (occ && scope === 'one') return { put: [{ ...target, repeat: withEx(target.repeat!, [occ.date]) }], del: [] }
  if (occ && scope === 'following' && occ.date > wall(target.start).date) {
    const later = blocks.filter((b) => b.seriesId === target.id && b.recurrenceId && b.recurrenceId >= occ.date && !b.repeat).map((b) => b.id)
    return { put: [{ ...target, repeat: endBefore(target, occ.date) }], del: later }
  }
  const kids = target.repeat ? blocks.filter((b) => b.seriesId === target.id && !b.repeat).map((b) => b.id) : []
  return { put: [], del: [target.id, ...kids] }
}


// ---------- migration: old copied-out series -> one master with a rule ----------

const sigOf = (b: Block) =>
  JSON.stringify([b.title, b.category, b.color ?? null, b.note ?? null, [...(b.pins ?? [])].sort(), b.source, b.templateId ?? null, b.allDay ?? false, b.location ?? null, b.remindMin, wall(b.start).hm, ms(b.end) - ms(b.start)])

/** The simplest rule whose dates from first to last cover every date given; missing days become exdates. */
function fitRule(dates: string[]): RepeatRule | null {
  const first = dates[0]
  const last = dates[dates.length - 1]
  const have = new Set(dates)
  const wds = [...new Set(dates.map(weekday))].sort()
  const cands: RepeatRule[] = []
  const ends: RepeatEnds = { type: 'until', date: last }
  if (wds.length === 7) cands.push({ freq: 'daily', interval: 1, ends, tz: SCHED_TZ })
  for (const interval of [1, 2]) cands.push({ freq: 'weekly', interval, byDay: wds, ends, tz: SCHED_TZ })
  let best: { rule: RepeatRule; extra: string[] } | null = null
  for (const rule of cands) {
    const made = ruleDatesUntil(rule, first, last)
    if (!dates.every((d) => made.includes(d))) continue
    const extra = made.filter((d) => !have.has(d))
    if (!best || extra.length < best.extra.length) best = { rule, extra }
  }
  // too many gaps means it was not really one series: leave it alone
  if (!best || best.extra.length > dates.length) return null
  return best.extra.length ? { ...best.rule, exdates: best.extra } : best.rule
}

/**
 * Older data copied each repeat out as its own block (up to 400) sharing `seriesId`.
 * Collapse each such series into one master with a rule. Copies that were edited on their
 * own stay as they are, as detached exceptions (seriesId = master id, recurrenceId = their
 * date when they sit on a skipped day). A series that doesn't fit a rule exactly is left
 * untouched, so no block is ever lost. Pure and idempotent (running it twice changes nothing),
 * and deterministic, so two devices migrating the same data get identical results.
 */
export function migrateSeries(blocks: Block[]): Block[] {
  const masters = new Set(blocks.filter((b) => b.repeat).map((b) => b.id))
  const groups = new Map<string, Block[]>()
  for (const b of blocks) {
    if (!b.seriesId || b.repeat || masters.has(b.seriesId) || b.source === 'routine') continue
    groups.set(b.seriesId, [...(groups.get(b.seriesId) ?? []), b])
  }
  const drop = new Set<string>()
  const replace = new Map<string, Block>()
  for (const members of groups.values()) {
    if (members.length < 2) continue
    const bySig = new Map<string, Block[]>()
    for (const b of members) bySig.set(sigOf(b), [...(bySig.get(sigOf(b)) ?? []), b])
    const made: { master: Block; size: number }[] = []
    for (const g of bySig.values()) {
      if (g.length < 2) continue
      const sorted = [...g].sort((x, y) => ms(x.start) - ms(y.start) || (x.id < y.id ? -1 : 1))
      const dates = sorted.map((b) => wall(b.start).date)
      if (new Set(dates).size !== dates.length) continue // two on one day: not a simple series
      const rule = fitRule(dates)
      if (!rule) continue
      const first = sorted[0]
      const updated = sorted.reduce((m, b) => (b.updated > m ? b.updated : m), first.updated)
      const master: Block = { ...first, seriesId: null, recurrenceId: null, repeat: rule, updated }
      // check: the rule gives back exactly these blocks
      const back = expandRepeats([master], ms(first.start), ms(sorted[sorted.length - 1].end) + 1)
      if (back.length !== sorted.length || back.some((o, i) => ms(o.start) !== ms(sorted[i].start) || ms(o.end) !== ms(sorted[i].end))) continue
      replace.set(first.id, master)
      for (const b of sorted.slice(1)) drop.add(b.id)
      made.push({ master, size: sorted.length })
    }
    if (!made.length) continue
    // the biggest new master is "the" series; everything else in it becomes its exception
    const main = made.reduce((m, x) => (x.size > m.size ? x : m)).master
    const skipped = new Set(main.repeat!.exdates ?? [])
    for (const b of members) {
      if (drop.has(b.id) || replace.has(b.id)) continue
      const date = wall(b.start).date
      replace.set(b.id, { ...b, seriesId: main.id, recurrenceId: skipped.has(date) ? date : (b.recurrenceId ?? null) })
    }
  }
  if (!drop.size && !replace.size) return blocks
  return blocks.filter((b) => !drop.has(b.id)).map((b) => replace.get(b.id) ?? b)
}

// ---------- overlap maths ----------

type Span = [number, number]

function union(spans: Span[]): Span[] {
  const s = [...spans].sort((a, b) => a[0] - b[0])
  const out: Span[] = []
  for (const x of s) {
    const last = out[out.length - 1]
    if (last && x[0] <= last[1]) last[1] = Math.max(last[1], x[1])
    else out.push([...x])
  }
  return out
}

/** Hours per category in [from, to), counting overlapping blocks of one category once. */
export function hoursByCategory(blocks: Block[], from: string, to: string, opts: { skip?: string[] } = {}): { category: string; hours: number }[] {
  const a = ms(from)
  const z = ms(to)
  const by = new Map<string, Span[]>()
  for (const b of blocks) {
    if (b.allDay || opts.skip?.includes(b.category)) continue
    const s = Math.max(ms(b.start), a)
    const e = Math.min(ms(b.end), z)
    if (e <= s) continue
    by.set(b.category, [...(by.get(b.category) ?? []), [s, e]])
  }
  return [...by.entries()]
    .map(([category, spans]) => ({ category, hours: Math.round((union(spans).reduce((t, [s, e]) => t + (e - s), 0) / 3600_000) * 100) / 100 }))
    .sort((x, y) => y.hours - x.hours)
}

export interface Slot {
  start: string
  end: string
  minutes: number
}

/**
 * Free time between `from` and `to`: gaps between busy blocks, inside waking hours
 * (default 07:00–22:00 Perth), at least `minMinutes` long. Every block counts as busy.
 */
export function findFreeTime(
  blocks: Block[],
  from: string,
  to: string,
  opts: { minMinutes?: number; dayStart?: string; dayEnd?: string } = {},
): Slot[] {
  const min = opts.minMinutes ?? 30
  const ds = opts.dayStart ?? '07:00'
  const de = opts.dayEnd ?? '22:00'
  const a = ms(from)
  const z = ms(to)
  const busy = union(blocks.filter((b) => !b.allDay).map((b) => [ms(b.start), ms(b.end)] as Span).filter(([s, e]) => e > a && s < z))
  const out: Slot[] = []
  for (let d = wall(a).date; d <= wall(z - 1).date; d = addDays(d, 1)) {
    let s = Math.max(ms(iso(d, ds)), a)
    const e = Math.min(ms(iso(d, de)), z)
    if (e <= s) continue
    for (const [bs, be] of busy) {
      if (be <= s || bs >= e) continue
      if (bs > s) out.push({ start: toPerthIso(s), end: toPerthIso(bs), minutes: (bs - s) / 60000 })
      s = Math.max(s, be)
      if (s >= e) break
    }
    if (e > s) out.push({ start: toPerthIso(s), end: toPerthIso(e), minutes: (e - s) / 60000 })
  }
  return out.filter((x) => x.minutes >= min)
}

/**
 * Plan `totalMinutes` of work into free slots before a deadline, in chunks of at most
 * `chunk` minutes (default 90), earliest first. Returns the proposed blocks' times only.
 */
export function planInFreeTime(free: Slot[], totalMinutes: number, chunk = 90, minChunk = 30): Slot[] {
  const out: Slot[] = []
  let left = totalMinutes
  for (const f of free) {
    let s = ms(f.start)
    const e = ms(f.end)
    while (left > 0 && e - s >= minChunk * 60000) {
      const len = Math.min(chunk, left, (e - s) / 60000)
      if (len < Math.min(minChunk, left)) break
      out.push({ start: toPerthIso(s), end: toPerthIso(s + len * 60000), minutes: len })
      left -= len
      s += len * 60000 + 15 * 60000 // 15-minute buffer between chunks
    }
    if (left <= 0) break
  }
  return out
}

/** The block happening at `t`, preferring non-routine, and when it ends. */
export function currentBlock(blocks: Block[], t: number): Block | null {
  const now = blocks.filter((b) => !b.allDay && ms(b.start) <= t && t < ms(b.end))
  return now.find((b) => b.source !== 'routine') ?? now[0] ?? null
}

export function nextBlock(blocks: Block[], t: number): Block | null {
  return [...blocks].filter((b) => !b.allDay && ms(b.start) > t).sort((a, b) => ms(a.start) - ms(b.start))[0] ?? null
}

/** Blocks that touch Perth date `date`. */
export function blocksOn(blocks: Block[], date: string): Block[] {
  const a = ms(iso(date, '00:00'))
  const z = a + 86400_000
  return blocks.filter((b) => ms(b.end) > a && ms(b.start) < z).sort((x, y) => ms(x.start) - ms(y.start))
}

/** Standard week: turn this week's own blocks into template items (routine and lessons left out). */
export function weekToTemplate(blocks: Block[], weekStart: string, newId: () => string, stamp: string): TemplateItem[] {
  const a = ms(iso(weekStart, '00:00'))
  const z = a + 7 * 86400_000
  return blocks
    .filter((b) => (b.source === 'app' || b.source === 'jarvis') && ms(b.start) >= a && ms(b.start) < z)
    .map((b) => {
      const s = wall(b.start)
      const e = wall(b.end)
      return { id: newId(), title: b.title, category: b.category, day: weekday(s.date), start: s.hm, end: e.date === s.date ? e.hm : '23:59', color: b.color ?? null, updated: stamp }
    })
}

/** Stamp the standard week onto the week starting `weekStart`. Skips items already applied there. */
export function applyTemplate(items: TemplateItem[], weekStart: string, existing: Block[], newId: () => string, stamp: string): Block[] {
  const out: Block[] = []
  for (const it of items) {
    const date = addDays(weekStart, (it.day + 6) % 7)
    const start = iso(date, it.start)
    if (existing.some((b) => b.templateId === it.id && b.start === start)) continue
    out.push({ id: newId(), title: it.title, category: it.category, start, end: iso(date, it.end), source: 'app', templateId: it.id, color: it.color ?? null, updated: stamp })
  }
  return out
}

export const thisWeek = () => startOfWeek(todayPerth())
