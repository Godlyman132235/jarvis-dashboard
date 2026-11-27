// Schedule logic with no browser APIs, so the app, jarvis-mcp and jobs/ all share it.
// Perth has no daylight saving: every time is stored as ISO with +08:00.
import { addDays, todayPerth, weekday } from './dates'

export const OFFSET = '+08:00'

/** jarvis-data schedule/blocks.json item */
export interface Block {
  id: string
  title: string
  category: string
  start: string
  end: string
  source: 'app' | 'jarvis' | 'reconnect' | 'routine'
  templateId?: string | null
  seriesId?: string | null
  color?: string | null
  note?: string | null
  pins?: string[]
  updated: string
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

/** Routine blocks for each night/day from `from` (inclusive) for `days` days. Deterministic ids. */
export function routineBlocks(from: string, days: number): Block[] {
  const out: Block[] = []
  const mk = (kind: string, title: string, category: string, date: string, s: string, eDate: string, e: string): Block => ({
    id: `routine-${kind}-${date}`,
    title,
    category,
    start: iso(date, s),
    end: iso(eDate, e),
    source: 'routine',
    templateId: null,
    updated: ROUTINE_STAMP,
  })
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

/** Which routine period covers an instant (for quiet hours later). */
export function routineAt(t: number): Block | null {
  const d = wall(t).date
  return routineBlocks(addDays(d, -1), 2).find((b) => ms(b.start) <= t && t < ms(b.end)) ?? null
}

// ---------- repeats ----------

export type RepeatKind = 'daily' | 'weekdays' | 'weekly' | 'fortnightly'

/** Copies of `b` repeating until `until` (inclusive date), all sharing seriesId. The first copy is `b` itself. */
export function expandRepeat(b: Block, kind: RepeatKind, until: string, newId: () => string, stamp: string): Block[] {
  const seriesId = b.seriesId ?? `s${b.id}`
  const first = { ...b, seriesId, updated: stamp }
  const out = [first]
  const startW = wall(b.start)
  const len = ms(b.end) - ms(b.start)
  const step = kind === 'weekly' ? 7 : kind === 'fortnightly' ? 14 : 1
  for (let d = addDays(startW.date, step), n = 0; d <= until && n < 400; d = addDays(d, step), n++) {
    if (kind === 'weekdays' && (weekday(d) === 0 || weekday(d) === 6)) continue
    const s = iso(d, startW.hm)
    out.push({ ...b, id: newId(), seriesId, start: s, end: toPerthIso(ms(s) + len), updated: stamp })
  }
  return out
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
    if (opts.skip?.includes(b.category)) continue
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
  const busy = union(blocks.map((b) => [ms(b.start), ms(b.end)] as Span).filter(([s, e]) => e > a && s < z))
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
  const now = blocks.filter((b) => ms(b.start) <= t && t < ms(b.end))
  return now.find((b) => b.source !== 'routine') ?? now[0] ?? null
}

export function nextBlock(blocks: Block[], t: number): Block | null {
  return [...blocks].filter((b) => ms(b.start) > t).sort((a, b) => ms(a.start) - ms(b.start))[0] ?? null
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
