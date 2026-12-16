// The Google-Calendar-like week. FullCalendar v7 (MIT) draws the grid; everything else is ours.
import FullCalendar, { type CalendarApi, type CalendarRef } from '@fullcalendar/react'
import dayGridPlugin from '@fullcalendar/react/daygrid'
import interactionPlugin from '@fullcalendar/react/interaction'
import listPlugin from '@fullcalendar/react/list'
import pulseTheme from '@fullcalendar/react/themes/pulse'
import timeGridPlugin from '@fullcalendar/react/timegrid'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FEATURES } from '../edition'
import { addDays, DAY_LONG, DAY_SHORT, prettyTime, timeRange, todayPerth, weekday } from '../lib/dates'
import { expandRepeats, hmToMin, iso, minToHm, ms, occurrenceRef, startOfWeek, toPerthIso, wall } from '../lib/schedule'
import { addMark, applyStandardWeek, deleteBlock, deleteMark, isSeriesOccurrence, moveRoutine, restoreBlocks, saveStandardWeek, topUpRoutine, updateBlock, useStore, type Scope } from '../lib/store'
import { Chevron } from '../ui/icons'
import { usePopupOpen } from '../ui/popup'
import { toast } from '../ui/Toast'
import { BlockEditor, catColor, draftFrom, HoursChart, PinChips, remember, runUndo, type Draft } from './parts'
import './blocks.css'
import './schedule.css'

type ViewKind = 'timeGridWeek' | 'timeGrid3' | 'timeGridDay' | 'dayGridMonth' | 'list7'

/** FullCalendar strings -> our Perth ISO (adds +08:00 when FullCalendar gives wall time). */
export function fcIso(s: string): string {
  return toPerthIso(Date.parse(/[zZ]|[+-]\d\d:\d\d$/.test(s) ? s : `${s}+08:00`))
}

function useNarrow() {
  const [n, setN] = useState(() => matchMedia('(max-width: 767px)').matches)
  useEffect(() => {
    const m = matchMedia('(max-width: 767px)')
    const on = () => setN(m.matches)
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [])
  return n
}

interface PendingMove {
  id: string
  start: string
  end: string
  allDay: boolean
  revert: () => void
}

const DAY = 86400_000
/** "24:00" -> FullCalendar duration; also clamps a bad saved range back to the default. */
export function shownHours(h: { start: string; end: string }): { min: string; max: string; hours: number } {
  const a = hmToMin(h.start)
  const z = h.end === '24:00' ? 1440 : hmToMin(h.end)
  if (!(z > a)) return { min: '00:00', max: '24:00', hours: 24 }
  return { min: minToHm(a), max: z === 1440 ? '24:00' : minToHm(z), hours: (z - a) / 60 }
}

export function SchedulePage() {
  const blocks = useStore((s) => s.blocks)
  const cats = useStore((s) => s.schedCats)
  const pins = useStore((s) => s.pins)
  const marks = useStore((s) => s.marks)
  const template = useStore((s) => s.template)
  const hours = shownHours(useStore((s) => s.schedHours))
  const narrow = useNarrow()
  const cal = useRef<CalendarRef>(null)
  const api = (): CalendarApi | undefined => cal.current?.getApi()
  const [ready, setReady] = useState(false)
  const [view, setView] = useState<ViewKind>(narrow ? 'timeGridDay' : 'timeGridWeek')
  const [title, setTitle] = useState('')
  const [rangeStart, setRangeStart] = useState(startOfWeek(todayPerth()))
  // what FullCalendar has on screen (month view shows parts of other months too)
  const [range, setRange] = useState(() => ({ a: ms(iso(startOfWeek(todayPerth()), '00:00')) - 7 * DAY, z: ms(iso(startOfWeek(todayPerth()), '00:00')) + 42 * DAY }))
  const [draft, setDraft] = useState<Draft | null>(null)
  const [pending, setPending] = useState<PendingMove | null>(null)
  const [armed, setArmed] = useState<string | null>(null)
  const [filter, setFilter] = useState<string | null>(null)

  useEffect(() => topUpRoutine(todayPerth()), [])
  // let the page finish its open animation before FullCalendar measures (it dislikes scaled parents)
  useEffect(() => {
    const t = window.setTimeout(() => setReady(true), 380)
    return () => window.clearTimeout(t)
  }, [])

  // month view: the panel still talks about the week you're in
  const weekStart = view === 'dayGridMonth' ? startOfWeek(todayPerth()) : startOfWeek(rangeStart)
  const pinById = useMemo(() => new Map(pins.map((p) => [p.id, p])), [pins])
  // FullCalendar keeps the first version of its callbacks, so they read the latest state from here
  // repeats are one stored block with a rule: expand only what is on screen (plus a day each side)
  const shown = useMemo(() => expandRepeats(blocks, range.a - DAY, range.z + DAY), [blocks, range])
  const live = useRef({ armed, blocks: shown, raw: blocks, pinById })
  live.current = { armed, blocks: shown, raw: blocks, pinById }
  const hasAllDay = shown.some((b) => b.allDay)

  const events = useMemo(() => {
    const month = view === 'dayGridMonth'
    // phone grid: routine (sleep, school, training) sits behind as a shaded band, so the lessons
    // and plans inside it get the full column width instead of a sliver beside it
    // (only where it overlaps a plan of yours: Sleep or Muay Thai alone stay normal blocks you can drag)
    const behind = narrow && view.startsWith('timeGrid')
    const own = shown.filter((o) => o.source !== 'routine' && !o.allDay)
    const covers = (b: (typeof shown)[number]) => own.some((o) => ms(o.start) < ms(b.end) && ms(o.end) > ms(b.start))
    const ev = shown.filter((b) => !((month || view === 'list7') && b.source === 'routine' && b.category === 'Rest')).map((b) => {
      const routine = b.source === 'routine'
      const dim = filter ? !(b.pins ?? []).includes(filter) : false
      const sd = wall(b.start).date
      const ed = wall(b.end).date
      const day = b.allDay ? { allDay: true, start: sd, end: ed > sd ? ed : addDays(sd, 1) } : { start: b.start, end: b.end }
      return {
        id: b.id,
        title: b.title,
        ...day,
        // routine blocks drag and resize too: the change is kept for every week (moveRoutine)
        startEditable: true,
        durationEditable: true,
        ...(behind && routine && covers(b) ? { display: 'background' } : {}),
        extendedProps: { kind: 'block', routine, dim, color: catColor(cats, b), pins: (b.pins ?? []).map((p) => pinById.get(p)?.icon ?? '').join(''), repeats: !!b.recurrenceId, location: b.location ?? null },
      }
    })
    const mk = marks
      .filter((m) => m.time && (!filter || m.pinId === filter))
      .map((m) => {
        const p = pinById.get(m.pinId)
        return {
          id: `mark:${m.id}`,
          title: `${p?.icon ?? '📍'} ${p?.name ?? 'Pin'}`,
          start: iso(m.date, m.time!),
          end: toPerthIso(ms(iso(m.date, m.time!)) + 15 * 60000),
          editable: false,
          extendedProps: { kind: 'mark', color: p?.color ?? '#1ccbe8', markId: m.id },
        }
      })
    return [...ev, ...mk]
  }, [shown, marks, cats, pinById, filter, view, narrow])

  usePopupOpen(!!(armed || pending || draft))
  // Esc first stops placing a pin, then closes the editor, before it can close the page
  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (armed) setArmed(null)
      else if (pending) (pending.revert(), setPending(null))
      else if (draft) setDraft(null)
      else return
      e.stopPropagation()
      e.preventDefault()
    }
    window.addEventListener('keydown', onEsc, true)
    return () => window.removeEventListener('keydown', onEsc, true)
  }, [armed, pending, draft])

  // ---------- keyboard (Google Calendar's keys) ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT')) return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const a = api()
      const k = e.key.toLowerCase()
      if (k === 't') a?.today()
      else if (k === 'j' || k === 'n') a?.next()
      else if (k === 'k' || k === 'p') a?.prev()
      else if (k === 'd') changeView('timeGridDay')
      else if (k === 'w') changeView('timeGridWeek')
      else if (k === 'm') changeView('dayGridMonth')
      else if (k === 'x') changeView('timeGrid3')
      else if (k === 'a') changeView('list7')
      else if (k === 'c') newAt(todayPerth(), nextHalfHour())
      else if (k === 'z') runUndo()
      else if ((k === 'delete' || k === 'backspace') && draft?.id) {
        const b = shown.find((x) => x.id === draft.id)
        if (b && !isSeriesOccurrence(b.id)) {
          const gone = deleteBlock(b.id)
          remember(`Deleted ${b.title}`, () => restoreBlocks(gone))
          setDraft(null)
        }
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  function changeView(v: ViewKind) {
    setView(v)
    api()?.changeView(v)
  }
  function nextHalfHour() {
    const m = wall(Date.now()).min
    return minToHm(Math.min(23 * 60, Math.ceil((m + 1) / 30) * 30))
  }
  function newAt(date: string, start: string, end?: string, allDay = false) {
    const cat = cats[0]?.name ?? 'Study'
    setDraft({ id: null, title: '', category: cat, date, start, end: end ?? minToHm(Math.min(1439, (Number(start.slice(0, 2)) + 1) * 60 + Number(start.slice(3)))), color: null, note: '', pins: [], allDay, location: '', remindMin: 5, repeat: null })
  }

  const commitMove = (p: PendingMove, scope: Scope) => {
    const b = live.current.blocks.find((x) => x.id === p.id)
    const ch = updateBlock(p.id, { start: p.start, end: p.end, allDay: p.allDay }, scope)
    const more = scope === 'all' ? ' and the whole series' : scope === 'following' && isSeriesOccurrence(p.id) ? ' and the ones after it' : ''
    remember(`Moved ${b?.title ?? 'block'}${more}`, () => restoreBlocks(ch))
    setPending(null)
  }

  const onChange = (info: { event: { id: string; startStr: string; endStr: string; allDay: boolean }; revert: () => void }) => {
    const id = info.event.id
    const b = live.current.blocks.find((x) => x.id === id)
    if (!b) return info.revert()
    const allDay = info.event.allDay
    // all-day: FullCalendar gives dates; store midnight to midnight (end exclusive)
    const start = allDay ? iso(info.event.startStr.slice(0, 10), '00:00') : fcIso(info.event.startStr)
    const end = allDay
      ? iso(info.event.endStr ? info.event.endStr.slice(0, 10) : addDays(info.event.startStr.slice(0, 10), 1), '00:00')
      : info.event.endStr ? fcIso(info.event.endStr) : toPerthIso(ms(start) + (b.allDay ? 3600_000 : ms(b.end) - ms(b.start)))
    const p = { id, start, end, allDay, revert: info.revert }
    if (b.source === 'routine') {
      // routine has no all-day form; anything else changes that block on every week from here
      const undo = allDay || b.allDay ? null : moveRoutine(id, start, end)
      if (!undo) return info.revert()
      remember(`${b.title} changed for every ${DAY_LONG[weekday(wall(b.start).date)]} from now on`, undo)
      return
    }
    if (isSeriesOccurrence(id)) setPending(p)
    else commitMove(p, 'one')
  }

  const viewLabel: Record<ViewKind, string> = { timeGridDay: 'Day', timeGrid3: '3 days', timeGridWeek: 'Week', dayGridMonth: 'Month', list7: 'List' }
  const views: ViewKind[] = narrow ? ['timeGridDay', 'timeGrid3', 'list7', 'dayGridMonth'] : ['timeGridDay', 'timeGridWeek', 'dayGridMonth']
  const today = todayPerth()

  return (
    // lg+: fill the page height exactly (no page scroll, no dead space); smaller screens scroll as before
    <div className="grid gap-6 lg:h-full lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_320px] lg:grid-rows-[minmax(0,1fr)]">
      <div className="min-w-0 lg:flex lg:min-h-0 lg:flex-col">
        {/* toolbar */}
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <button className="btn min-h-9! text-[13px]" onClick={() => api()?.today()} aria-keyshortcuts="t">Today</button>
          <div className="flex">
            <button className="btn btn-quiet px-2!" aria-label="Previous" aria-keyshortcuts="k" onClick={() => api()?.prev()}>
              <Chevron className="rotate-180" />
            </button>
            <button className="btn btn-quiet px-2!" aria-label="Next" aria-keyshortcuts="j" onClick={() => api()?.next()}>
              <Chevron />
            </button>
          </div>
          <h3 className="m-0 min-w-0 truncate font-sans text-[18px] tabular-nums text-ink" aria-live="polite">{title}</h3>
          <div className="ml-auto flex rounded-full border border-rule p-0.5" role="radiogroup" aria-label="View">
            {views.map((v) => (
              <button key={v} role="radio" aria-checked={view === v} onClick={() => changeView(v)}
                className={`relative rounded-full px-3 py-1 text-[12.5px] pointer-coarse:py-2.5 ${view === v ? 'text-ink' : 'text-mute hover:text-ink'}`}>
                {view === v && <motion.span layoutId="sched-view" className="absolute inset-0 rounded-full bg-white/[0.08]" />}
                <span className="relative">{viewLabel[v]}</span>
              </button>
            ))}
          </div>
        </div>
        {filter && (
          <p className="mt-0 mb-2 text-[12.5px] text-mute">
            Showing only blocks with {pinById.get(filter)?.icon} {pinById.get(filter)?.name}.{' '}
            <button className="text-arc-hot underline-offset-2 hover:underline" onClick={() => setFilter(null)}>Show everything</button>
          </p>
        )}
        <AnimatePresence>
          {pending && (
            <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-arc/40 bg-dim-arc/30 px-3 py-2 text-[13px]" role="group" aria-label="Move which blocks?">
              <span>This block repeats. Move:</span>
              <button className="btn min-h-8! text-[12.5px]" onClick={() => commitMove(pending, 'one')}>This block</button>
              <button className="btn min-h-8! text-[12.5px]" onClick={() => commitMove(pending, 'following')}>This and following</button>
              <button className="btn min-h-8! text-[12.5px]" onClick={() => commitMove(pending, 'all')}>All</button>
              <button className="btn btn-quiet min-h-8! text-[12.5px]" onClick={() => (pending.revert(), setPending(null))}>Cancel</button>
            </motion.div>
          )}
        </AnimatePresence>

        {view !== 'dayGridMonth' && view !== 'list7' && (
          <DayPins
            from={rangeStart}
            days={view === 'timeGridDay' ? 1 : view === 'timeGrid3' ? 3 : 7}
            armed={armed}
            filter={filter}
          />
        )}
        <div className={`jarvis-cal h-[min(72dvh,760px)] min-h-[440px] lg:h-auto lg:min-h-[420px] lg:flex-1 ${armed ? 'cursor-crosshair' : ''}`} data-color-scheme="dark">
          {ready ? (
            <FullCalendar
              ref={cal}
              plugins={[pulseTheme, timeGridPlugin, dayGridPlugin, listPlugin, interactionPlugin]}
              colorScheme="dark"
              initialView={view}
              views={{ timeGrid3: { type: 'timeGrid', duration: { days: 3 } }, list7: { type: 'list', duration: { days: 7 } } }}
              timeZone="Australia/Perth"
              firstDay={1}
              height="100%"
              allDaySlot={hasAllDay}
              allDayText="All day"
              slotMinTime={hours.min}
              slotMaxTime={hours.max}
              // desktop: the chosen hours fill the panel. Phone: each half hour gets real height and the grid scrolls
              expandRows={!narrow}
              noEventsContent="Nothing planned these days."
              nowIndicator
              scrollTime={minToHm(Math.max(hmToMin(hours.min), wall(Date.now()).min - 120))}
              slotDuration={narrow ? '00:30:00' : '01:00:00'}
              snapDuration="00:15:00"
              editable
              // stretch a block from either edge: top changes the start, bottom the end
              eventResizableFromStart
              columnEventBeforeClass={(info: { isStartResizable?: boolean }) => (info.isStartResizable ? 'jb-grip jb-grip-top' : '')}
              columnEventAfterClass={(info: { isEndResizable?: boolean }) => (info.isEndResizable ? 'jb-grip jb-grip-bottom' : '')}
              selectable
              selectMirror
              selectMinDistance={6}
              eventLongPressDelay={350}
              selectLongPressDelay={350}
              // a 30-minute block never drops below the 10px minimum, so it can't bump its neighbour
              // into a half-width column; on short windows the grid scrolls a little instead
              slotMinHeight={narrow ? 30 : 22}
              eventMinHeight={10}
              slotEventOverlap={false}
              dayMaxEvents={3}
              eventColor="transparent"
              eventContrastColor="#F2F2F2"
              slotHeaderFormat={{ hour: 'numeric', minute: '2-digit', omitZeroMinute: true, meridiem: 'short' }}
              events={events}
              datesSet={(info: { view: { title: string; currentStart: Date; activeStart: Date; activeEnd: Date } }) => {
                setTitle(info.view.title)
                setRangeStart(wall(info.view.currentStart).date)
                setRange((r) => {
                  const a = info.view.activeStart.getTime()
                  const z = info.view.activeEnd.getTime()
                  return r.a === a && r.z === z ? r : { a, z }
                })
              }}
              dayHeaderContent={(arg: { date: Date; isToday?: boolean; weekdayText?: string; dayNumberText?: string; text: string }) => {
                const date = wall(arg.date).date
                if (view === 'dayGridMonth') return <span className="text-[12px] text-mute">{arg.weekdayText ?? arg.text}</span>
                return (
                  <div className={`jd ${date === today ? 'today' : ''}`}>
                    <span className="jd-w">{DAY_SHORT[weekday(date)]}</span>
                    <span className="jd-n">{Number(date.slice(8))}</span>
                  </div>
                )
              }}
              eventContent={(arg: { view: { type: string }; event: { id: string; title: string; display?: string; startStr: string; endStr: string; allDay: boolean; extendedProps: Record<string, unknown> } }) => {
                const x = arg.event.extendedProps
                const style = { ['--c' as string]: x.color as string }
                if (x.kind === 'mark') return <div className="jb mark" style={style}>{arg.event.title}</div>
                // phone grid: routine drawn behind, labelled in the corner
                if (arg.event.display === 'background') return <div className="jb-bg" style={style}>{arg.event.title}</div>
                // List view: FullCalendar shows the time; we show the title, repeat mark, pins and place
                if (view === 'list7')
                  return (
                    <span className={`jl ${x.routine ? 'routine' : ''}`}>
                      <span className="jl-time">{arg.event.allDay ? 'All day' : timeRange(wall(fcIso(arg.event.startStr)).hm, wall(fcIso(arg.event.endStr || arg.event.startStr)).hm)}</span>
                      <span className="jl-title">{arg.event.title}</span>
                      {x.repeats ? <span className="jb-rep" aria-label="repeats"> ↻</span> : null}
                      {x.pins ? <span className="jb-pins"> {x.pins as string}</span> : null}
                      {x.location ? <span className="jl-loc"> · {x.location as string}</span> : null}
                    </span>
                  )
                const rep = x.repeats ? <span className="jb-rep" aria-label="repeats">↻</span> : null
                if (arg.event.allDay) return <div className={`jb allday ${x.dim ? 'dim' : ''} ${draft?.id === arg.event.id ? 'selected' : ''}`} style={style}><span className="jb-title">{arg.event.title}</span>{rep}{x.pins ? <span className="jb-pins">{x.pins as string}</span> : null}</div>
                const s = fcIso(arg.event.startStr)
                const e = fcIso(arg.event.endStr || arg.event.startStr)
                const cls = `jb ${arg.view.type === 'dayGridMonth' ? 'flat' : ''} ${x.routine ? 'routine' : ''} ${x.dim ? 'dim' : ''} ${draft?.id === arg.event.id ? 'selected' : ''}`
                const range = timeRange(wall(s).hm, wall(e).hm)
                // blocks.css decides how much shows from the block's real size (title first, then time)
                return (
                  <div className={cls} style={style} title={`${arg.event.title} ${range}${x.location ? ` · ${x.location as string}` : ''}`}>
                    <div className="jb-in">
                      <div className="jb-title">{arg.event.title}{rep}{x.pins ? <span className="jb-pins">{x.pins as string}</span> : null}</div>
                      <div className="jb-time">{range}{x.location ? <span className="jb-loc"> · {x.location as string}</span> : null}</div>
                    </div>
                  </div>
                )
              }}
              select={(info: { startStr: string; endStr: string; allDay: boolean; view: { calendar: { unselect: () => void } } }) => {
                const s = wall(fcIso(info.allDay ? `${info.startStr.slice(0, 10)}T00:00:00` : info.startStr))
                const e = wall(fcIso(info.endStr))
                const { armed: a, pinById: pins } = live.current
                if (info.allDay && !a) {
                  newAt(s.date, '09:00', '10:00', true)
                  info.view.calendar.unselect()
                  return
                }
                if (a) {
                  addMark(a, s.date, s.hm)
                  toast(`Pinned ${pins.get(a)?.name} at ${prettyTime(s.hm)}`)
                } else newAt(s.date, s.hm, e.hm)
                info.view.calendar.unselect()
              }}
              dateClick={(info: { dateStr: string; allDay: boolean }) => {
                const dateOnly = info.dateStr.length === 10 // month view and the all-day row give a date
                const w = wall(fcIso(dateOnly ? `${info.dateStr}T09:00:00` : info.dateStr))
                const { armed: a, pinById: pins } = live.current
                if (dateOnly && !a) return newAt(w.date, '09:00', '10:00', info.allDay && view !== 'dayGridMonth')
                if (a && dateOnly) {
                  addMark(a, w.date, null)
                  toast(`Pinned ${pins.get(a)?.name} to ${DAY_SHORT[weekday(w.date)]} ${Number(w.date.slice(8))}`)
                } else if (a) {
                  addMark(a, w.date, w.hm)
                  toast(`Pinned ${pins.get(a)?.name} at ${prettyTime(w.hm)}`)
                } else newAt(w.date, w.hm)
              }}
              eventClick={(info: { event: { id: string; extendedProps: Record<string, unknown> } }) => {
                if (info.event.extendedProps.kind === 'mark') {
                  deleteMark(info.event.extendedProps.markId as string)
                  toast('Pin removed from that time')
                  return
                }
                const b = live.current.blocks.find((x) => x.id === info.event.id)
                if (!b) return
                const a = live.current.armed
                if (a) {
                  // placing a pin + clicking a block = pin that block
                  if (!(b.pins ?? []).includes(a)) {
                    const prev = updateBlock(b.id, { pins: [...(b.pins ?? []), a] }, 'one')
                    remember(`Pinned ${live.current.pinById.get(a)?.name} to ${b.title}`, () => restoreBlocks(prev))
                  }
                  return
                }
                // one occurrence of a series: the editor shows (and can change) the series' rule
                const ref = occurrenceRef(b.id)
                setDraft(draftFrom(b, ref ? (live.current.raw.find((m) => m.id === ref.masterId)?.repeat ?? null) : (b.repeat ?? null)))
              }}
              eventDrop={onChange}
              eventResize={onChange}
            />
          ) : (
            <div className="h-full animate-pulse rounded-xl bg-white/[0.02]" aria-hidden />
          )}
        </div>
        <p className="mt-2 mb-0 text-[11.5px] text-faint">
          Drag on empty time to add. Drag a block to move it, its bottom edge to resize.{FEATURES.routine && ' Faded, striped blocks are your routine: dragging one changes it for every week from then on.'}
          <span className="hidden lg:inline"> Keys: c new, t today, j/k next/previous, d/w/m view, z undo, Delete removes the open block.</span>
        </p>
      </div>

      {/* side panel: editor when a block is open, otherwise the week at a glance */}
      <aside className="scroll-quiet min-w-0 space-y-6 lg:max-h-full lg:self-start lg:overflow-y-auto">
        <AnimatePresence mode="wait">
          {draft ? (
            <motion.div key="ed" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }}
              className="rounded-xl border border-rule bg-slate-2/80 p-4 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-[55] max-lg:max-h-[78dvh] max-lg:overflow-y-auto max-lg:rounded-b-none max-lg:bg-[#08111a] max-lg:pb-[calc(var(--ask-space)+8px)] max-lg:shadow-[0_-20px_60px_rgb(0_0_0/0.6)]">
              <BlockEditor draft={draft} onClose={() => setDraft(null)} />
            </motion.div>
          ) : (
            <motion.div key="wk" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6 rounded-xl border border-rule bg-slate-2/80 p-4">
              <HoursChart weekStart={weekStart} />
              <PinChips pins={pins} armed={armed} setArmed={setArmed} filter={filter} setFilter={setFilter} />
              <section aria-labelledby="std-h">
                <h3 id="std-h" className="m-0 text-[14px] font-medium">Standard week</h3>
                <p className="mt-1 mb-3 text-[12.5px] text-mute">
                  {template.length ? `${template.length} block${template.length === 1 ? '' : 's'} saved.` : 'Not saved yet.'}{FEATURES.routine && ' Routine is always added for you.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button className="btn min-h-8! text-[12.5px]" onClick={() => {
                    const n = saveStandardWeek(weekStart)
                    toast(n ? `Saved this week's ${n} block${n === 1 ? '' : 's'} as your standard week` : 'This week has no blocks of your own to save yet')
                  }}>Save this week as standard</button>
                  <button className="btn min-h-8! text-[12.5px]" disabled={!template.length} onClick={() => {
                    const added = applyStandardWeek(weekStart)
                    if (added.length) remember(`Added ${added.length} block${added.length === 1 ? '' : 's'} from your standard week`, () => added.forEach((b) => deleteBlock(b.id)))
                    else toast('Your standard week is already on this week')
                  }}>Apply to this week</button>
                </div>
              </section>
            </motion.div>
          )}
        </AnimatePresence>
      </aside>
    </div>
  )
}

export default SchedulePage

/** Pins on whole days for the days on screen, and (while a pin is being placed) a button per day. */
function DayPins({ from, days, armed, filter }: { from: string; days: number; armed: string | null; filter: string | null }) {
  const marks = useStore((s) => s.marks)
  const pins = useStore((s) => s.pins)
  const dates = Array.from({ length: days }, (_, i) => addDays(from, i))
  const shown = marks.filter((m) => !m.time && dates.includes(m.date) && (!filter || m.pinId === filter))
  if (!shown.length && !armed) return null
  const pin = (id: string) => pins.find((p) => p.id === id)
  return (
    <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[12.5px]" aria-label="Pins on days">
      {shown.map((m) => (
        <button key={m.id} className="inline-flex items-center gap-1 rounded-full border border-rule px-2.5 py-0.5 text-mute hover:border-down/60 hover:text-ink"
          title="Remove this pin from the day" onClick={() => { deleteMark(m.id); toast(`Removed ${pin(m.pinId)?.name ?? 'pin'}`) }}>
          <span aria-hidden>{pin(m.pinId)?.icon}</span>
          {pin(m.pinId)?.name} <span className="num text-faint">{DAY_SHORT[weekday(m.date)]} {Number(m.date.slice(8))}</span>
          <span aria-hidden className="text-faint">×</span>
        </button>
      ))}
      {armed && (
        <>
          <span className="ml-1 text-arc-hot">Pin {pin(armed)?.icon} {pin(armed)?.name} to a day:</span>
          {dates.map((d) => (
            <button key={d} className="jd-add" onClick={() => { addMark(armed, d, null); toast(`Pinned ${pin(armed)?.name} to ${DAY_SHORT[weekday(d)]} ${Number(d.slice(8))}`) }}>
              {DAY_SHORT[weekday(d)]} {Number(d.slice(8))}
            </button>
          ))}
        </>
      )}
    </div>
  )
}
