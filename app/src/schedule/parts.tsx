import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { addDays } from '../lib/dates'
import { durationMin, hmToMin, hoursByCategory, iso, minToHm, wall, type Block, type Pin, type RepeatKind } from '../lib/schedule'
import {
  addBlock,
  deleteBlock,
  repeatBlock,
  restoreBlocks,
  updateBlock,
  useStore,
  type Scope,
} from '../lib/store'
import { Close, Trash } from '../ui/icons'
import { toast } from '../ui/Toast'

export function catColor(cats: { name: string; color: string }[], b: Pick<Block, 'category' | 'color'>): string {
  return b.color ?? cats.find((c) => c.name === b.category)?.color ?? '#9A9AA8'
}

export interface Draft {
  id: string | null // null = not saved yet
  title: string
  category: string
  date: string
  start: string
  end: string
  color: string | null
  note: string
  pins: string[]
}

export const draftFrom = (b: Block): Draft => {
  const s = wall(b.start)
  const e = wall(b.end)
  return { id: b.id, title: b.title, category: b.category, date: s.date, start: s.hm, end: e.hm, color: b.color ?? null, note: b.note ?? '', pins: b.pins ?? [] }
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

function ScopeChoice({ onPick, verb }: { onPick: (s: Scope) => void; verb: string }) {
  return (
    <div className="grid gap-1.5 rounded-lg border border-ember/40 bg-dim-ember/30 p-3" role="group" aria-label={`${verb} which blocks?`}>
      <p className="m-0 text-[13px]">This block repeats. {verb}:</p>
      <div className="flex flex-wrap gap-1.5">
        <button className="btn min-h-8! text-[12.5px]" onClick={() => onPick('one')}>This block</button>
        <button className="btn min-h-8! text-[12.5px]" onClick={() => onPick('following')}>This and following</button>
        <button className="btn min-h-8! text-[12.5px]" onClick={() => onPick('all')}>All in the series</button>
      </div>
    </div>
  )
}

/** Side-panel editor for one block (new or existing). */
export function BlockEditor({ draft, onClose }: { draft: Draft; onClose: () => void }) {
  const cats = useStore((s) => s.schedCats)
  const pins = useStore((s) => s.pins)
  const blocks = useStore((s) => s.blocks)
  const block = draft.id ? blocks.find((b) => b.id === draft.id) : undefined
  const [d, setD] = useState(draft)
  const [ask, setAsk] = useState<null | 'save' | 'delete'>(null)
  const [repeat, setRepeat] = useState<RepeatKind | ''>('')
  const [until, setUntil] = useState(addDays(draft.date, 56))
  useEffect(() => setD(draft), [draft])
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }))
  const routine = block?.source === 'routine'
  const endsNextDay = hmToMin(d.end) <= hmToMin(d.start)
  const len = (hmToMin(d.end) - hmToMin(d.start) + (endsNextDay ? 1440 : 0)) / 60

  const fields = (): Partial<Block> => ({
    title: d.title.trim() || 'Untitled',
    category: d.category,
    start: iso(d.date, d.start),
    end: iso(endsNextDay ? addDays(d.date, 1) : d.date, d.end),
    color: d.color,
    note: d.note.trim() || null,
    pins: d.pins,
  })

  const save = (scope: Scope = 'one') => {
    if (!d.id) {
      const b = addBlock(fields() as Omit<Block, 'id' | 'updated' | 'source'>)
      let n = 0
      if (repeat) n = repeatBlock(b.id, repeat, until)
      remember(n ? `Added ${b.title}, repeating ${n} more time${n === 1 ? '' : 's'}` : `Added ${b.title}`, () => {
        deleteBlock(b.id, 'all')
      })
    } else {
      const prev = updateBlock(d.id, fields(), scope)
      if (repeat && block && !block.seriesId) repeatBlock(d.id, repeat, until)
      remember(`Saved ${d.title.trim() || 'block'}`, () => restoreBlocks(prev))
    }
    onClose()
  }
  const del = (scope: Scope = 'one') => {
    if (!d.id) return onClose()
    const gone = deleteBlock(d.id, scope)
    remember(gone.length > 1 ? `Deleted ${gone.length} blocks` : `Deleted ${d.title}`, () => restoreBlocks(gone))
    onClose()
  }

  return (
    <motion.form
      key={d.id ?? 'new'}
      initial={{ opacity: 0, x: 12 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.22 }}
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (block?.seriesId) setAsk('save')
        else save()
      }}
      onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), onClose())}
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
        <button type="button" className="btn btn-quiet shrink-0 px-2!" aria-label="Close" onClick={onClose}>
          <Close />
        </button>
      </div>
      {routine && (
        <p className="m-0 rounded-lg border border-rule bg-white/[0.02] px-3 py-2 text-[12.5px] text-mute">
          Part of your routine (from your quiet hours). Changes here apply to this day only.
        </p>
      )}

      <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,1fr)] gap-2">
        <label className="grid gap-1 text-[12px] text-mute">
          Day
          <input type="date" className="field num px-2! text-[13px]" value={d.date} onChange={(e) => e.target.value && set({ date: e.target.value })} />
        </label>
        <label className="grid gap-1 text-[12px] text-mute">
          From
          <input type="time" step={900} className="field num px-2! text-[13px]" value={d.start} onChange={(e) => e.target.value && set({ start: e.target.value })} />
        </label>
        <label className="grid gap-1 text-[12px] text-mute">
          To
          <input type="time" step={900} className="field num px-2! text-[13px]" value={d.end} onChange={(e) => e.target.value && set({ end: e.target.value })} />
        </label>
      </div>
      <p className="num m-0 -mt-2 text-[11.5px] text-faint">
        {len.toFixed(len % 1 ? 2 : 0).replace(/0$/, '')} h{endsNextDay ? ', ends the next day' : ''}
      </p>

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

      <div className="flex items-center gap-2 text-[12.5px] text-mute">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={!!d.color} onChange={(e) => set({ color: e.target.checked ? catColor(cats, d) : null })} className="accent-[#F26B2B]" />
          Own colour for this block
        </label>
        {d.color && <input type="color" aria-label="Block colour" value={d.color} onChange={(e) => set({ color: e.target.value.toUpperCase() })} className="h-7 w-7 cursor-pointer rounded-full border border-rule bg-transparent p-0.5" />}
      </div>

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

      {!block?.seriesId && !routine && (
        <div className="grid grid-cols-[1fr_auto] items-end gap-2">
          <label className="grid gap-1 text-[12px] text-mute">
            Repeat
            <select className="field py-1.5! text-[13px]" value={repeat} onChange={(e) => setRepeat(e.target.value as RepeatKind | '')}>
              <option value="">Doesn't repeat</option>
              <option value="daily">Every day</option>
              <option value="weekdays">Every weekday</option>
              <option value="weekly">Every week</option>
              <option value="fortnightly">Every 2 weeks</option>
            </select>
          </label>
          {repeat && (
            <label className="grid gap-1 text-[12px] text-mute">
              Until
              <input type="date" className="field num px-2! text-[13px]" value={until} onChange={(e) => e.target.value && setUntil(e.target.value)} />
            </label>
          )}
        </div>
      )}
      {block?.seriesId && <p className="m-0 text-[12px] text-faint">Repeats. Saving or deleting asks which blocks to change.</p>}

      <label className="grid gap-1 text-[12px] text-mute">
        Note
        <textarea rows={3} className="field resize-y text-[13.5px]" placeholder="Room, what to bring, what done looks like…" value={d.note} onChange={(e) => set({ note: e.target.value })} />
      </label>

      {ask && <ScopeChoice verb={ask === 'save' ? 'Save changes to' : 'Delete'} onPick={(s) => (ask === 'save' ? save(s) : del(s))} />}

      <div className="flex items-center gap-2 border-t border-rule pt-4">
        <button type="submit" className="btn btn-ember flex-1">{d.id ? 'Save' : 'Add block'}</button>
        {d.id && (
          <button type="button" className="btn btn-quiet hover:text-down!" onClick={() => (block?.seriesId ? setAsk('delete') : del())}>
            <Trash className="h-3.5 w-3.5" /> Delete
          </button>
        )}
      </div>
      {block && <p className="num m-0 text-[11px] text-faint">{block.source === 'app' ? 'Made in the app' : `From ${block.source}`}, {durationMin(block)} min</p>}
    </motion.form>
  )
}

/** Hours per category this week (union, so overlaps count once). Every number comes from blocks.json. */
export function HoursChart({ weekStart }: { weekStart: string }) {
  const blocks = useStore((s) => s.blocks)
  const cats = useStore((s) => s.schedCats)
  const [sleep, setSleep] = useState(false)
  const rows = hoursByCategory(blocks, iso(weekStart, '00:00'), iso(addDays(weekStart, 7), '00:00'), { skip: sleep ? [] : ['Rest'] })
  const max = Math.max(1, ...rows.map((r) => r.hours))
  const total = rows.reduce((t, r) => t + r.hours, 0)
  const fmt = (h: number) => (Math.round(h * 100) / 100).toString() // 1h45 shows as 1.75, not 1.8
  return (
    <section aria-labelledby="hours-h">
      <h3 id="hours-h" className="m-0 text-[14px] font-medium">Hours this week</h3>
      <div className="mt-0.5 flex items-center gap-2">
        <span className="num text-[12px] text-faint">{fmt(total)} h planned</span>
        <label className="ml-auto flex items-center gap-1.5 text-[12px] text-mute">
          <input type="checkbox" className="accent-[#F26B2B]" checked={sleep} onChange={(e) => setSleep(e.target.checked)} />
          Include rest
        </label>
      </div>
      {rows.length ? (
        <ul className="m-0 mt-3 space-y-2 p-0">
          {rows.map((r) => {
            const color = cats.find((c) => c.name === r.category)?.color ?? '#9A9AA8'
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
              <button className={`btn min-h-7! px-2.5! text-[11.5px] pointer-coarse:min-h-11! ${armed === p.id ? 'border-ember! text-ember-hot' : ''}`} aria-pressed={armed === p.id} onClick={() => setArmed(armed === p.id ? null : p.id)}>
                {armed === p.id ? 'Placing…' : 'Place'}
              </button>
              <button className={`btn min-h-7! px-2.5! text-[11.5px] pointer-coarse:min-h-11! ${filter === p.id ? 'border-ember! text-ember-hot' : ''}`} aria-pressed={filter === p.id} onClick={() => setFilter(filter === p.id ? null : p.id)}>
                {filter === p.id ? 'Showing' : 'Filter'}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 mb-0 text-[13px] text-mute">No pins yet. A pin marks a block, a time or a whole day, e.g. 📝 Exam or 🥊 Fight night.</p>
      )}
      {armed && <p className="mt-2 mb-0 text-[12px] text-ember-hot" aria-live="polite">Click a time on the grid, or pick a day above the grid. Esc to stop.</p>}
    </section>
  )
}

export { minToHm }
