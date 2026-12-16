// Glance (#/glance): the Mac desktop widget window (330×480). Portfolio, Now/Next, to-dos and the
// status dots, from the same code as the rest of the app. Research only, not advice.
import { useEffect, useState } from 'react'
import { useHoldings } from '../finance/data'
import { APP_NAME } from '../edition'
import { addDays, todayPerth } from '../lib/dates'
import { useApi } from '../lib/live'
import { asOfLabel, money, pct, tone, type Fx } from '../lib/market'
import { PART_NAME, PARTS } from '../lib/health'
import { blocksForDays, currentBlock, nextBlock, wall } from '../lib/schedule'
import { useStore } from '../lib/store'
import { compareTodos, dueInfo } from '../lib/todo'
import { GLYPH } from './StatusBoard'
import { useHealth } from './useHealth'

// short names so all eight fit four to a row in 330 px
const SHORT: Partial<Record<(typeof PARTS)[number], string>> = { summaries: 'Summary', reminders: 'Remind' }

const hm12 = (hm: string) => {
  const [h, m] = hm.split(':').map(Number)
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`
}

function useTick(ms: number) {
  const [, set] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => set((n) => n + 1), ms)
    return () => window.clearInterval(t)
  }, [ms])
}

export default function Glance() {
  useTick(30_000)
  const h = useHoldings()
  const usd = useApi<Fx>(h.lots.length ? '/api/fx?base=USD&to=AUD&date=latest' : null, 3600_000)
  const blocksSaved = useStore((s) => s.blocks)
  const routineEdits = useStore((s) => s.routineEdits)
  const todos = useStore((s) => s.todos)
  const { health, error } = useHealth()
  const today = todayPerth()
  const blocks = blocksForDays(blocksSaved, addDays(today, -1), 3, routineEdits) // repeats expanded + routine
  const t = Date.now()
  const cur = currentBlock(blocks, t)
  const nxt = nextBlock(blocks.filter((b) => !(b.source === 'routine' && b.category === 'Rest')), t)
  const open = todos.filter((x) => !x.done).sort((a, b) => compareTodos(a, b, today))
  const list = [...open.filter((x) => x.due && x.due <= today), ...open.filter((x) => x.priority === 1 && !(x.due && x.due <= today))].slice(0, 5)
  // a total with a holding missing its price would look complete: show it only when every one has one
  const has = h.rows.length > 0 && h.totals.excluded.length === 0
  const missing = h.totals.excluded.length
  const usdValue = has && usd.data?.rate ? Math.round(h.totals.valueAud / usd.data.rate) : null
  const dayWord = (iso: string) => {
    const d = wall(iso).date
    return d === today ? '' : d === addDays(today, 1) ? 'tomorrow ' : `${new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Perth', weekday: 'short' }).format(new Date(iso))} `
  }

  return (
    <main className="flex min-h-dvh flex-col bg-night text-ink">
      <header className="flex items-center gap-2 border-b border-rule px-3.5 py-2.5">
        <svg width="16" height="16" viewBox="0 0 1024 1024" aria-hidden><circle cx="512" cy="512" r="232" fill="none" stroke="#12303d" strokeWidth="60" /><path d="M 676 348 A 232 232 0 1 0 744 512" fill="none" stroke="#1ccbe8" strokeWidth="110" strokeLinecap="round" /><circle cx="512" cy="512" r="80" fill="#1ccbe8" /></svg>
        <span className="text-[13px] font-semibold tracking-[-0.01em]">{APP_NAME}</span>
        <span className="num ml-auto text-[11px] text-faint">{new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Perth', hour: 'numeric', minute: '2-digit', hour12: true }).format(t).replace(' ', '').toLowerCase()} AWST</span>
      </header>

      <section aria-label="Portfolio" className="space-y-0.5 border-b border-rule px-3.5 py-3">
        <p className="m-0 text-[11px] text-faint">Portfolio today</p>
        {has ? (
          <>
            <p className="m-0 flex items-baseline gap-2.5">
              <span className="num text-[22px] font-medium">{money(h.totals.valueAud, 'AUD')}</span>
              <span className={`num text-[13px] ${tone(h.totals.dayPct)}`}>{h.totals.dayPct !== null && h.totals.dayPct !== 0 ? (h.totals.dayPct > 0 ? '▲ ' : '▼ ') : ''}{pct(h.totals.dayPct)}</span>
            </p>
            <p className="num m-0 text-[11px] text-faint">
              {usdValue !== null ? `${money(usdValue, 'USD')} · ` : '[NO DATA: no USD rate] · '}
              {h.fresh.stale && h.fresh.oldest ? <span className="text-warn">stale {asOfLabel(h.fresh.oldest)}</span> : h.fresh.oldest ? `${h.fresh.source}, ${asOfLabel(h.fresh.oldest)}` : 'waiting for prices'}
            </p>
          </>
        ) : (
          <p className="m-0 text-[12.5px] text-mute">{!h.lots.length ? 'No holdings yet. Add them in Settings → Holdings.' : missing && h.fresh.oldest ? `[NO DATA: ${missing} holding${missing === 1 ? '' : 's'} missing a price or rate]` : 'Waiting for prices…'}</p>
        )}
      </section>

      <section aria-label="Now and next" className="grid grid-cols-2 gap-3 border-b border-rule px-3.5 py-3">
        <div className="min-w-0">
          <p className="m-0 text-[11px] text-faint">Now</p>
          <p className="m-0 truncate text-[13.5px]">{cur ? cur.title : 'Free'}</p>
          {cur && <p className="num m-0 text-[11px] text-faint">until {hm12(wall(cur.end).hm)}</p>}
        </div>
        <div className="min-w-0">
          <p className="m-0 text-[11px] text-faint">Next</p>
          <p className="m-0 truncate text-[13.5px]">{nxt ? nxt.title : 'Nothing planned'}</p>
          {nxt && <p className="num m-0 text-[11px] text-faint">{dayWord(nxt.start)}{hm12(wall(nxt.start).hm)}</p>}
        </div>
      </section>

      <section aria-label="To-do" className="flex-1 space-y-1.5 border-b border-rule px-3.5 py-3">
        <p className="m-0 text-[11px] text-faint">To-do</p>
        {list.length ? list.map((x) => {
          const d = x.due ? dueInfo(x, today) : null
          return (
            <p key={x.id} className="m-0 flex items-baseline gap-2 text-[13px]">
              <span className="min-w-0 flex-1 truncate">{x.title}</span>
              {d && <span className={`num shrink-0 text-[11px] ${d.tone === 'overdue' ? 'text-down' : d.tone === 'today' ? 'text-arc-hot' : 'text-faint'}`}>{d.label}</span>}
            </p>
          )
        }) : <p className="m-0 text-[12.5px] text-faint">Nothing due today.</p>}
      </section>

      <section aria-label="Status of each part" className="grid grid-cols-4 gap-x-2 gap-y-1.5 px-3.5 py-2.5 text-[11px] text-mute">
        {health ? PARTS.map((p) => (
          <span key={p} title={`${PART_NAME[p]}: ${health[p].label}`} className="truncate">
            <span style={{ color: GLYPH[health[p].status].color }} aria-hidden>{GLYPH[health[p].status].g}</span> {SHORT[p] ?? PART_NAME[p]}
            <span className="sr-only">: {GLYPH[health[p].status].word}</span>
          </span>
        )) : <span className="col-span-4 text-faint">{error ?? 'Checking…'}</span>}
      </section>
      {/* a new window: in the Mac app this brings up the main Jarvis window instead of filling Glance */}
      <a href="#/" target="_blank" rel="noopener" className="border-t border-rule px-3.5 py-2 text-[12px] text-arc-hot hover:text-ink">Open {APP_NAME}</a>
      <p className="m-0 px-3.5 pb-2 text-[10px] text-faint">Research only. Not financial advice.</p>
    </main>
  )
}
