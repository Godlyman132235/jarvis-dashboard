// "Coming up": results and dividend dates for holdings and watchlist, plus RBA, Fed and RBI decision days (J17).
// The rules are lib/calendar.ts; company dates come from the daily research file. The day-before Discord ping is
// jobs/calendar.ts. Dates are Perth dates.
import { useMemo } from 'react'
import { calendarEvents, dayLabel, missingDates, type CalEvent } from '../lib/calendar'
import { addDays, todayPerth } from '../lib/dates'
import { useStore } from '../lib/store'
import { symbolOfLot } from '../lib/market'
import { ShowAllButton, useShowAll } from './ShowAll'
import { Box, Head, NoData } from './ui'
import { useResearch } from './useResearch'

/** Holdings and listed watchlist names, and the dates for them. */
export function useCalendar() {
  const lots = useStore((s) => s.lots)
  const watch = useStore((s) => s.watch)
  const research = useResearch()
  const today = todayPerth()
  const tickers = useMemo(
    () => [...new Set([...lots.map(symbolOfLot), ...watch.filter((w) => w.listed && w.ticker).map((w) => w.ticker!.toUpperCase())])],
    [lots, watch],
  )
  return useMemo(() => {
    const events = calendarEvents({ tickers, research: research.file, today })
    // while the file is still on its way, say so rather than listing every name as missing
    const missing = missingDates({ tickers, research: research.file, events })
    return { events, missing, today, error: research.file ? null : research.error, loading: !research.file && research.loading }
  }, [tickers, research, today])
}

const when = (date: string, today: string) => (date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : dayLabel(date))

function Row({ e, today, onOpen }: { e: CalEvent; today: string; onOpen: (s: string) => void }) {
  const title = e.ticker ? (
    <button className="text-left font-semibold text-ink hover:text-arc-hot pointer-coarse:min-h-11" onClick={() => onOpen(e.ticker!)}>{e.title}</button>
  ) : (
    <a className="font-semibold text-ink hover:text-arc-hot" href={e.url ?? undefined} target="_blank" rel="noreferrer">{e.title}</a>
  )
  return (
    <li className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 border-b border-rule/60 px-3 py-2 last:border-b-0">
      <time dateTime={e.perth} className={`num text-[12.5px] ${e.perth <= addDays(today, 1) ? 'text-arc-hot' : 'text-mute'}`}>{when(e.perth, today)}</time>
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 text-[13px]">
          {title}
          {e.expected && <span className="num rounded-[4px] border border-rule-2 px-1 text-[10px] leading-[15px] text-faint">expected</span>}
        </div>
        <div className="text-[11.5px] text-mute">{e.when}</div>
        {e.kind === 'results' && e.ticker && (
          <button className="text-left text-[11.5px] text-arc-hot hover:underline pointer-coarse:min-h-11" onClick={() => onOpen(`preview:${e.ticker}`)} aria-label={`Earnings preview for ${e.title}`}>Earnings preview →</button>
        )}
        {e.note && <div className="text-[11.5px] text-warn">{e.note}</div>}
        <div className="text-[10.5px] text-faint">{e.source} · checked {dayLabel(e.checked)}</div>
      </div>
    </li>
  )
}

/** One line on the home card: the soonest date. */
export function NextDate() {
  const { events, today } = useCalendar()
  const e = events[0]
  if (!e) return null
  return (
    <div className="truncate pt-1 text-[12px] text-mute">
      Coming up: <span className="num text-arc-hot">{when(e.perth, today)}</span> {e.title}{e.expected ? ' (expected)' : ''}
      {events.filter((x) => x.perth === e.perth).length > 1 && ` +${events.filter((x) => x.perth === e.perth).length - 1} more`}
    </div>
  )
}

export function ComingUp({ onOpen }: { onOpen: (s: string) => void }) {
  const c = useCalendar()
  const list = useShowAll(c.events, 6)
  return (
    <Box label="Coming up">
      <Head title="Coming up" source="Perth dates · company dates are expected, not confirmed" />
      {list.shown.length > 0 ? (
        <ul className="m-0 list-none p-0">
          {list.shown.map((e) => <Row key={e.id + e.date} e={e} today={c.today} onOpen={onOpen} />)}
        </ul>
      ) : (
        <p className="m-0 px-3 py-3 text-[13px] text-mute">No coming dates in the next 3 months.</p>
      )}
      <ShowAllButton list={list} />
      <div className="space-y-0.5 border-t border-rule px-3 py-2">
        {c.loading ? <NoData reason="company dates still loading" /> : c.error ? <NoData reason={`company dates: ${c.error}`} /> : c.missing.map((m) => (
          <div key={m.reason + m.what}><NoData reason={`${m.what}: ${m.reason}`} /></div>
        ))}
        <p className="m-0 text-[10.5px] text-faint">Discord #alerts gets one message the day before, outside quiet hours (Monday’s dates come on Saturday).</p>
      </div>
    </Box>
  )
}
