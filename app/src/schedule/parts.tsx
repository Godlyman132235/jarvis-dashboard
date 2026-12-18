import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { addDays, DAY_LETTER, diffDays, prettyTime, QUARTER_HOURS, shortDate, weekday } from '../lib/dates'
import {
  describeRepeat,
  durationMin,
  expandRepeats,
  hmToMin,
  hoursByCategory,
  iso,
  minToHm,
  occurrenceRef,
  REMIND_DEFAULT,
  ruleFromKind,
  wall,
  type Block,
  type Pin,
  type RepeatEnds,
  type RepeatRule,
} from '../lib/schedule'
import {
  addBlock,
  deleteBlock,
  restoreBlocks,
  updateBlock,
  useStore,
  type Scope,
} from '../lib/store'
import { CloseButton } from '../ui/CloseButton'
import { Trash } from '../ui/icons'
import { toast } from '../ui/Toast'
import { usePingsOn } from '../lib/pings'

export function catColor(cats: { name: string; color: string }[], b: Pick<Block, 'category' | 'color'>): string {
  return b.color ?? cats.find((c) => c.name === b.category)?.color ?? '#93adb8'
}

export interface Draft {
  id: string | null // null = not saved yet; "<master>@<date>" = one occurrence of a series
  title: string
  category: string
  date: string
  start: string
  end: string
  color: string | null
  note: string
  pins: string[]
  allDay: boolean
  /** all-day blocks: how many days (1 = just this day) */
  days?: number
  location: string
  /** minutes before start; null = no reminder */
  remindMin: number | null
  repeat: RepeatRule | null
}

export const draftFrom = (b: Block, rule: RepeatRule | null = b.repeat ?? null): Draft => {
  const s = wall(b.start)
  const e = wall(b.end)
  return {
    id: b.id, title: b.title, category: b.category, date: s.date, start: s.hm, end: e.hm, color: b.color ?? null, note: b.note ?? '', pins: b.pins ?? [],
    allDay: !!b.allDay, days: b.allDay ? Math.max(1, diffDays(e.date, s.date)) : 1, location: b.location ?? '',
    remindMin: b.remindMin === undefined ? REMIND_DEFAULT : b.remindMin, repeat: rule,
  }
}

/** Undo for everything on this page: the toast's Undo and the z key use the same last step. */
let lastUndo: (() => void) | null = null
export function remember(label: string, undo: () => void) {
  lastUndo = undo
  toast(label, { label: 'Undo', run: () => runUndo() })
}
export function runUndo() {
  const u = lastUndo
  lastUndo = null
  if (u) {
    u()
    toast('Undone')
  }
}

function ScopeChoice({ onPick, verb, allowOne = true }: { onPick: (s: Scope) => void; verb: string; allowOne?: boolean }) {
  return (
    <div className="grid gap-1.5 rounded-lg border border-arc/40 bg-dim-arc/30 p-3" role="group" aria-label={`${verb} which blocks?`}>
      <p className="m-0 text-[13px]">This block repeats. {verb}:</p>
      <div className="flex flex-wrap gap-1.5">
        {allowOne && <button type="button" autoFocus className="btn min-h-8! text-[12.5px]" onClick={() => onPick('one')}>This block</button>}
        <button type="button" autoFocus={!allowOne} className="btn min-h-8! text-[12.5px]" onClick={() => onPick('following')}>This and following</button>
        <button type="button" className="btn min-h-8! text-[12.5px]" onClick={() => onPick('all')}>All in the series</button>
      </div>
      {!allowOne && <p className="m-0 text-[11.5px] text-faint">A new repeat rule can't apply to one block on its own.</p>}
    </div>
  )
}

type Preset = 'none' | 'daily' | 'weekdays' | 'weekly' | 'custom'
const PRESETS: { id: Preset; label: string }[] = [
  { id: 'none', label: "Doesn't repeat" },
  { id: 'daily', label: 'Daily' },
  { id: 'weekdays', label: 'Weekdays' },
  { id: 'weekly', label: 'Weekly' },
  { id: 'custom', label: 'Custom' },
]
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MON_FIRST = [1, 2, 3, 4, 5, 6, 0]
const REMIND: { v: number | null; label: string }[] = [
  { v: null, label: 'No reminder' },
  { v: 0, label: 'When it starts' },
  { v: 5, label: '5 min before' },
  { v: 10, label: '10 min before' },
  { v: 15, label: '15 min before' },
  { v: 30, label: '30 min before' },
  { v: 60, label: '1 hour before' },
]

function presetOf(r: RepeatRule | null, date: string): Preset {
  if (!r) return 'none'
  const days = [...(r.byDay ?? [])].sort().join()
  if (r.interval !== 1) return 'custom'
  if (r.freq === 'daily') return 'daily'
  if (days === '1,2,3,4,5') return 'weekdays'
  if (days === String(weekday(date))) return 'weekly'
  return 'custom'
}

/** One chip-style choice that is a real radio underneath (arrow keys, screen readers). */
function Choice({ name, checked, onChange, children }: { name: string; checked: boolean; onChange: () => void; children: React.ReactNode }) {
  return (
    <label className={`relative inline-flex min-h-8 cursor-pointer items-center rounded-full border px-3 text-[12.5px] pointer-coarse:min-h-11 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-arc-hot ${checked ? 'border-arc/70 bg-dim-arc/40 text-ink' : 'border-rule text-mute hover:text-ink'}`}>
      <input type="radio" name={name} checked={checked} onChange={onChange} className="sr-only" />
      {children}
    </label>
  )
}

/** Repeat: presets, then (Custom) every N days/weeks, weekdays, and how it ends. */
function RepeatField({ date, rule, onChange }: { date: string; rule: RepeatRule | null; onChange: (r: RepeatRule | null) => void }) {
  const [custom, setCustom] = useState(() => presetOf(rule, date) === 'custom')
  const preset = custom ? 'custom' : presetOf(rule, date)
  const ends: RepeatEnds = rule?.ends ?? { type: 'never' }
  const pick = (p: Preset) => {
    setCustom(p === 'custom')
    if (p === 'none') return onChange(null)
    if (p === 'custom') return onChange(rule ?? ruleFromKind('weekly', date, ends))
    onChange({ ...ruleFromKind(p, date, ends), exdates: rule?.exdates })
  }
  const set = (p: Partial<RepeatRule>) => rule && onChange({ ...rule, ...p })
  const toggleDay = (d: number) => {
    if (!rule) return
    const on = new Set(rule.byDay ?? [weekday(date)])
    if (on.has(d)) on.delete(d)
    else on.add(d)
    if (!on.size) return // at least one day
    set({ byDay: [...on].sort() })
  }
  const until = ends.type === 'until' ? ends.date : addDays(date, 56)
  const count = ends.type === 'count' ? ends.n : 10
  return (
    <fieldset className="mx-0 grid gap-2 border-0 p-0">
      <legend className="mb-1.5 p-0 text-[12px] text-mute">Repeat</legend>
      <div className="flex flex-wrap gap-1.5">
        {PRESETS.map((p) => (
          <Choice key={p.id} name="blk-repeat" checked={preset === p.id} onChange={() => pick(p.id)}>{p.label}</Choice>
        ))}
      </div>
      {rule && (
        <div className="grid gap-3 rounded-lg border border-rule bg-white/[0.02] p-3">
          {preset === 'custom' && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-mute">
                <label htmlFor="blk-every">Every</label>
                <input id="blk-every" type="number" min={1} max={52} inputMode="numeric" className="field num w-16! px-2! text-[13px]"
                  value={rule.interval} onChange={(e) => set({ interval: Math.min(52, Math.max(1, Math.floor(Number(e.target.value) || 1))) })} />
                <label className="sr-only" htmlFor="blk-freq">Unit</label>
                <select id="blk-freq" className="field w-auto! py-1.5! text-[13px]" value={rule.freq}
                  onChange={(e) => set(e.target.value === 'daily' ? { freq: 'daily', byDay: undefined } : { freq: 'weekly', byDay: rule.byDay?.length ? rule.byDay : [weekday(date)] })}>
                  <option value="daily">{rule.interval === 1 ? 'day' : 'days'}</option>
                  <option value="weekly">{rule.interval === 1 ? 'week' : 'weeks'}</option>
                </select>
              </div>
              {rule.freq === 'weekly' && (
                <div className="grid gap-1.5">
                  <span id="blk-on" className="text-[12px] text-mute">On</span>
                  <div className="flex gap-1" role="group" aria-labelledby="blk-on">
                    {MON_FIRST.map((d) => {
                      const on = (rule.byDay ?? [weekday(date)]).includes(d)
                      return (
                        <button key={d} type="button" aria-pressed={on} aria-label={DAY_LONG[d]} onClick={() => toggleDay(d)}
                          className={`num grid h-8 w-8 place-items-center rounded-full border text-[12px] pointer-coarse:h-10 pointer-coarse:w-10 ${on ? 'border-arc bg-arc text-[#021016]' : 'border-rule text-mute hover:text-ink'}`}>
                          {DAY_LETTER[d]}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </>
          )}
          <fieldset className="m-0 grid gap-1.5 border-0 p-0">
            <legend className="mb-1 p-0 text-[12px] text-mute">Ends</legend>
            <label className="flex min-h-8 items-center gap-2 text-[13px]">
              <input type="radio" name="blk-ends" className="accent-[#1ccbe8]" checked={ends.type === 'never'} onChange={() => set({ ends: { type: 'never' } })} />
              Forever
            </label>
            <div className="flex min-h-8 items-center gap-2 text-[13px]">
              <input id="blk-ends-until" type="radio" name="blk-ends" className="accent-[#1ccbe8]" checked={ends.type === 'until'} onChange={() => set({ ends: { type: 'until', date: until } })} />
              <label htmlFor="blk-ends-until" className="w-16">On</label>
              <input type="date" aria-label="Last day" className="field num w-auto! px-2! text-[13px] disabled:opacity-40" min={date} value={until} disabled={ends.type !== 'until'}
                onChange={(e) => e.target.value && set({ ends: { type: 'until', date: e.target.value } })} />
            </div>
            <div className="flex min-h-8 items-center gap-2 text-[13px]">
              <input id="blk-ends-count" type="radio" name="blk-ends" className="accent-[#1ccbe8]" checked={ends.type === 'count'} onChange={() => set({ ends: { type: 'count', n: count } })} />
              <label htmlFor="blk-ends-count" className="w-16">After</label>
              <input type="number" min={1} max={999} inputMode="numeric" aria-label="Number of times" className="field num w-16! px-2! text-[13px] disabled:opacity-40" value={count} disabled={ends.type !== 'count'}
                onChange={(e) => set({ ends: { type: 'count', n: Math.min(999, Math.max(1, Math.floor(Number(e.target.value) || 1))) } })} />
              <span className="text-mute">times</span>
            </div>
          </fieldset>
          <p className="m-0 flex items-center gap-1.5 text-[12.5px] text-ink" aria-live="polite">
            <span aria-hidden className="text-arc-hot">↻</span>
            {describeRepeat(rule)}
          </p>
        </div>
      )}
    </fieldset>
  )
}

/** Side-panel editor for one block (new or existing). */
export function BlockEditor({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const pings = usePingsOn() // Discord reminders: on in Jarvis; in the friend's copy once he set up Discord
  const cats = useStore((s) => s.schedCats)
  const pins = useStore((s) => s.pins)
  const blocks = useStore((s) => s.blocks)
  const ref = draft.id ? occurrenceRef(draft.id) : null
  const master = ref ? blocks.find((b) => b.id === ref.masterId && b.repeat) : undefined
  const block = draft.id ? (master ?? blocks.find((b) => b.id === draft.id)) : undefined
  const series = !!master // one occurrence of a repeating series
  const [d, setD] = useState(draft)
  const [ask, setAsk] = useState<null | 'save' | 'delete'>(null)
  useEffect(() => {
    setD(draft)
    setAsk(null)
  }, [draft])
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const routine = block?.source === 'routine'
  const endsNextDay = hmToMin(d.end) <= hmToMin(d.start)
  const len = (hmToMin(d.end) - hmToMin(d.start) + (endsNextDay ? 1440 : 0)) / 60
  const ruleChanged = JSON.stringify(d.repeat) !== JSON.stringify(draft.repeat)

  const fields = (): Partial<Block> => ({
    title: d.title.trim() || 'Untitled',
    category: d.category,
    start: iso(d.date, d.allDay ? '00:00' : d.start),
    end: d.allDay ? iso(addDays(d.date, Math.max(1, d.days ?? 1)), '00:00') : iso(endsNextDay ? addDays(d.date, 1) : d.date, d.end),
    allDay: d.allDay,
    location: d.location.trim() || null,
    remindMin: d.remindMin,
    color: d.color,
    note: d.note.trim() || null,
    pins: d.pins,
    repeat: d.repeat,
  })

  const save = (scope: Scope = 'one') => {
    const f = fields()
    if (!d.id) {
      const b = addBlock(f as Omit<Block, 'id' | 'updated' | 'source'>)
      remember(b.repeat ? `Added ${b.title}, ${describeRepeat(b.repeat).toLowerCase()}` : `Added ${b.title}`, () => restoreBlocks({ prev: [], added: [b.id] }))
    } else {
      // a detached copy never repeats; for the series, an unchanged rule follows any day move
      const patch = series && (scope === 'one' || !ruleChanged) ? (({ repeat: _r, ...rest }) => rest)(f) : { ...f, ...(d.repeat && !series ? { seriesId: null, recurrenceId: null } : {}) }
      const ch = updateBlock(d.id, patch, scope)
      remember(`Saved ${d.title.trim() || 'block'}`, () => restoreBlocks(ch))
    }
    onClose()
  }
  const del = (scope: Scope = 'one') => {
    if (!d.id) return onClose()
    const ch = deleteBlock(d.id, scope)
    const word = scope === 'all' && series ? `Deleted every ${d.title}` : scope === 'following' && series ? `Deleted ${d.title} from ${shortDate(d.date)} on` : `Deleted ${d.title}`
    remember(word, () => restoreBlocks(ch))
    onClose()
  }

  return (
    <motion.form
      key={d.id ?? 'new'}
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.22 }}
      className="space-y-4"
      aria-label={d.id ? `Edit ${draft.title || 'block'}` : 'New block'}
      onSubmit={(e) => {
        e.preventDefault()
        if (series) setAsk('save')
        else save()
      }}
      onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), ask ? setAsk(null) : onClose())}
    >
      <div className="flex items-start gap-2">
        <span className="mt-2 h-3 w-3 shrink-0 rounded-full" style={{ background: catColor(cats, d) }} aria-hidden />
        <label className="sr-only" htmlFor="blk-title">Title</label>
        <input
          id="blk-title"
          autoFocus={typeof matchMedia === 'undefined' || !matchMedia('(pointer: coarse)').matches}
          autoComplete="off"
          className="field border-transparent! bg-transparent! px-1! text-[19px] font-medium"
          placeholder="What's this time for?"
          value={d.title}
          onChange={(e) => set({ title: e.target.value })}
        />
        <CloseButton onClick={onClose} />
      </div>
      {routine && (
        <p className="m-0 rounded-lg border border-rule bg-white/[0.02] px-3 py-2 text-[12.5px] text-mute">
          Part of your routine (from your quiet hours). Changes here apply to this day only.
        </p>
      )}

      <div className="grid gap-2">
        {/* Day on its own row: three date/time pickers don't fit side by side in the 320px side panel */}
        <div className="grid grid-cols-2 gap-2">
          <label className="col-span-2 grid gap-1 text-[12px] text-mute">
            Day
            <input type="date" className="field num min-w-0 px-2! text-[13px]" value={d.date} onChange={(e) => e.target.value && set({ date: e.target.value })} />
          </label>
          {!d.allDay && (
            <>
              <label className="grid gap-1 text-[12px] text-mute">
                From
                <TimeSelect value={d.start} onChange={(start) => set({ start })} />
              </label>
              <label className="grid gap-1 text-[12px] text-mute">
                To
                <TimeSelect value={d.end} onChange={(end) => set({ end })} />
              </label>
            </>
          )}
        </div>
        <div className="flex items-center gap-3">
          <label className="flex min-h-8 cursor-pointer items-center gap-2 text-[12.5px] text-mute">
            <input type="checkbox" role="switch" checked={d.allDay} onChange={(e) => set({ allDay: e.target.checked })} className="peer sr-only" />
            <span aria-hidden className="relative h-[18px] w-8 rounded-full border border-rule bg-white/[0.04] transition-colors peer-checked:border-arc peer-checked:bg-arc/80 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-arc-hot after:absolute after:top-[2px] after:left-[2px] after:h-3 after:w-3 after:rounded-full after:bg-ink after:transition-transform peer-checked:after:translate-x-[14px]" />
            All day
          </label>
          {!d.allDay && (
            <span className="num ml-auto text-[11.5px] text-faint">
              {Math.round(len * 100) / 100} h{endsNextDay ? ', ends the next day' : ''}
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-1.5">
        <span className="text-[12px] text-mute">Category</span>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Category">
          {cats.map((c) => {
            const on = d.category === c.name
            return (
              <button
                key={c.id ?? c.name}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => set({ category: c.name })}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] ${on ? 'text-ink' : 'border-rule text-mute hover:text-ink'}`}
                style={on ? { borderColor: c.color, background: `${c.color}26` } : undefined}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: c.color }} aria-hidden />
                {c.name}
              </button>
            )
          })}
        </div>
      </div>

      <label className="grid gap-1 text-[12px] text-mute">
        Where
        <input className="field text-[13.5px]" autoComplete="off" placeholder="Room, gym, address…" value={d.location} onChange={(e) => set({ location: e.target.value })} />
      </label>

      {!routine && <RepeatField key={d.id ?? 'new'} date={d.date} rule={d.repeat} onChange={(repeat) => set({ repeat })} />}

      {pings && !routine && !d.allDay && (
        <label className="grid gap-1 text-[12px] text-mute">
          Reminder
          <select className="field py-1.5! text-[13px]" value={d.remindMin === null ? '' : String(d.remindMin)} onChange={(e) => set({ remindMin: e.target.value === '' ? null : Number(e.target.value) })}>
            {[...REMIND, ...(REMIND.some((r) => r.v === d.remindMin) ? [] : [{ v: d.remindMin, label: `${d.remindMin} min before` }])].map((r) => (
              <option key={String(r.v)} value={r.v === null ? '' : String(r.v)}>{r.label}</option>
            ))}
          </select>
          <span className="text-[11px] text-faint">Sent to Discord once reminders are switched on.</span>
        </label>
      )}

      {pins.length > 0 && (
        <div className="grid gap-1.5">
          <span className="text-[12px] text-mute">Pins</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pins on this block">
            {pins.map((p) => {
              const on = d.pins.includes(p.id)
              return (
                <button key={p.id} type="button" aria-pressed={on} onClick={() => set({ pins: on ? d.pins.filter((x) => x !== p.id) : [...d.pins, p.id] })}
                  className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] ${on ? 'text-ink' : 'border-rule text-mute hover:text-ink'}`}
                  style={on ? { borderColor: p.color, background: `${p.color}26` } : undefined}>
                  <span aria-hidden>{p.icon}</span>{p.name}
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="flex items-center gap-2 text-[12.5px] text-mute">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={!!d.color} onChange={(e) => set({ color: e.target.checked ? catColor(cats, d) : null })} className="accent-[#1ccbe8]" />
          Own colour for this block
        </label>
        {d.color && <input type="color" aria-label="Block colour" value={d.color} onChange={(e) => set({ color: e.target.value.toUpperCase() })} className="h-7 w-7 cursor-pointer rounded-full border border-rule bg-transparent p-0.5" />}
      </div>

      <label className="grid gap-1 text-[12px] text-mute">
        Note
        <textarea rows={3} className="field resize-y text-[13.5px]" placeholder="What to bring, what done looks like…" value={d.note} onChange={(e) => set({ note: e.target.value })} />
      </label>

      {ask && <ScopeChoice verb={ask === 'save' ? 'Save changes to' : 'Delete'} allowOne={!(ask === 'save' && ruleChanged)} onPick={(s) => (ask === 'save' ? save(s) : del(s))} />}

      <div className="flex items-center gap-2 border-t border-rule pt-4">
        <button type="submit" className="btn btn-arc flex-1">{d.id ? 'Save' : 'Add block'}</button>
        <button type="button" className="btn btn-quiet" onClick={onClose}>Cancel</button>
        {d.id && (
          <button type="button" className="btn btn-quiet hover:text-down!" onClick={() => (series ? setAsk('delete') : del())}>
            <Trash className="h-3.5 w-3.5" /> Delete
          </button>
        )}
      </div>
      {block && <p className="num m-0 text-[11px] text-faint">{block.source === 'app' ? 'Made in the app' : `From ${block.source}`}, {durationMin(block)} min{series ? ', repeats' : ''}</p>}
    </motion.form>
  )
}

/** Hours per category this week (union, so overlaps count once). Every number comes from blocks.json. */
export function HoursChart({ weekStart }: { weekStart: string }) {
  const blocks = useStore((s) => s.blocks)
  const cats = useStore((s) => s.schedCats)
  const [sleep, setSleep] = useState(false)
  const a = iso(weekStart, '00:00')
  const z = iso(addDays(weekStart, 7), '00:00')
  const rows = hoursByCategory(expandRepeats(blocks, a, z), a, z, { skip: sleep ? [] : ['Rest'] })
  const max = Math.max(1, ...rows.map((r) => r.hours))
  const total = rows.reduce((t, r) => t + r.hours, 0)
  const fmt = (h: number) => (Math.round(h * 100) / 100).toString() // 1h45 shows as 1.75, not 1.8
  return (
    <section aria-labelledby="hours-h">
      <h3 id="hours-h" className="m-0 text-[14px] font-medium">Hours this week</h3>
      <div className="mt-0.5 flex items-center gap-2">
        <span className="num text-[12px] text-faint">{fmt(total)} h planned</span>
        <label className="ml-auto flex items-center gap-1.5 text-[12px] text-mute">
          <input type="checkbox" className="accent-[#1ccbe8]" checked={sleep} onChange={(e) => setSleep(e.target.checked)} />
          Include rest
        </label>
      </div>
      {rows.length ? (
        <ul className="m-0 mt-3 space-y-2 p-0">
          {rows.map((r) => {
            const color = cats.find((c) => c.name === r.category)?.color ?? '#93adb8'
            return (
              <li key={r.category} className="grid list-none grid-cols-[84px_1fr_44px] items-center gap-2 text-[12.5px]">
                <span className="truncate text-mute">{r.category}</span>
                <span className="h-2.5 rounded-full bg-white/[0.04]">
                  <motion.span
                    className="block h-full rounded-full"
                    style={{ background: color }}
                    initial={{ width: 0 }}
                    animate={{ width: `${(r.hours / max) * 100}%` }}
                    transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                  />
                </span>
                <span className="num text-right text-ink">{fmt(r.hours)}h</span>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="mt-2 mb-0 text-[13px] text-mute">Nothing planned this week yet. Drag on the grid to add a block.</p>
      )}
    </section>
  )
}

export function PinChips({ pins, armed, setArmed, filter, setFilter }: {
  pins: Pin[]
  armed: string | null
  setArmed: (id: string | null) => void
  filter: string | null
  setFilter: (id: string | null) => void
}) {
  return (
    <section aria-labelledby="pins-h">
      <div className="flex items-baseline gap-2">
        <h3 id="pins-h" className="m-0 text-[14px] font-medium">Pins</h3>
        <span className="text-[12px] text-faint">Make them in Settings → Schedule</span>
      </div>
      {pins.length ? (
        <ul className="m-0 mt-3 space-y-1.5 p-0">
          {pins.map((p) => (
            <li key={p.id} className="flex list-none items-center gap-2 text-[13px]">
              <span aria-hidden className="grid h-7 w-7 place-items-center rounded-full" style={{ background: `${p.color}2a`, boxShadow: `inset 0 0 0 1px ${p.color}` }}>{p.icon}</span>
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <button className={`btn min-h-7! px-2.5! text-[11.5px] pointer-coarse:min-h-11! ${armed === p.id ? 'border-arc! text-arc-hot' : ''}`} aria-pressed={armed === p.id} onClick={() => setArmed(armed === p.id ? null : p.id)}>
                {armed === p.id ? 'Placing…' : 'Place'}
              </button>
              <button className={`btn min-h-7! px-2.5! text-[11.5px] pointer-coarse:min-h-11! ${filter === p.id ? 'border-arc! text-arc-hot' : ''}`} aria-pressed={filter === p.id} onClick={() => setFilter(filter === p.id ? null : p.id)}>
                {filter === p.id ? 'Showing' : 'Filter'}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 mb-0 text-[13px] text-mute">No pins yet. A pin marks a block, a time or a whole day, e.g. 📝 Exam or 🥊 Fight night.</p>
      )}
      {armed && <p className="mt-2 mb-0 text-[12px] text-arc-hot" aria-live="polite">Click a time on the grid, or pick a day above the grid. Esc to stop.</p>}
    </section>
  )
}

/** 12-hour time picker in 15-minute steps; stores "HH:MM" (24-hour) like before. A time off the
 * 15-minute grid (e.g. a block Jarvis made at 10:07) stays selectable. */
function TimeSelect({ value, onChange }: { value: string; onChange: (hm: string) => void }) {
  const opts = QUARTER_HOURS.includes(value) ? QUARTER_HOURS : [...QUARTER_HOURS, value].sort()
  return (
    <select className="field num min-w-0 px-2! text-[13px]" value={value} onChange={(e) => onChange(e.target.value)}>
      {opts.map((hm) => <option key={hm} value={hm}>{prettyTime(hm)}</option>)}
    </select>
  )
}

export { minToHm }
