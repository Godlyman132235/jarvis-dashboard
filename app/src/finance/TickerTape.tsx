// Stock ticker across the top of the Portfolio page and the home Portfolio card: the benchmarks and every
// holding with today's change, moving right to left in an endless loop like an exchange's board.
// The track is two identical halves moved by -50% and repeated (a Web Animation on transform only, so
// the graphics chip runs it). It holds still under the pointer or a finger, while a key has focus in it,
// with its Pause button, and while nobody can see it (window hidden, or a page on top). Like all ambient motion it keeps going
// when another window or screen is in use: it is there to be glanced at (Sahaj, 16 Dec 2026). Reduce motion: a row to swipe.
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useQuote } from '../lib/live'
import { asOfLabel } from '../lib/market'
import { useStore } from '../lib/store'
import { Pause, Play } from '../ui/icons'
import { useIdle } from '../ui/idle'
import { usePageVisible, useReduceMotionLive } from '../ui/motion'
import { extendedFor, extendedQuote, lineMarket, session, type Session } from './session'
import { LOOP_MS, loopRate, repeats, resumeAt, tapeItems, tapeStatus, type TapeItem } from './tape'
import { DelayedPill, ExtPrice, LivePrice, Move, NoData, StalePill } from './ui'

const PKEY = 'jarvis.tape.paused'
const wasPaused = () => {
  try { return localStorage.getItem(PKEY) === '1' } catch { return false }
}
// one Pause for both places (home card and Portfolio page), remembered on this device
let pausedNow = wasPaused()
const pauseSubs = new Set<() => void>()
const subscribePause = (l: () => void) => {
  pauseSubs.add(l)
  return () => void pauseSubs.delete(l)
}
function setPaused(v: boolean) {
  pausedNow = v
  try { localStorage.setItem(PKEY, v ? '1' : '0') } catch { /* storage full: this visit only */ }
  pauseSubs.forEach((l) => l())
}

const Item = memo(function Item({ item, state, copy, onOpen }: { item: TapeItem; state: Session | null; copy: boolean; onOpen: (s: string) => void }) {
  const { quote, error } = useQuote(item.symbol)
  const status = quote && tapeStatus(quote, state ? state.open : null)
  const ext = status === 'closed' ? extendedFor(item.symbol) : null // a US share trading outside the main session
  return (
    <li className="flex shrink-0 items-center border-r border-rule">
      <button
        onClick={() => onOpen(item.symbol)}
        tabIndex={copy ? -1 : undefined}
        className="flex h-9 items-center gap-2 px-4 pointer-fine:group-data-slim/tape:h-7 group-data-slim/tape:px-3 whitespace-nowrap hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-arc pointer-coarse:h-11"
        title={quote ? `${quote.name ?? item.label} · ${quote.source}, ${asOfLabel(quote.asOf)}${state ? ` · ${state.text}` : ''}` : error ?? 'loading'}
      >
        <span className="text-[12px] font-semibold text-ink">{item.label}</span>
        {quote ? (
          <>
            <LivePrice q={quote} ccy={item.money ? quote.currency : null} className="text-[12.5px] text-mute" />
            {quote.changePct === null ? <NoData reason="no previous close" /> : <Move value={quote.changePct} className="text-[12.5px]" />}
            {status === 'stale' && <StalePill at={quote.asOf} />}
            {status === 'closed' && (ext && extendedQuote(quote) ? <ExtPrice q={quote} className="text-[12px]" />
              : <span className="text-[10.5px] text-faint">{ext ? `no ${ext} price` : 'closed'}</span>)}
            {status === 'delayed' && <DelayedPill />}
          </>
        ) : error ? (
          <NoData reason={error} />
        ) : (
          <span className="ghost inline-block h-3 w-24" />
        )}
      </button>
    </li>
  )
})

/** `covered`: a full page is open on top of this one, so there is nobody to move for. `slim`: a shorter row for the home card (phones keep the 44px tap height). */
export function TickerTape({ onOpen, covered = false, slim = false, className = '' }: { onOpen: (s: string) => void; covered?: boolean; slim?: boolean; className?: string }) {
  const lots = useStore((s) => s.lots)
  const items = useMemo(() => tapeItems(lots), [lots])
  const still = useReduceMotionLive()
  const visible = usePageVisible()
  const idle = useIdle() // two minutes untouched: the tape holds still too, and rolls on at the next movement
  const paused = useSyncExternalStore(subscribePause, () => pausedNow, () => false)
  const [held, setHeld] = useState(false) // under the pointer or a finger
  const [focused, setFocused] = useState(false) // reached with the keyboard
  const [reps, setReps] = useState(1)
  const box = useRef<HTMLDivElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const anim = useRef<Animation | null>(null)
  const running = visible && !idle && !covered && !paused && !held && !focused

  // leaving for another window or screen: the pointer is gone too, even if its last move was over the tape
  useEffect(() => {
    const gone = () => setHeld(false)
    window.addEventListener('blur', gone)
    return () => window.removeEventListener('blur', gone)
  }, [])

  // open or closed, looked at again every minute
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000))
  useEffect(() => {
    const t = window.setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 60_000)
    return () => window.clearInterval(t)
  }, [])
  const markets = useMemo(() => ({ ASX: session('ASX', minute * 60_000), US: session('US', minute * 60_000) }), [minute])

  // the loop itself; made before the size effect below, which sets its speed
  useLayoutEffect(() => {
    const el = track.current
    if (still || !el) return
    const a = el.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(-50%)' }], { duration: LOOP_MS, iterations: Infinity })
    a.pause()
    anim.current = a
    return () => { a.cancel(); anim.current = null }
  }, [still])

  // enough copies to fill the width, and the same speed whatever the length
  useLayoutEffect(() => {
    const b = box.current
    const group = track.current?.firstElementChild
    if (still || !b || !group) return
    const size = () => {
      const w = group.getBoundingClientRect().width
      const n = repeats(b.clientWidth, w)
      setReps(n)
      anim.current?.updatePlaybackRate(loopRate(w * n))
    }
    size()
    const ro = new ResizeObserver(size)
    ro.observe(b)
    ro.observe(group)
    return () => ro.disconnect()
  }, [still])

  useEffect(() => {
    const a = anim.current
    const b = box.current
    if (!a || !b) return
    if (!running) return a.pause()
    // carry on from what is on screen, also after a swipe while paused
    if (b.scrollLeft && track.current) {
      a.currentTime = resumeAt(Number(a.currentTime ?? 0), b.scrollLeft, track.current.offsetWidth / 2)
      b.scrollLeft = 0
    }
    a.play()
  }, [running, still])

  // Tab reaches the first copy only: show it from the start, scrolled to the item in focus
  const onFocus = (e: React.FocusEvent<HTMLElement>) => {
    const b = box.current
    const li = e.target.closest('li')
    if (!b || !li || still || !e.target.matches(':focus-visible')) return
    setFocused(true)
    anim.current?.pause()
    if (anim.current) anim.current.currentTime = 0
    b.scrollLeft = li.offsetLeft
  }

  const copies = still ? 1 : reps * 2
  return (
    <section aria-label="Stock ticker: today's change" data-slim={slim || undefined} className={`group/tape flex min-w-0 shrink-0 overflow-hidden rounded-[10px] border border-rule bg-[#08111a] ${className}`}>
      <div className="relative flex min-w-0 flex-1">
        <div
          ref={box}
          onPointerEnter={() => setHeld(true)}
          onPointerLeave={() => setHeld(false)}
          onPointerCancel={() => setHeld(false)}
          onFocus={onFocus}
          onBlur={() => setFocused(false)}
          className={`scroll-quiet min-w-0 flex-1 ${still || paused ? 'overflow-x-auto' : 'overflow-x-hidden'}`}
        >
          <div ref={track} className="relative flex w-max">
            {Array.from({ length: copies }, (_, c) => (
              <ul key={c} aria-hidden={c > 0 || undefined} className="m-0 flex shrink-0 list-none p-0">
                {items.map((item) => {
                  const m = lineMarket(item.symbol)
                  return <Item key={item.symbol} item={item} state={m && markets[m]} copy={c > 0} onOpen={onOpen} />
                })}
              </ul>
            ))}
          </div>
        </div>
        {/* a number slides out softly at each end instead of being sliced in half */}
        <span aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-[#08111a] to-transparent" />
        <span aria-hidden className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-[#08111a] to-transparent" />
      </div>
      {!still && (
        <button onClick={() => setPaused(!paused)} aria-label={paused ? 'Play the stock ticker' : 'Pause the stock ticker'} title={paused ? 'Play' : 'Pause'}
          className="touch-44 grid w-9 shrink-0 place-items-center border-l border-rule text-mute hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-arc">
          {paused ? <Play width={14} height={14} /> : <Pause width={14} height={14} />}
        </button>
      )}
    </section>
  )
}
