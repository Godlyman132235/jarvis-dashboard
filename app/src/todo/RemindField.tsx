// "Remind me on Discord if not done": when to ping (No / two quick times / 1 h before / Custom) and
// how often to repeat until Sahaj ticks it in Jarvis. Shared by New task, the task editor and Habits
// (docs/spec/phase-7.md "Reminders"). A to-do passes its TodoRemind (undefined = never touched,
// null = No); a habit passes {time, every} built from remindAt / remindEvery and has no "1 h before".
import { useEffect, useState, type ReactNode } from 'react'
import { remindTimesOf } from '../lib/alerts'
import { addDays, DAY_SHORT, todayPerth, weekday } from '../lib/dates'
import { nextFree, quietState, type Term } from '../lib/quiet'
import { todoRemind } from '../lib/reminders'
import { iso, ms, wall } from '../lib/schedule'
import { useStore } from '../lib/store'
import { REPEAT_EVERY, type RepeatEvery, type TodoRemind } from '../lib/todo'
import { Field } from './fields'
import { usePingsOn } from '../lib/pings'

const KIND_WORD = { sleep: 'sleep', school: 'school', muaythai: 'Muay Thai', work: 'work' }

/** "17:00" -> "5 pm", "15:05" -> "3:05 pm". */
export function clock12(hm: string): string {
  const [h, m] = hm.split(':').map(Number)
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h >= 12 ? 'pm' : 'am'}`
}

/** "5 pm" or "1 h before" (what a chip says, and what quick-add hints show). */
export function remindText(r: TodoRemind): string {
  if ('time' in r) return clock12(r.time)
  if (r.before === 0) return 'at the due time'
  return r.before % 60 === 0 ? `${r.before / 60} h before` : `${r.before} min before`
}

/**
 * "Held to 3:05 pm (school)" when a reminder at `hm` on `date` lands in quiet time (Perth routine);
 * null when Sahaj is free. A habit message is held only within its own day, otherwise skipped.
 */
export function busyNote(date: string, hm: string, terms: Term[] | null | undefined, habit = false): string | null {
  const at = ms(iso(date, hm))
  const q = quietState(at, terms)
  if (q.kind === 'free') return null
  const why = KIND_WORD[q.kind]
  const w = wall(nextFree(at, terms))
  if (w.date === date) return `Held to ${clock12(w.hm)} (${why})`
  return habit ? `Skipped (${why})` : `Held to ${DAY_SHORT[weekday(w.date)]} ${clock12(w.hm)} (${why})`
}

/** The first scheduled day this week where a habit's time is busy, e.g. "Mon: Held to 3:05 pm (school)". */
export function habitBusyNote(days: number[], hm: string, terms: Term[] | null | undefined, today: string): string | null {
  for (let i = 0; i < 7; i++) {
    const d = addDays(today, i)
    const n = days.includes(weekday(d)) ? busyNote(d, hm, terms, true) : null
    if (n) return `${DAY_SHORT[weekday(d)]}: ${n}`
  }
  return null
}

const withEvery = (r: TodoRemind, every: RepeatEvery | null): TodoRemind => {
  const base = 'time' in r ? { time: r.time } : { before: r.before }
  return every ? { ...base, every } : base
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`min-h-8 rounded-full border px-3 text-[12px] transition-colors pointer-coarse:min-h-10 ${
        on ? 'border-arc/70 bg-arc/10 text-ink' : 'border-rule text-mute hover:border-rule-2 hover:text-ink'
      }`}
    >
      {children}
    </button>
  )
}

interface Props {
  id: string
  value: TodoRemind | null | undefined
  onChange: (r: TodoRemind | null) => void
  /** a to-do passes its due date and time (the "1 h before" chip needs a time) */
  todo?: { due: string | null; dueTime: string | null }
  /** a habit passes its days instead (no "1 h before") */
  habitDays?: number[]
}

/** No reminder field until Discord pings are on (the friend's copy: once he set up his Discord, lib/pings.ts). */
export function RemindField(props: Props) {
  return usePingsOn() ? <RemindChoice {...props} /> : null
}

function RemindChoice({ id, value, onChange, todo, habitDays }: Props) {
  const times = remindTimesOf(useStore((s) => s.alertSettings))
  const terms = useStore((s) => s.terms)
  const own = value && 'time' in value && !times.includes(value.time) ? value.time : null
  const [typing, setTyping] = useState(own !== null)
  const [custom, setCustom] = useState(own ?? '')
  const untouched = value === undefined
  useEffect(() => {
    if (own) {
      setTyping(true)
      setCustom(own)
    } else if (untouched) {
      // the form was reset (a task was added)
      setTyping(false)
      setCustom('')
    }
  }, [own, untouched])

  const every = value?.every ?? null
  const before = value && 'before' in value ? value.before : null
  const pick = (r: TodoRemind | null) => {
    setTyping(false)
    onChange(r ? withEvery(r, every) : null)
  }
  const quick = (hm: string) => (
    <Chip on={!typing && !!value && 'time' in value && value.time === hm} onClick={() => pick({ time: hm })}>
      {clock12(hm)}
    </Chip>
  )

  // one line under the chips: when it is held, or what is missing
  let note: string | null = null
  const today = todayPerth()
  if (todo) {
    const fire = todoRemind({ dueTime: todo.dueTime, remind: value })
    if (value === undefined) note = todo.dueTime ? `Not set: reminds at the due time (${clock12(todo.dueTime)}).` : null
    else if (value && !fire) note = 'Add a due time to the task for this to work.'
    else if (fire) {
      const date = todo.due ?? today
      const passed = date === today && !every && ms(iso(date, fire.hm)) <= Date.now()
      note = [
        todo.due ? '' : 'Due date will be today.',
        passed ? 'That time has passed today, so this one is skipped.' : busyNote(date, fire.hm, terms),
      ].filter(Boolean).join(' ') || null
    }
  } else if (habitDays && value && 'time' in value) {
    note = habitBusyNote(habitDays, value.time, terms, today)
  }

  return (
    <Field label="Remind me on Discord if not done">
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Remind me on Discord if not done">
          <Chip on={!typing && value === null} onClick={() => pick(null)}>No</Chip>
          {quick(times[0])}
          {quick(times[1])}
          {(todo?.dueTime || before !== null) && (
            <Chip on={before !== null && before > 0} onClick={() => pick({ before: 60 })}>
              {remindText({ before: before ?? 60 })}
            </Chip>
          )}
          <Chip
            on={typing}
            onClick={() => {
              const t = custom || times[0]
              setTyping(true)
              setCustom(t)
              onChange(withEvery({ time: t }, every))
            }}
          >
            Custom
          </Chip>
        </div>
        {typing && (
          <input
            id={`${id}-time`}
            type="time"
            aria-label="Reminder time (Perth)"
            className="field num w-auto! py-1.5! text-[13px]"
            value={custom}
            onChange={(e) => {
              setCustom(e.target.value)
              if (e.target.value) onChange(withEvery({ time: e.target.value }, every))
            }}
          />
        )}
        <p className="m-0 text-[12px] text-mute empty:hidden" aria-live="polite">
          {note}
        </p>
        {(value || (value === undefined && todo?.dueTime)) && (
          <div className="grid gap-1.5">
            <span id={`${id}-every`} className="text-[12px] text-mute">
              Repeat until I tick it
            </span>
            <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby={`${id}-every`}>
              {[null, ...REPEAT_EVERY].map((n) => (
                <Chip key={n ?? 'off'} on={every === n} onClick={() => onChange(withEvery(value ?? { before: 0 }, n))}>
                  {n === null ? 'Off' : n === 60 ? '1 h' : `${n} min`}
                </Chip>
              ))}
            </div>
          </div>
        )}
      </div>
    </Field>
  )
}
