import { motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { todayPerth } from '../lib/dates'
import { deleteTodo, restoreTodo, updateTodo, useStore } from '../lib/store'
import { newId, parseRepeat, PRIORITY_COLOR, type Priority, type Todo } from '../lib/todo'
import { Close, Flag, Plus, Trash } from '../ui/icons'
import { toast } from '../ui/Toast'
import { Check, tick } from './TodoRow'

/** Text field that saves on blur / Enter, so typing doesn't spam sync. */
function Draft({
  value,
  onSave,
  multiline,
  className = '',
  ...rest
}: {
  value: string
  onSave: (v: string) => void
  multiline?: boolean
  className?: string
  placeholder?: string
  'aria-label': string
}) {
  const [v, setV] = useState(value)
  useEffect(() => setV(value), [value])
  const save = () => v !== value && onSave(v)
  return multiline ? (
    <textarea
      {...rest}
      className={`field scroll-quiet resize-y ${className}`}
      value={v}
      rows={5}
      onChange={(e) => setV(e.target.value)}
      onBlur={save}
    />
  ) : (
    <input
      {...rest}
      className={`field ${className}`}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
    />
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <span className="text-[12px] text-mute">{label}</span>
      {children}
    </div>
  )
}

export function TodoEditor({ todo, onClose }: { todo: Todo; onClose: () => void }) {
  const settings = useStore((s) => s.settings)
  const all = useStore((s) => s.todos)
  const sections = [...new Set(all.map((t) => t.section).filter(Boolean))] as string[]
  const [sub, setSub] = useState('')
  const set = (patch: Partial<Todo>) => updateTodo(todo.id, patch)
  const repeatOk = !todo.repeat || !!parseRepeat(todo.repeat)

  return (
    <motion.div
      key={todo.id}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-5"
    >
      <div className="flex items-start gap-3">
        <div className="pt-2">
          <Check todo={todo} onTick={() => tick(todo)} />
        </div>
        <Draft
          aria-label="Title"
          value={todo.title}
          onSave={(v) => v.trim() && set({ title: v.trim() })}
          className="border-transparent! bg-transparent! px-1! text-[22px] font-medium tracking-[-0.015em]"
        />
        <button className="btn btn-quiet shrink-0 px-2!" aria-label="Close task" onClick={onClose}>
          <Close />
        </button>
      </div>

      <Field label="Description">
        <Draft
          multiline
          aria-label="Description"
          placeholder="Notes, links, what done looks like"
          value={todo.desc ?? ''}
          onSave={(v) => set({ desc: v.trim() ? v : null })}
          className="min-h-36 text-[16px] leading-relaxed"
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Due date">
          <input
            type="date"
            className="field num"
            value={todo.due ?? ''}
            onChange={(e) => set({ due: e.target.value || null, ...(e.target.value ? {} : { dueTime: null }) })}
          />
        </Field>
        <Field label="Time">
          <input
            type="time"
            className="field num"
            value={todo.dueTime ?? ''}
            onChange={(e) => set({ dueTime: e.target.value || null, ...(e.target.value && !todo.due ? { due: todayPerth() } : {}) })}
          />
        </Field>
      </div>

      <Field label="Repeat">
        <Draft
          aria-label="Repeat"
          placeholder="every mon, every day, every 2 weeks"
          value={todo.repeat ?? ''}
          onSave={(v) => {
            const r = v.trim().toLowerCase()
            if (!r) return set({ repeat: null })
            if (parseRepeat(r)) set({ repeat: r })
            else toast('Repeat not understood. Try "every mon" or "every 2 weeks".')
          }}
          className="num text-[13px]"
        />
        {!repeatOk && <span className="text-[12px] text-down">This repeat rule isn't understood.</span>}
      </Field>

      <Field label="Priority">
        <div className="flex flex-wrap gap-1.5">
          {([1, 2, 3, 4] as Priority[]).map((p) => {
            const on = todo.priority === p
            return (
              <button
                key={p}
                aria-pressed={on}
                onClick={() => set({ priority: p })}
                className={`btn min-h-8! px-3 text-[12.5px] ${on ? 'bg-white/[0.06]' : ''}`}
                style={on ? { borderColor: PRIORITY_COLOR[p], color: PRIORITY_COLOR[p] } : undefined}
              >
                <Flag className="h-3.5 w-3.5" style={{ color: PRIORITY_COLOR[p] }} />
                {settings.priorityNames[String(p) as '1']}
              </button>
            )
          })}
        </div>
      </Field>

      <Field label="Categories">
        <div className="flex flex-wrap gap-1.5">
          {settings.categories.map((c) => {
            const on = todo.categories.includes(c.name)
            return (
              <button
                key={c.name}
                aria-pressed={on}
                onClick={() =>
                  set({ categories: on ? todo.categories.filter((x) => x !== c.name) : [...todo.categories, c.name] })
                }
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[12.5px] transition-colors ${
                  on ? 'text-ink' : 'border-rule text-mute hover:text-ink'
                }`}
                style={on ? { borderColor: c.color, background: `${c.color}22` } : undefined}
              >
                <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />
                {c.name}
              </button>
            )
          })}
        </div>
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field label="Labels">
          <Draft
            aria-label="Labels"
            placeholder="exam, shop"
            value={todo.labels.join(', ')}
            onSave={(v) =>
              set({ labels: [...new Set(v.split(',').map((x) => x.trim().replace(/^@/, '')).filter(Boolean))] })
            }
            className="text-[13px]"
          />
        </Field>
        <Field label="Section">
          <Draft
            aria-label="Section"
            placeholder="e.g. Essays"
            value={todo.section ?? ''}
            onSave={(v) => set({ section: v.trim() || null })}
            className="text-[13px]"
          />
          {sections.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {sections.filter((s) => s !== todo.section).slice(0, 5).map((s) => (
                <button key={s} className="text-[11px] text-faint hover:text-mute" onClick={() => set({ section: s })}>
                  {s}
                </button>
              ))}
            </div>
          )}
        </Field>
      </div>

      <Field label={`Subtasks${todo.subtasks.length ? ` (${todo.subtasks.filter((s) => s.done).length}/${todo.subtasks.length})` : ''}`}>
        <ul className="m-0 space-y-1 p-0">
          {todo.subtasks.map((st) => (
            <li key={st.id} className="group flex list-none items-center gap-2">
              <input
                type="checkbox"
                checked={st.done}
                aria-label={`Subtask ${st.title}`}
                onChange={() => set({ subtasks: todo.subtasks.map((x) => (x.id === st.id ? { ...x, done: !x.done } : x)) })}
                className="h-4 w-4 accent-[#F26B2B]"
              />
              <span className={`flex-1 text-[14px] ${st.done ? 'text-faint line-through' : ''}`}>{st.title}</span>
              <button
                aria-label={`Remove subtask ${st.title}`}
                className="text-faint opacity-0 group-hover:opacity-100 hover:text-down focus:opacity-100"
                onClick={() => set({ subtasks: todo.subtasks.filter((x) => x.id !== st.id) })}
              >
                <Close className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!sub.trim()) return
            set({ subtasks: [...todo.subtasks, { id: newId('s'), title: sub.trim(), done: false }] })
            setSub('')
          }}
        >
          <input className="field text-[13px]" placeholder="Add a subtask" value={sub} onChange={(e) => setSub(e.target.value)} aria-label="New subtask" />
          <button className="btn shrink-0 px-3!" aria-label="Add subtask">
            <Plus />
          </button>
        </form>
      </Field>

      <div className="flex items-center justify-between border-t border-rule pt-4 text-[11.5px] text-faint">
        <span className="num">Created {todo.created.slice(0, 10)}</span>
        <button
          className="btn btn-quiet min-h-8! text-[12.5px] hover:text-down!"
          onClick={() => {
            const prev = deleteTodo(todo.id)
            onClose()
            if (prev) toast(`Deleted: ${prev.title}`, { label: 'Undo', run: () => restoreTodo(prev) })
          }}
        >
          <Trash className="h-3.5 w-3.5" /> Delete task
        </button>
      </div>
    </motion.div>
  )
}
