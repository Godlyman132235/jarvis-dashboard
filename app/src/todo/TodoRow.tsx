import { motion, useReducedMotion, type PanInfo } from 'motion/react'
import { useState } from 'react'
import { addDays, todayPerth, weekday } from '../lib/dates'
import { getState, restoreTodo, toggleTodo, updateTodo, useStore } from '../lib/store'
import { dueInfo, needsYou, PRIORITY_COLOR, type Todo } from '../lib/todo'
import { Flag, Pencil, Repeat } from '../ui/icons'
import { toast } from '../ui/Toast'
import { useReducedMotionSafe } from '../ui/motion'

const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

/** Round checkbox. Ticking fills it with ember, draws the check and lets a small ember rise and cool. */
export function Check({ todo, onTick }: { todo: Todo; onTick: () => void }) {
  const [lit, setLit] = useState(false)
  const reduce = useReducedMotion()
  const color = PRIORITY_COLOR[todo.priority]
  const on = lit || todo.done
  return (
    <button
      role="checkbox"
      aria-checked={todo.done}
      aria-label={`${todo.done ? 'Untick' : 'Tick'} ${todo.title}`}
      onClick={(e) => {
        e.stopPropagation()
        if (todo.done) return onTick()
        if (lit) return // a second tap during the tick animation would undo it
        setLit(true)
        window.setTimeout(() => {
          onTick()
          setLit(false) // a repeating to-do stays on screen and must be tickable again
        }, reduce ? 0 : 380)
      }}
      className="relative -m-2 grid h-9 w-9 shrink-0 place-items-center rounded-full p-2 pointer-coarse:h-11 pointer-coarse:w-11"
    >
      <motion.span
        className="grid h-[18px] w-[18px] place-items-center rounded-full border-[1.5px]"
        animate={{
          borderColor: on ? '#1ccbe8' : color,
          backgroundColor: on ? '#1ccbe8' : todo.priority < 4 ? `${color}1A` : 'rgba(0,0,0,0)',
          scale: lit && !reduce ? [1, 0.82, 1.08, 1] : 1,
        }}
        transition={{ duration: 0.35 }}
      >
        <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" aria-hidden>
          <motion.path
            d="M2.5 6.2 5 8.5l4.5-5"
            fill="none"
            stroke="#021016"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={false}
            animate={{ pathLength: on ? 1 : 0, opacity: on ? 1 : 0 }}
            transition={{ duration: 0.25, delay: on ? 0.08 : 0 }}
          />
        </svg>
      </motion.span>
      {lit && !reduce && (
        <motion.span
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-1/2 h-1.5 w-1.5 -translate-x-1/2 rounded-full"
          initial={{ y: -2, opacity: 1, backgroundColor: '#67e8ff', scale: 1 }}
          animate={{ y: -22, opacity: 0, backgroundColor: '#0c2238', scale: 0.4 }}
          transition={{ duration: 0.6, ease: 'easeOut' }}
        />
      )}
    </button>
  )
}

export function tick(todo: Todo) {
  const prev = toggleTodo(todo.id)
  if (!prev) return
  const after = getState().todos.find((t) => t.id === todo.id)
  const text = prev.done
    ? `Back on the list: ${prev.title}`
    : prev.repeat && after
      ? `Done. Next one ${dueInfo(after, todayPerth()).label.replace(/^due /, '')}`
      : `Done: ${prev.title}`
  toast(text, { label: 'Undo', run: () => restoreTodo(prev) })
}

function nextMonday(today: string) {
  let d = addDays(today, 1)
  while (weekday(d) !== 1) d = addDays(d, 1)
  return d
}

export function Chips({ names, max = 3 }: { names: string[]; max?: number }) {
  const cats = useStore((s) => s.settings.categories)
  return (
    <>
      {names.slice(0, max).map((n) => {
        const color = cats.find((c) => c.name === n)?.color ?? '#93adb8'
        return (
          <span key={n} className="inline-flex items-center gap-1 rounded-full border border-rule px-1.5 py-px text-[11px] text-mute">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: color }} />
            {n}
          </span>
        )
      })}
      {names.length > max && <span className="text-[11px] text-faint">+{names.length - max}</span>}
    </>
  )
}

interface RowProps {
  todo: Todo
  today: string
  big?: boolean
  selected?: boolean
  onEdit?: () => void
}

/** One task. Phones: swipe right to complete, swipe left to reschedule. */
export function TodoRow({ todo, today, big = false, selected = false, onEdit }: RowProps) {
  const [resched, setResched] = useState(false)
  const due = dueInfo(todo, today)
  const pnames = useStore((s) => s.settings.priorityNames)
  const glow = needsYou(todo, today)
  const subDone = todo.subtasks.filter((s) => s.done).length
  const m = useReducedMotionSafe()

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.x > 90) tick(todo)
    else if (info.offset.x < -90) setResched(true)
  }

  return (
    <motion.li
      {...m.listItem}
      className="list-none overflow-hidden"
    >
      <motion.div
        drag={coarse ? 'x' : false}
        dragConstraints={{ left: 0, right: 0 }}
        dragElastic={0.5}
        onDragEnd={onDragEnd}
        className={`group relative flex items-start gap-2.5 rounded-lg ${big ? 'px-3 py-2' : 'px-2 py-1.5'} ${
          glow ? `needs ${due.tone === 'overdue' ? 'overdue' : ''}` : ''
        } ${selected ? 'bg-white/[0.05]' : 'hover:bg-white/[0.025]'} transition-colors`}
      >
        <div className={big ? 'pt-0.5' : 'pt-px'}>
          <Check todo={todo} onTick={() => tick(todo)} />
        </div>
        <button
          onClick={onEdit}
          title={big ? undefined : todo.title}
          className="min-w-0 flex-1 text-left"
        >
          <span
            className={`${big ? 'block text-[16px] leading-snug font-medium' : 'line-clamp-3 text-[13.5px] leading-snug'} ${
              todo.done ? 'text-faint line-through' : 'text-ink'
            }`}
          >
            {todo.title}
          </span>
          {big && todo.desc && (
            <span className="mt-1 block text-[15px] leading-relaxed whitespace-pre-wrap text-mute">{todo.desc}</span>
          )}
          <span className={`mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1`}>
            {due.label && (
              <span
                className={`num text-[11.5px] ${
                  due.tone === 'overdue' ? 'text-down' : due.tone === 'today' ? 'text-arc-hot' : 'text-mute'
                }`}
              >
                {due.label}
              </span>
            )}
            {todo.repeat && (
              <span className="inline-flex items-center gap-1 text-[11px] text-faint" title={todo.repeat}>
                <Repeat className="h-3 w-3" />
                {big && todo.repeat}
              </span>
            )}
            {todo.priority < 4 && (
              <span
                className="inline-flex items-center gap-1 text-[11px]"
                style={{ color: PRIORITY_COLOR[todo.priority] }}
                title={pnames[String(todo.priority) as '1']}
              >
                <Flag className="h-3 w-3" />
                {big ? pnames[String(todo.priority) as '1'] : `P${todo.priority}`}
              </span>
            )}
            {todo.subtasks.length > 0 && (
              <span className="num text-[11px] text-faint">
                {subDone}/{todo.subtasks.length}
              </span>
            )}
            <Chips names={todo.categories} max={big ? 6 : 2} />
            {big && todo.labels.map((l) => (
              <span key={l} className="text-[11px] text-faint">@{l}</span>
            ))}
          </span>
        </button>
        {onEdit && (
          <button
            onClick={onEdit}
            aria-label={`Edit ${todo.title}`}
            className={`absolute top-2 right-2 inline-flex min-h-8 min-w-8 shrink-0 items-center justify-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-medium shadow-[0_0_0_4px_#08111a] transition-[opacity,color,border-color,background-color] duration-150 pointer-coarse:static pointer-coarse:self-center pointer-coarse:shadow-none ${
              selected
                ? 'border-arc/70 bg-[#2a170f] text-arc-hot opacity-100'
                : 'border-rule-2 bg-[#08111a] text-mute opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 hover:border-arc/70 hover:text-arc-hot focus-visible:opacity-100 pointer-coarse:opacity-100'
            }`}
          >
            <Pencil className="h-3 w-3" />
            {selected ? 'Editing' : 'Edit'}
          </button>
        )}
      </motion.div>
      {resched && (
        <div className="flex flex-wrap gap-1.5 px-2 pb-2 pl-10">
          {[
            ['Today', today],
            ['Tomorrow', addDays(today, 1)],
            ['Next Mon', nextMonday(today)],
            ['No date', null],
          ].map(([label, d]) => (
            <button
              key={label}
              className="btn min-h-8! px-3 text-[12px]"
              onClick={() => {
                updateTodo(todo.id, { due: d, ...(d ? {} : { dueTime: null }) })
                setResched(false)
              }}
            >
              {label}
            </button>
          ))}
          <button className="btn btn-quiet min-h-8! text-[12px]" onClick={() => setResched(false)}>
            Cancel
          </button>
        </div>
      )}
    </motion.li>
  )
}
