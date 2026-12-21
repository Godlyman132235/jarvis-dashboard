import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { todayPerth } from '../lib/dates'
import { remindTimesOf } from '../lib/alerts'
import { createTodo, updateTodo, useStore, type NewTask as Draft } from '../lib/store'
import { dueInfo, parseQuickAdd, type TodoRemind } from '../lib/todo'
import { CloseButton } from '../ui/CloseButton'
import { Plus } from '../ui/icons'
import { useReducedMotionSafe } from '../ui/motion'
import { closeOnEsc, usePopupOpen } from '../ui/popup'
import { toast } from '../ui/Toast'
import { CategoryPicker, Field, PriorityPicker, RepeatPicker } from './fields'
import { clock12, RemindField, remindText } from './RemindField'
import { usePingsOn } from '../lib/pings'

const EVENT = 'jarvis:new-task'

/** Open the New task section from anywhere (the q key, the full To-do page). */
export function openNewTask(): void {
  window.dispatchEvent(new Event(EVENT))
}

const blank = (): Draft => ({ title: '', desc: '', due: null, dueTime: null, priority: 4, categories: [], labels: [], repeat: null })

/** Asked once, right after a dated task with no time and no reminder is added. Never asked again for that task. */
function RemindAsk({ id, title, onDone }: { id: string; title: string; onDone: () => void }) {
  const [t1] = remindTimesOf(useStore((s) => s.alertSettings))
  const [custom, setCustom] = useState(false)
  const [hm, setHm] = useState('')
  const answer = (remind: TodoRemind | null) => {
    updateTodo(id, { remind })
    if (remind) toast(`Reminder set for ${remindText(remind)}`)
    onDone()
  }
  return (
    <div role="status" className="flex flex-wrap items-center gap-1.5 border-t border-rule px-3 py-2.5">
      <span className="mr-auto min-w-0 max-w-full truncate text-[12.5px] text-mute">Add a Discord reminder to “{title}”?</span>
      <button type="button" className="btn min-h-8! px-3! text-[12px]" onClick={() => answer({ time: t1 })}>
        {clock12(t1)}
      </button>
      <button type="button" className="btn min-h-8! px-3! text-[12px]" aria-expanded={custom} onClick={() => setCustom((c) => !c)}>
        Custom
      </button>
      <button type="button" className="btn btn-quiet min-h-8! px-3! text-[12px]" onClick={() => answer(null)}>
        No thanks
      </button>
      {custom && (
        <form
          className="flex basis-full items-center gap-1.5"
          onSubmit={(e) => {
            e.preventDefault()
            if (hm) answer({ time: hm })
          }}
        >
          <input type="time" aria-label="Reminder time (Perth)" className="field num w-auto! py-1.5! text-[13px]" value={hm} onChange={(e) => setHm(e.target.value)} autoFocus />
          <button className="btn btn-arc min-h-8! px-3! text-[12px]" disabled={!hm}>
            Set
          </button>
        </form>
      )}
    </div>
  )
}

/** The one place tasks are created. Every field can be set before the task exists. */
export function NewTask() {
  const pings = usePingsOn()
  const [open, setOpen] = useState(false)
  const [d, setD] = useState<Draft>(blank)
  const [labels, setLabels] = useState('')
  const [error, setError] = useState('')
  const [ask, setAsk] = useState<{ id: string; title: string } | null>(null)
  const title = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLElement>(null)
  const cats = useStore((s) => s.settings.categories)
  const today = todayPerth()
  const m = useReducedMotionSafe()

  useEffect(() => {
    const on = () => {
      setOpen(true)
      requestAnimationFrame(() => {
        root.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        title.current?.focus()
      })
    }
    window.addEventListener(EVENT, on)
    return () => window.removeEventListener(EVENT, on)
  }, [])

  usePopupOpen(open)
  // Esc closes just this popup, wherever focus is (the app-level Esc ignores it while we are open)
  const closeRef = useRef<() => void>(() => {})
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => closeOnEsc(e, () => closeRef.current())
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }))
  const close = () => {
    setOpen(false)
    setD(blank())
    setLabels('')
    setError('')
  }
  closeRef.current = close

  // what the title shortcuts will fill in (only for fields still empty)
  const q = d.title.trim() ? parseQuickAdd(d.title, today, cats.map((c) => c.name)) : null
  const hints: string[] = []
  if (q) {
    if (!d.due && q.due) hints.push(dueInfo(q, today).label)
    else if (!d.dueTime && q.dueTime) hints.push(`at ${q.dueTime}`)
    if (!d.repeat && q.repeat) hints.push(q.repeat)
    if (d.priority === 4 && q.priority < 4) hints.push(`P${q.priority}`)
    if (pings && d.remind === undefined && q.remind) hints.push(`remind ${remindText(q.remind)}`)
    hints.push(...q.categories.filter((c) => !d.categories.includes(c)).map((c) => `#${c}`))
    hints.push(...q.labels.map((l) => `@${l}`))
  }

  const submit = () => {
    if (!d.title.trim()) {
      setError('Give the task a name first.')
      title.current?.focus()
      return
    }
    const t = createTodo({ ...d, labels: labels.split(',').map((x) => x.trim().replace(/^@/, '')).filter(Boolean) })
    if (!t) {
      setError('The name was only shortcuts. Add some words, e.g. “Essay draft fri”.')
      title.current?.focus()
      return
    }
    toast(`Added: ${t.title}${t.due ? ` (${dueInfo(t, today).label.replace(/^due /, '')})` : ''}`)
    // Discord reminders are Jarvis-only (edition.ts)
    setAsk(pings && t.due && !t.dueTime && t.remind === undefined ? { id: t.id, title: t.title } : null)
    setD(blank())
    setLabels('')
    setError('')
    title.current?.focus()
  }

  return (
    <section ref={root} aria-labelledby="new-task-h" className="rounded-xl border border-rule bg-slate-2/70 xl:flex xl:min-h-0 xl:flex-col">
      <h3 id="new-task-h" className="sr-only">New task</h3>
      {!open ? (
        <button
          onClick={() => {
            setOpen(true)
            requestAnimationFrame(() => title.current?.focus())
          }}
          className="group flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[13.5px] text-mute transition-colors hover:text-ink"
        >
          <span className="grid h-6 w-6 place-items-center rounded-full bg-arc text-[#021016] shadow-[0_0_14px_rgb(28_203_232/0.45)] transition-transform group-hover:scale-105">
            <Plus className="h-3.5 w-3.5" />
          </span>
          New task
          <kbd className="num ml-auto hidden rounded border border-rule px-1.5 text-[10.5px] text-faint lg:inline">Q</kbd>
        </button>
      ) : null}
      <AnimatePresence initial={false}>
        {open && (
          <motion.form
            key="form"
            {...m.drawer}
            className="overflow-hidden xl:flex xl:min-h-0 xl:flex-col"
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <div className="scroll-quiet space-y-4 p-3 xl:min-h-0 xl:flex-1 xl:overflow-y-auto">
              <div className="flex items-center">
                <span className="text-[14px] font-medium">New task</span>
                <span className="ml-auto mr-1 hidden text-[11px] text-faint sm:inline">Esc to close</span>
                <CloseButton onClick={close} />
              </div>

              <Field label="Task" htmlFor="nt-title">
                <input
                  ref={title}
                  id="nt-title"
                  name="title"
                  autoComplete="off"
                  enterKeyHint="done"
                  className="field text-[14px]"
                  placeholder="Essay draft fri 5pm…"
                  value={d.title}
                  onChange={(e) => {
                    set({ title: e.target.value })
                    setError('')
                  }}
                  aria-invalid={!!error}
                  aria-describedby="nt-hint"
                />
                <span id="nt-hint" className="text-[11.5px]" aria-live="polite">
                  {error ? (
                    <span className="text-down">{error}</span>
                  ) : hints.length ? (
                    <span className="num text-arc-hot">Will set: {hints.join('  ')}</span>
                  ) : (
                    <span className="text-faint">Shortcuts work here too: fri, 5pm, p1, #School.</span>
                  )}
                </span>
              </Field>

              <Field label="Description" htmlFor="nt-desc">
                <textarea
                  id="nt-desc"
                  name="description"
                  rows={3}
                  className="field scroll-quiet resize-y text-[13.5px] leading-relaxed"
                  placeholder="Notes, links, what done looks like…"
                  value={d.desc}
                  onChange={(e) => set({ desc: e.target.value })}
                />
              </Field>

              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-2">
                <Field label="Due date" htmlFor="nt-due">
                  <input
                    id="nt-due"
                    name="due"
                    type="date"
                    className="field num min-w-0 px-2! text-[12.5px]"
                    value={d.due ?? ''}
                    onChange={(e) => set({ due: e.target.value || null })}
                  />
                </Field>
                <Field label="Time" htmlFor="nt-time">
                  <input
                    id="nt-time"
                    name="time"
                    type="time"
                    className="field num min-w-0 px-2! text-[12.5px]"
                    value={d.dueTime ?? ''}
                    onChange={(e) => set({ dueTime: e.target.value || null })}
                  />
                </Field>
              </div>

              <RemindField
                id="nt-remind"
                value={d.remind}
                onChange={(remind) => set({ remind })}
                todo={{ due: d.due ?? q?.due ?? null, dueTime: d.dueTime ?? q?.dueTime ?? null }}
              />

              <Field label="Priority">
                <PriorityPicker compact value={d.priority} onChange={(priority) => set({ priority })} />
              </Field>

              <Field label="Categories">
                <CategoryPicker value={d.categories} onChange={(categories) => set({ categories })} />
              </Field>

              <Field label="Repeat">
                <RepeatPicker id="nt-repeat" value={d.repeat} onChange={(repeat) => set({ repeat })} />
              </Field>

              <Field label="Labels" htmlFor="nt-labels">
                <input
                  id="nt-labels"
                  name="labels"
                  autoComplete="off"
                  className="field text-[13px]"
                  placeholder="exam, shop…"
                  value={labels}
                  onChange={(e) => setLabels(e.target.value)}
                />
              </Field>

              <div className="flex items-center gap-2 pt-1">
                <button type="submit" className="btn btn-arc flex-1">
                  Add task
                </button>
                <button type="button" className="btn btn-quiet" onClick={close}>
                  Cancel
                </button>
              </div>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
      {ask && <RemindAsk key={ask.id} {...ask} onDone={() => setAsk(null)} />}
    </section>
  )
}
