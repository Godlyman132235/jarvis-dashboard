import { AnimatePresence, motion } from 'motion/react'
import { useRef, useState } from 'react'
import { DAY_LETTER, DAY_SHORT, todayPerth } from '../lib/dates'
import { DEFAULT_HABIT_TIME } from '../lib/reminders'
import { isDone, scheduledOn, streak, weekCells, type Habit } from '../lib/habits'
import { addHabit, deleteHabit, toggleHabit, updateHabit, useStore } from '../lib/store'
import type { TodoRemind } from '../lib/todo'
import { RemindField } from '../todo/RemindField'
import { Trash } from '../ui/icons'
import { usePingsOn } from '../lib/pings'

const MON_FIRST = [1, 2, 3, 4, 5, 6, 0]

function DayPills({ days, onChange }: { days: number[]; onChange: (d: number[]) => void }) {
  return (
    <div className="flex gap-1" role="group" aria-label="Days of the week">
      {MON_FIRST.map((d) => {
        const on = days.includes(d)
        return (
          <button
            key={d}
            type="button"
            aria-pressed={on}
            aria-label={DAY_SHORT[d]}
            onClick={() => onChange(on ? days.filter((x) => x !== d) : [...days, d].sort())}
            className={`num grid aspect-square max-w-7 min-w-0 flex-1 place-items-center rounded-full border text-[11px] transition-colors pointer-coarse:max-w-9 ${
              on ? 'border-arc bg-arc/15 text-arc-hot' : 'border-rule text-faint hover:text-mute'
            }`}
          >
            {DAY_LETTER[d]}
          </button>
        )
      })}
    </div>
  )
}

function HabitRow({ h, wide }: { h: Habit; wide: boolean }) {
  const log = useStore((s) => s.log)
  const today = todayPerth()
  const [edit, setEdit] = useState(false)
  const editRef = useRef<HTMLDivElement>(null)
  const [name, setName] = useState(h.name)
  const due = scheduledOn(h, today)
  const done = isDone(log, today, h.id)
  const n = streak(h, log, today)
  const cells = weekCells(h, log, today)

  return (
    <motion.li
      layout="position"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, height: 0 }}
      className={`list-none rounded-lg px-2 ${wide ? 'py-2' : 'py-1.5'} ${due && !done ? 'needs' : ''}`}
    >
      <div className="flex items-center gap-2.5">
        <button
          role="checkbox"
          aria-checked={done}
          disabled={!due && !done}
          aria-label={due ? `Tick ${h.name} for today` : `${h.name}: rest day`}
          onClick={() => toggleHabit(h.id)}
          className="-m-2 grid h-9 w-9 shrink-0 place-items-center p-2 disabled:cursor-default pointer-coarse:h-11 pointer-coarse:w-11"
        >
          <motion.span
            className="grid h-[18px] w-[18px] place-items-center rounded-[6px] border-[1.5px]"
            animate={{
              borderColor: done ? '#1ccbe8' : due ? '#93adb8' : '#1b4252',
              backgroundColor: done ? '#1ccbe8' : 'rgba(0,0,0,0)',
            }}
          >
            {done && (
              <motion.svg viewBox="0 0 12 12" className="h-2.5 w-2.5" aria-hidden>
                <motion.path
                  d="M2.5 6.2 5 8.5l4.5-5"
                  fill="none"
                  stroke="#021016"
                  strokeWidth={2}
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.25 }}
                />
              </motion.svg>
            )}
          </motion.span>
        </button>
        <button onClick={() => setEdit((e) => !e)} className="min-w-0 flex-1 truncate text-left text-[13.5px]">
          {h.name}
          {!due && <span className="ml-2 text-[11px] text-faint">rest day</span>}
        </button>
        <motion.span
          key={n}
          initial={{ y: -6, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          className={`num text-[12px] ${n ? 'text-arc-hot' : 'text-faint'}`}
          title={`${n} scheduled days in a row`}
        >
          {n}d
        </motion.span>
      </div>
      <div className={`${wide ? 'mt-1.5' : 'mt-1'} flex gap-1 pl-[30px]`} aria-label="This week">
        {cells.map(({ date, cell }, i) => (
          <span key={date} className="flex flex-col items-center gap-0.5" title={`${DAY_SHORT[MON_FIRST[i]]} ${date}: ${cell}`}>
            {wide && <span className="num text-[9.5px] text-faint">{DAY_LETTER[MON_FIRST[i]]}</span>}
            <span
              className={`h-2 w-full min-w-[18px] rounded-sm ${
                cell === 'done'
                  ? 'bg-arc shadow-[0_0_8px_rgb(28_203_232/0.5)]'
                  : cell === 'missed'
                    ? 'bg-down/40'
                    : cell === 'pending'
                      ? 'border border-arc/60'
                      : cell === 'future'
                        ? 'border border-rule-2'
                        : 'bg-white/[0.04]'
              }`}
            />
          </span>
        ))}
      </div>
      <AnimatePresence>
        {edit && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            // bring the whole editor into view when the habits list has to scroll
            onAnimationComplete={(def) => { if (typeof def === 'object' && 'height' in def && def.height === 'auto') editRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }}
            ref={editRef}
            className="overflow-hidden pl-[30px]"
          >
            <div className="space-y-2 pt-3 pb-1">
              <input
                className="field text-[13px]"
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => name.trim() && name !== h.name && updateHabit(h.id, { name: name.trim() })}
                aria-label="Habit name"
              />
              <DayPills days={h.days} onChange={(days) => updateHabit(h.id, { days })} />
              <RemindField
                id={`r-${h.id}`}
                value={h.remindAt ? { time: h.remindAt, every: h.remindEvery ?? null } : null}
                habitDays={h.days}
                onChange={(r) => updateHabit(h.id, { remindAt: r && 'time' in r ? r.time : null, remindEvery: r?.every ?? null })}
              />
              <div className="flex">
                <button className="btn btn-quiet ml-auto min-h-8! text-[12px] hover:text-down!" onClick={() => deleteHabit(h.id)}>
                  <Trash className="h-3.5 w-3.5" /> Delete
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  )
}

/** Habit tracker: lives under the to-do list (home and full page). */
export function Habits({ wide = false }: { wide?: boolean }) {
  const habits = useStore((s) => s.habits)
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5])
  // undefined = not touched: the Settings default time (habitTime, 18:00)
  const [remind, setRemind] = useState<TodoRemind | null | undefined>(undefined)
  const defaultTime = useStore((s) => s.alertSettings.habitTime) ?? DEFAULT_HABIT_TIME
  // no default reminder where there are no Discord reminders (lib/pings.ts)
  const pings = usePingsOn()
  const shown = !pings ? null : remind === undefined ? { time: defaultTime } : remind

  return (
    <div className="flex min-h-0 flex-col">
      <div className="flex shrink-0 items-center pb-1">
        <h3 className="hud m-0 text-[15px] leading-none text-ink">Habits</h3>
        <button className="btn btn-quiet ml-auto min-h-7! px-2 text-[12px]" onClick={() => setAdding((a) => !a)}>
          {adding ? 'Cancel' : 'New habit'}
        </button>
      </div>
      <AnimatePresence>
        {adding && (
          <motion.form
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
            onSubmit={(e) => {
              e.preventDefault()
              if (!name.trim() || !days.length) return
              addHabit(name, days, { remindAt: shown && 'time' in shown ? shown.time : null, remindEvery: shown?.every ?? null })
              setName('')
              setRemind(undefined)
              setAdding(false)
            }}
          >
            <div className="space-y-2 py-2">
              <input
                autoFocus
                className="field text-[13px]"
                placeholder="Habit name, e.g. Stretch"
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label="New habit name"
              />
              <DayPills days={days} onChange={setDays} />
              <RemindField id="nh-remind" value={shown} habitDays={days} onChange={setRemind} />
              <button className="btn btn-arc min-h-8! text-[12.5px]" disabled={!name.trim() || !days.length}>
                Add habit
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
      <ul className="scroll-quiet -mx-2 m-0 min-h-0 overflow-y-auto p-0">
        <AnimatePresence initial={false}>
          {habits.map((h) => (
            <HabitRow key={h.id} h={h} wide={wide} />
          ))}
        </AnimatePresence>
        {!habits.length && !adding && (
          <li className="empty list-none px-2 py-2">
            No habits yet. Make one and pick the days it counts.
          </li>
        )}
      </ul>
    </div>
  )
}
