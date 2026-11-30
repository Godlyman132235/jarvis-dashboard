// Field controls shared by the New task section and the task editor, so creating and
// editing a task look and behave the same.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useStore } from '../lib/store'
import { parseRepeat, PRIORITY_COLOR, type Priority } from '../lib/todo'
import { Flag } from '../ui/icons'

export function Field({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5">
      {htmlFor ? (
        <label htmlFor={htmlFor} className="text-[12px] text-mute">
          {label}
        </label>
      ) : (
        <span className="text-[12px] text-mute">{label}</span>
      )}
      {children}
    </div>
  )
}

export function PriorityPicker({ value, onChange, compact }: { value: Priority; onChange: (p: Priority) => void; compact?: boolean }) {
  const names = useStore((s) => s.settings.priorityNames)
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Priority">
      {([1, 2, 3, 4] as Priority[]).map((p) => {
        const on = value === p
        return (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={on}
            title={names[String(p) as '1']}
            onClick={() => onChange(p)}
            className={`btn min-h-8! text-[12.5px] ${compact ? 'px-2.5!' : 'px-3'} ${on ? 'bg-white/[0.06]' : ''}`}
            style={on ? { borderColor: PRIORITY_COLOR[p], color: PRIORITY_COLOR[p] } : undefined}
          >
            <Flag className="h-3.5 w-3.5" style={{ color: PRIORITY_COLOR[p] }} />
            {compact ? `P${p}` : names[String(p) as '1']}
          </button>
        )
      })}
    </div>
  )
}

export function CategoryPicker({ value, onChange }: { value: string[]; onChange: (c: string[]) => void }) {
  const cats = useStore((s) => s.settings.categories)
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Categories">
      {cats.map((c) => {
        const on = value.includes(c.name)
        return (
          <button
            key={c.name}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? value.filter((x) => x !== c.name) : [...value, c.name])}
            className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] transition-colors ${
              on ? 'text-ink' : 'border-rule text-mute hover:border-rule-2 hover:text-ink'
            }`}
            style={on ? { borderColor: c.color, background: `${c.color}22` } : undefined}
          >
            <span className="h-2 w-2 rounded-full" style={{ background: c.color }} aria-hidden />
            {c.name}
          </button>
        )
      })}
    </div>
  )
}

const PRESETS = ['every day', 'every weekday', 'every week', 'every 2 weeks', 'every month']

/** Repeat: common choices one tap away, or type your own ("every mon, thu"). */
export function RepeatPicker({ id, value, onChange }: { id: string; value: string | null; onChange: (r: string | null) => void }) {
  const isPreset = !value || PRESETS.includes(value)
  const [custom, setCustom] = useState(isPreset ? '' : value!)
  const [typing, setTyping] = useState(!isPreset)
  const own = useRef(false) // the last change came from typing here (don't close the box)
  useEffect(() => {
    if (own.current) {
      own.current = false
      return
    }
    if (value && !PRESETS.includes(value)) {
      setCustom(value)
      setTyping(true)
    } else if (!value) {
      // form reset (after Add) or "Doesn't repeat": no leftover custom text that isn't applied
      setCustom('')
      setTyping(false)
    }
  }, [value])
  const bad = typing && custom.trim() !== '' && !parseRepeat(custom)
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Repeat">
        {[null, ...PRESETS].map((r) => {
          const on = !typing && value === r
          return (
            <button
              key={r ?? 'none'}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => {
                setTyping(false)
                onChange(r)
              }}
              className={`min-h-8 rounded-full border px-3 text-[12px] transition-colors ${
                on ? 'border-ember/70 bg-ember/10 text-ink' : 'border-rule text-mute hover:border-rule-2 hover:text-ink'
              }`}
            >
              {r ? r.replace('every ', 'Every ') : "Doesn't repeat"}
            </button>
          )
        })}
        <button
          type="button"
          role="radio"
          aria-checked={typing}
          onClick={() => setTyping(true)}
          className={`min-h-8 rounded-full border px-3 text-[12px] transition-colors ${
            typing ? 'border-ember/70 bg-ember/10 text-ink' : 'border-rule text-mute hover:border-rule-2 hover:text-ink'
          }`}
        >
          Custom
        </button>
      </div>
      {typing && (
        <>
          <input
            id={id}
            name="repeat"
            autoComplete="off"
            className="field num text-[13px]"
            placeholder="every mon, thu…"
            value={custom}
            onChange={(e) => {
              setCustom(e.target.value)
              // the stored rule always matches the box (Enter submits before blur):
              // a valid rule is applied as it's typed; empty or unfinished text means no repeat yet
              const r = e.target.value.trim().toLowerCase()
              const next = r && parseRepeat(r) ? r : null
              if (next !== value) {
                own.current = true
                onChange(next)
              }
            }}
            onBlur={() => {
              const r = custom.trim().toLowerCase()
              if (!r) onChange(null)
              else if (parseRepeat(r)) onChange(r)
            }}
            aria-invalid={bad}
            aria-describedby={bad ? `${id}-err` : undefined}
          />
          {bad && (
            <span id={`${id}-err`} className="text-[12px] text-down">
              Not understood. Try “every mon”, “every 3 days” or “every 2 weeks”.
            </span>
          )}
        </>
      )}
    </div>
  )
}
