// News pages and home panels. Sections (phase 5): India, Australia, USA (first), China, World,
// Geopolitics, Economy & markets, My stocks. Finance news on the home screen follows the
// portfolio chart: click a line and it filters to that ticker.
import { motion } from 'motion/react'
import { lazy, Suspense, useId, useMemo, useState } from 'react'
import { useStore } from '../lib/store'
import type { Outlet, Story } from './core'
import { pickTicker, useNews, usePickedTicker } from './data'
import { pickPin, usePickedPin } from '../map/data'
import { openStory } from './StoryView'
import { ago, StoryCard, TOPIC_LABEL } from './ui'
import { IS_JARVIS } from '../edition'
import { showPending, useFreshWaiting } from './hold'
import { mixChina } from './china'

const InsiderList = lazy(() => import('../finance/InsiderTrades').then((m) => ({ default: m.InsiderList })))

export const SECTIONS = [
  { id: 'IN', label: 'India' },
  { id: 'AU', label: 'Australia' },
  { id: 'US', label: 'USA' },
  { id: 'CN', label: 'China' },
  { id: 'WORLD', label: 'World' },
  { id: 'geo', label: 'Geopolitics' },
  { id: 'economy', label: 'Economy & markets' },
  { id: 'mine', label: 'My stocks' },
] as const
export type SectionId = (typeof SECTIONS)[number]['id']

/** A section's stories in the order shown: China mixes its topics (china.ts), the rest keep the ranking. */
const ordered = (list: Story[], sec: SectionId, outlets: Map<string, Outlet>): Story[] =>
  sec === 'CN' ? mixChina(list, (s) => s.articles.every((a) => !!outlets.get(a.outlet)?.stateMedia)) : list
/** The region tabs on the home card (the full page also has Economy & markets and My stocks). */
const REGION_TABS = SECTIONS.filter((x) => x.id !== 'economy' && x.id !== 'mine')

export function inSection(s: Story, sec: SectionId, mine: Set<string>): boolean {
  if (sec === 'geo') return s.topic === 'conflict'
  if (sec === 'economy') return s.section === 'finance'
  if (sec === 'mine') return s.tickers.some((t) => mine.has(t.toUpperCase()))
  return s.regions.includes(sec)
}

function useMine(): Set<string> {
  const lots = useStore((s) => s.lots)
  const watch = useStore((s) => s.watch)
  return useMemo(() => new Set([...lots.map((l) => l.ticker.toUpperCase()), ...watch.filter((w) => w.ticker).map((w) => w.ticker!.toUpperCase())]), [lots, watch])
}

function Status({ offer = false }: { offer?: boolean }) {
  const { meta, source, error, stale, loading } = useNews()
  const ok = meta?.feeds.filter((f) => f.ok).length ?? 0
  const waiting = useFreshWaiting()
  return (
    <p className="m-0 text-[11px] text-faint">
      {meta ? `Updated ${ago(meta.built)} · ${ok}/${meta.feeds.length} feeds · ${source}` : loading ? 'Loading news…' : ''}
      {stale && <span className="text-warn"> · stale{error ? ` (${error})` : ''}</span>}
      {!meta && error && !loading && <span>[NO DATA: {error}]</span>}
      {offer && waiting > 0 && <> · <button className="text-arc-hot underline-offset-2 hover:underline" onClick={showPending}>show {waiting} new</button></>}
    </p>
  )
}

/** Fresh stories wait here while you read further down; tapping shows them from the top. */
function FreshPill() {
  const n = useFreshWaiting()
  if (!n) return null
  return (
    <div className="pointer-events-none sticky top-0 z-20 -mb-4 flex h-0 justify-center">
      <button className="btn btn-arc pointer-events-auto text-[13px]" onClick={() => { showPending(); document.querySelector('[data-page-scroll]')?.scrollTo({ top: 0 }) }}>
        ↑ {n} new {n === 1 ? 'story' : 'stories'}
      </button>
    </div>
  )
}

export function NewsPage({ initial = 'IN' }: { initial?: SectionId }) {
  const tabs = useId() // own sliding highlight per tab bar (home card and full page can both be open)
  const { stories, outlets, loading, error } = useNews()
  const mine = useMine()
  const [sec, setSec] = useState<SectionId>(initial)
  const [topic, setTopic] = useState<Story['topic'] | null>(null)
  const list = ordered(stories.filter((s) => inSection(s, sec, mine)), sec, outlets)
  const topics = [...new Set(list.map((s) => s.topic))].filter((t) => t !== 'other')
  const shown = topic ? list.filter((s) => s.topic === topic) : list
  const [lead, ...rest] = shown
  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-4">
      <FreshPill />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <nav className="scroll-quiet -mx-1 flex min-w-0 items-center gap-1 overflow-x-auto" role="tablist" aria-label="News section">
          {SECTIONS.map((x) => {
            const n = stories.filter((s) => inSection(s, x.id, mine)).length
            return (
              <button key={x.id} role="tab" aria-selected={sec === x.id} onClick={() => { setSec(x.id); setTopic(null) }}
                className={`relative isolate shrink-0 rounded-full px-3 py-1 text-[13px] pointer-coarse:py-2 ${sec === x.id ? 'text-ink' : 'text-mute hover:text-ink'}`}>
                {sec === x.id && <motion.span layoutId={`news-sec-${tabs}`} className="absolute inset-0 -z-10 rounded-full border border-arc/40 bg-arc/[0.1]" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
                {x.label} <span className="num text-[11px] text-faint">{n}</span>
              </button>
            )
          })}
        </nav>
        <div className="ml-auto"><Status /></div>
      </div>
      {topics.length > 1 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Topic">
          <button onClick={() => setTopic(null)} className={`rounded-full border px-2.5 py-0.5 text-[12px] ${!topic ? 'border-ink/40 text-ink' : 'border-rule text-mute hover:text-ink'}`}>All topics</button>
          {topics.map((t) => (
            <button key={t} onClick={() => setTopic(topic === t ? null : t)} className={`rounded-full border px-2.5 py-0.5 text-[12px] ${topic === t ? 'border-ink/40 text-ink' : 'border-rule text-mute hover:text-ink'}`}>{TOPIC_LABEL[t]}</button>
          ))}
        </div>
      )}
      {!lead ? (
        <p className="empty m-0 py-10 text-center">
          {!stories.length ? (loading ? 'Loading news…' : `No news yet: ${error ?? 'the news job has not run'}.`) : sec === 'mine' ? 'No news about your holdings or watchlist in the last two days.' : 'Nothing here in the last two days.'}
        </p>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <StoryCard story={lead} outlets={outlets} onOpen={openStory} lead />
            <div className="flex flex-col gap-4">{rest.slice(0, 2).map((s) => <StoryCard key={s.id} story={s} outlets={outlets} onOpen={openStory} />)}</div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{rest.slice(2, 60).map((s) => <StoryCard key={s.id} story={s} outlets={outlets} onOpen={openStory} />)}</div>
        </>
      )}
      <p className="m-0 border-t border-rule pt-2 text-[11px] text-faint">
        Outlets rated by Media Bias/Fact Check (checked 26 Nov 2026). Headlines and links only{IS_JARVIS ? '; summaries are written once a day and keep every claim attributed' : ''}. Research only. Not financial advice.
      </p>
    </div>
  )
}

/** Home: politics, war & world news. */
/** Stories placed within 600 km of a picked map pin (plain distance, no guessing). */
function nearPin(s: Story, p: { lon: number; lat: number }): boolean {
  if (!s.geo) return false
  const toR = Math.PI / 180
  const h = Math.sin(((s.geo.lat - p.lat) * toR) / 2) ** 2 + Math.cos(p.lat * toR) * Math.cos(s.geo.lat * toR) * Math.sin(((s.geo.lon - p.lon) * toR) / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h)) <= 600
}

export function WorldNewsPanel() {
  const tabs = useId() // own sliding highlight per tab bar (home card and full page can both be open)
  const { stories, outlets } = useNews()
  const [sec, setSec] = useState<SectionId>('IN')
  const mine = useMine()
  const pin = usePickedPin()
  const list = pin ? stories.filter((s) => nearPin(s, pin)).slice(0, 8) : ordered(stories.filter((s) => s.section === 'world' && inSection(s, sec, mine)), sec, outlets).slice(0, 8)
  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 pb-3">
      {pin && (
        <div className="flex items-center gap-2 pb-1 text-[12px] text-mute">
          Near the map pin <span className="rounded-full border border-arc/50 px-2 text-arc-hot">{pin.place || pin.title}</span>
          <button className="text-faint underline-offset-2 hover:text-ink hover:underline" onClick={() => pickPin(null)}>Show all</button>
        </div>
      )}
      {/* six tabs since China joined: a little less padding on phones so they still fit in one row (it scrolls if not) */}
      <div className={`flex items-center gap-1 overflow-x-auto [scrollbar-width:none] ${pin ? 'hidden' : ''}`} role="tablist" aria-label="Region">
        {REGION_TABS.map((x) => (
          <button key={x.id} role="tab" aria-selected={sec === x.id} onClick={() => setSec(x.id)}
            className={`relative isolate shrink-0 rounded-full px-1.5 py-0.5 text-[12px] sm:px-2 ${sec === x.id ? 'text-ink' : 'text-mute hover:text-ink'}`}>
            {sec === x.id && <motion.span layoutId={`news-region-${tabs}`} className="absolute inset-0 -z-10 rounded-full border border-arc/40 bg-arc/[0.1]" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
            {x.label}
          </button>
        ))}
      </div>
      <div data-news-list className="scroll-quiet min-h-0 flex-1 divide-y divide-rule/70 overflow-y-auto">
        {list.map((s) => <StoryCard key={s.id} story={s} outlets={outlets} onOpen={openStory} compact />)}
        {!list.length && <p className="empty m-0 py-4">{pin ? 'No stories placed near this pin in the last two days.' : 'Nothing in the last two days.'}</p>}
      </div>
      <div className="border-t border-rule/70 pt-1.5"><Status offer /></div>
    </div>
  )
}

/** Home: finance & economy news, filtered to holdings / watchlist / economy, and to the picked chart line. */
export function FinanceNewsPanel({ onStock }: { onStock?: () => void }) {
  const [view, setView] = useState<'news' | 'insiders'>('news')
  const tabs = useId()
  const { stories, outlets } = useNews()
  const mine = useMine()
  const picked = usePickedTicker()
  const list = useMemo(() => {
    const fin = stories.filter((s) => s.section === 'finance')
    if (picked) return fin.filter((s) => s.tickers.includes(picked))
    const ours = fin.filter((s) => s.tickers.some((t) => mine.has(t.toUpperCase())))
    const macro = fin.filter((s) => !ours.includes(s) && s.topic === 'economy')
    return [...ours, ...macro].slice(0, 10)
  }, [stories, mine, picked])
  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 pb-3">
      {onStock && (
        <div className="flex items-center gap-1 pb-1" role="tablist" aria-label="News or insider trades">
          {([['news', 'News'], ['insiders', 'Insider trades']] as const).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={view === id} onClick={() => setView(id)}
              className={`relative isolate shrink-0 rounded-full px-2 py-0.5 text-[12px] pointer-coarse:py-1.5 ${view === id ? 'text-ink' : 'text-mute hover:text-ink'}`}>
              {view === id && <motion.span layoutId={`fin-view-${tabs}`} className="absolute inset-0 -z-10 rounded-full border border-arc/40 bg-arc/[0.1]" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
              {label}
            </button>
          ))}
        </div>
      )}
      {picked && (
        <div className="flex items-center gap-2 pb-1 text-[12px] text-mute">
          Showing {view === 'news' ? 'news about' : 'insider trades in'} <span className="num rounded-full border border-arc/50 px-2 text-arc-hot">{picked.replace(/\.AX$/, '')}</span>
          <button className="text-faint underline-offset-2 hover:text-ink hover:underline" onClick={() => pickTicker(null)}>Show all</button>
        </div>
      )}
      {view === 'insiders' && onStock ? (
        <Suspense fallback={<p className="empty m-0 py-4">Loading insider trades…</p>}><InsiderList picked={picked} onOpen={onStock} /></Suspense>
      ) : (
        <>
          <div data-news-list className="scroll-quiet min-h-0 flex-1 divide-y divide-rule/70 overflow-y-auto">
            {list.map((s) => <StoryCard key={s.id} story={s} outlets={outlets} onOpen={openStory} compact />)}
            {!list.length && <p className="empty m-0 py-4">{picked ? `No news about ${picked} in the last two days.` : 'No finance news in the last two days.'}</p>}
          </div>
          <div className="flex items-baseline justify-between gap-2 border-t border-rule/70 pt-1.5">
            <Status offer />
            <span className="text-[10.5px] text-faint">Research only. Not financial advice.</span>
          </div>
        </>
      )}
    </div>
  )
}
