import { AnimatePresence, LayoutGroup, motion, MotionConfig, useDragControls, type PanInfo } from 'motion/react'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { NowStrip, TodayStrip } from './schedule/TodayStrip'
import { todayPerth } from './lib/dates'
import { topUpRoutine } from './lib/store'
const SchedulePage = lazy(() => import('./schedule/SchedulePage'))
import { Habits } from './habits/Habits'
import { clock12Perth, longDatePerth } from './lib/dates'
import { useStore } from './lib/store'
import { startSync, useSyncStatus } from './lib/sync'
import { apiBase } from './lib/api'
import { connectBrain } from './chat/store'
import { startReminderSync } from './lib/remindersync'
import { LinkThread } from './sections/Placeholders'
const MapPage = lazy(() => import('./map/MapPage'))
const Glance = lazy(() => import('./status/Glance'))
const WidgetWriter = lazy(() => import('./status/WidgetWriter'))
const MapPanel = lazy(() => import('./map/MapPanel').then((m) => ({ default: m.MapPanel })))
// Pages and chart/news panels load in their own chunks (the main bundle stays small)
const FinancePage = lazy(() => import('./finance/FinancePage'))
const PortfolioPanel = lazy(() => import('./finance/PortfolioPanel').then((m) => ({ default: m.PortfolioPanel })))
const NewsPage = lazy(() => import('./news/NewsPage').then((m) => ({ default: m.NewsPage })))
const FinanceNewsPanel = lazy(() => import('./news/NewsPage').then((m) => ({ default: m.FinanceNewsPanel })))
const WorldNewsPanel = lazy(() => import('./news/NewsPage').then((m) => ({ default: m.WorldNewsPanel })))
const StoryHost = lazy(() => import('./news/StoryView').then((m) => ({ default: m.StoryHost })))
const SettingsPage = lazy(() => import('./settings/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const ChatsPage = lazy(() => import('./chat/ChatsPage'))
const TodoPage = lazy(() => import('./todo/TodoPage').then((m) => ({ default: m.TodoPage })))
import { ErrorBoundary } from './ui/ErrorBoundary'
import { appEscAction, popupOpen } from './ui/popup'
import { openNewTask } from './todo/NewTask'
import { TodoSection } from './todo/TodoSection'
import { Close, Gear } from './ui/icons'
import { usePage, type PageId } from './ui/nav'
import { useHoldNews } from './news/hold'
import { CardScan, Panel, rise } from './ui/Panel'
import { Backdrop } from './ui/Backdrop'
import { riseGroup } from './ui/motion'
import { ToastHost } from './ui/Toast'
import { useMorphId, useReducedMotionSafe } from './ui/motion'
import { AskJarvis } from './ask/AskJarvis'
import { startDoor } from './chat/mac'
import { FEATURES, HEADER_NAME } from './edition'
import { Core } from './ui/Core'

const TITLES: Record<PageId, string> = {
  todo: 'To-do',
  portfolio: 'Portfolio today',
  finance: 'Finance & economy news',
  map: 'World map',
  world: 'Politics, war & world news',
  schedule: 'Schedule',
  settings: 'Settings',
  glance: 'Glance',
  chats: 'Chats',
}

const firstVisit = typeof sessionStorage !== 'undefined' && !sessionStorage.getItem('jarvis.seen')
const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

function useClock() {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 15000)
    return () => window.clearInterval(t)
  }, [])
  return clock12Perth()
}

function SyncDot() {
  const s = useSyncStatus()
  const pending = useStore((x) => x.rev !== x.syncedRev)
  const [color, text] =
    s.kind === 'synced' && !pending ? ['#2BB673', 'Synced']
    : s.kind === 'syncing' ? ['#67e8ff', 'Syncing']
    : s.kind === 'offline' ? ['#93adb8', 'Saved offline']
    : s.kind === 'error' ? ['#E5484D', 'Sync problem']
    : s.kind === 'off' ? ['#4d6a77', 'This device only']
    : ['#67e8ff', 'Saving']
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-mute" title={s.kind === 'error' ? s.message : text}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: color, boxShadow: `0 0 8px ${color}` }} />
      <span className="hidden sm:inline">{text}</span>
    </span>
  )
}

function TopBar() {
  const time = useClock()
  return (
    <header className="top-bar relative z-20 flex shrink-0 items-end gap-4 px-4 pt-[max(14px,env(safe-area-inset-top))] pb-3 lg:px-6">
      <motion.span
        aria-hidden
        className="absolute inset-x-0 top-0 h-px origin-left bg-gradient-to-r from-transparent via-arc to-transparent"
        initial={firstVisit ? { scaleX: 0, opacity: 0 } : false}
        animate={{ scaleX: 1, opacity: 0.55 }}
        transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      />
      <div className="min-w-0">
        <h1 className="hud m-0 flex items-center gap-2.5 text-[19px] leading-none tracking-[0.28em] text-ice [text-shadow:0_0_18px_rgb(28_203_232/0.45)]">
          <Core size={22} />
          {HEADER_NAME}
        </h1>
        <p className="readout m-0 mt-1.5 truncate">{longDatePerth()}</p>
      </div>
      <div className="ml-auto flex items-center gap-4">
        <SyncDot />
        <span className="display-num text-[17px] leading-none text-ink" aria-label={`Perth time ${time}`}>
          {time} <span className="readout ml-1 text-faint!">AWST</span>
        </span>
      </div>
    </header>
  )
}

/** Error boundary + lazy loading for one part of the app. */
function Part({ label, children, tall = false }: { label: string; children: ReactNode; tall?: boolean }) {
  return (
    <ErrorBoundary label={label} compact={!tall}>
      <Suspense fallback={<div className={`${tall ? 'h-[70vh]' : 'min-h-[120px] flex-1'} animate-pulse rounded-xl bg-white/[0.02]`} aria-label={`Loading ${label.toLowerCase()}`} />}>{children}</Suspense>
    </ErrorBoundary>
  )
}

function FullPage({ id, onClose, initialTask, onNewTask, onGo }: { id: PageId; onClose: () => void; initialTask: string | null; onNewTask: () => void; onGo: (p: PageId) => void }) {
  const onDragEnd = (_: unknown, info: PanInfo) => info.offset.x > 120 && onClose()
  // swipe-to-close starts only on the header, so charts, the calendar and the map can pan freely
  const drag = useDragControls()
  const m = useReducedMotionSafe()
  const morph = useMorphId()
  const morphs = !!morph('page')
  return (
    <motion.div className="fixed inset-0 z-40" initial={{ opacity: 1 }} exit={{ opacity: 1 }}>
      <motion.div
        className="scrim absolute inset-0"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
      />
      <motion.section
        layoutId={morph(`panel-${id}`)}
        {...(morphs ? {} : m.scrim)}
        role="dialog"
        aria-modal="true"
        aria-labelledby="page-title"
        className="sheet absolute inset-0 flex flex-col overflow-hidden border sm:inset-3 lg:inset-5"
        style={{ borderRadius: 14 }}
        transition={morphs ? { type: 'spring', stiffness: 260, damping: 32 } : undefined}
      >
        <span aria-hidden className="hud-sweep" />
        <header onPointerDown={(e) => coarse && drag.start(e)} style={{ touchAction: coarse ? 'pan-y' : undefined }} className="flex items-center gap-3 border-b border-rule px-5 pt-[max(14px,env(safe-area-inset-top))] pb-3.5 lg:px-8">
          <h2 id="page-title" className="hud m-0 min-w-0 whitespace-nowrap text-[19px] sm:text-[24px] leading-none tracking-[0.08em] text-arc-hot">
            <motion.span layoutId={morph(`title-${id}`)} className="inline-block">
              {TITLES[id]}
            </motion.span>
          </h2>
          <span className="ml-auto hidden text-[12px] text-faint sm:inline">Esc to close</span>
          <button className="btn btn-quiet btn-icon ml-auto sm:ml-2" onClick={onClose} aria-label="Close" autoFocus>
            <Close />
          </button>
        </header>
        <motion.div
          drag={coarse ? 'x' : false}
          dragControls={drag}
          dragListener={false}
          dragConstraints={{ left: 0, right: 0 }}
          dragElastic={{ left: 0, right: 0.5 }}
          onDragEnd={onDragEnd}
          data-page-scroll
          // the chats page scrolls inside its own columns and has its own box instead of the Ask bar
          className={id === 'chats' ? 'flex min-h-0 flex-1' : 'scroll-quiet min-h-0 flex-1 overflow-y-auto px-5 pt-6 pb-[var(--ask-space)] lg:px-8'}
          {...m.page}
        >
          {id === 'todo' && <Part label="To-do" tall><TodoPage initialTask={initialTask} onNewTask={onNewTask} /></Part>}
          {id === 'settings' && <Part label="Settings" tall><SettingsPage /></Part>}
          {id === 'portfolio' && <Part label="Your portfolio" tall><FinancePage onSettings={() => onGo('settings')} /></Part>}
          {id === 'finance' && <Part label="News" tall><NewsPage initial="economy" /></Part>}
          {id === 'map' && <Part label="World map" tall><MapPage /></Part>}
          {id === 'world' && <Part label="News" tall><NewsPage initial="IN" /></Part>}
          {id === 'schedule' && <Part label="Your schedule" tall><SchedulePage /></Part>}
          {id === 'chats' && <Part label="Your chats" tall><ChatsPage /></Part>}
        </motion.div>
      </motion.section>
    </motion.div>
  )
}

export default function App() {
  const [page, go] = usePage()
  useHoldNews(page)
  const [task, setTask] = useState<string | null>(null)
  const glow = useStore((s) => s.glow)
  const morph = useMorphId()
  const home = useRef<HTMLDivElement>(null)

  useEffect(() => {
    document.documentElement.dataset.glow = glow
  }, [glow])
  useEffect(() => startSync(), [])
  // Chats: the online AI answers on the website (phone or browser), the AI Assistant in the Mac app (below).
  useEffect(() => {
    if (!FEATURES.chat || apiBase()) return
    connectBrain((file, help) => import('./chat/phone').then((m) => m.phoneBrain(file, help)))
    return () => connectBrain(null)
  }, [])
  // Discord reminders and the routine are Sahaj's only (edition.ts)
  useEffect(() => (FEATURES.discord ? startReminderSync() : undefined), [])
  // the Mac app: is the AI Assistant there to answer chats?
  useEffect(() => (FEATURES.chat ? startDoor() : undefined), [])
  useEffect(() => { if (FEATURES.routine) topUpRoutine(todayPerth()) }, [])
  useEffect(() => {
    sessionStorage.setItem('jarvis.seen', '1')
  }, [])

  // q = quick add, Esc = close the open page
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
      if (e.key === 'Escape') {
        // a popup (New task, editor, story...) owns Esc while it is open
        const act = appEscAction({ typing, page, popup: popupOpen() })
        if (act === 'blur') el!.blur()
        else if (act === 'close-page') go(null)
      } else if (e.key === 'q' && !typing && !e.metaKey && !e.ctrlKey && page !== 'glance') {
        e.preventDefault()
        newTask()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [page, go])

  const open = (p: PageId) => {
    setTask(null)
    go(p)
  }
  // New task lives only on the home To-do rail: close any open page, then open it
  function newTask() {
    if (page) {
      go(null)
      window.setTimeout(openNewTask, 420)
    } else openNewTask()
  }
  const openTask = (id: string) => {
    setTask(id)
    go('todo')
  }

  // the Mac app's Glance window: the compact board only (no home screen behind it)
  if (page === 'glance')
    return (
      <ErrorBoundary label="Glance">
        <Suspense fallback={<div className="min-h-dvh bg-night" />}>
          <Glance />
        </Suspense>
      </ErrorBoundary>
    )

  return (
    <MotionConfig reducedMotion="user">
      <div className="relative isolate flex h-dvh flex-col overflow-clip">
        <Backdrop scroller={home} />
        <TopBar />
        <LayoutGroup>
          {/* below xl only this part scrolls, between two solid bars (index.css .top-bar, .ask) */}
          <div ref={home} data-home-scroll className="scroll-quiet relative z-10 min-h-0 flex-1 overflow-x-clip overflow-y-auto xl:contents">
          <motion.main
            initial={firstVisit ? 'hidden' : false}
            animate="show"
            variants={riseGroup}
            className="relative z-10 grid min-h-0 flex-1 grid-cols-1 gap-4 px-4 pt-3 pb-[var(--ask-space)] xl:pt-0 md:grid-cols-2 lg:px-6 xl:grid-cols-[minmax(0,18fr)_minmax(0,32fr)_minmax(0,32fr)_minmax(0,18fr)] xl:gap-5"
            inert={page ? true : undefined}
            aria-hidden={page ? true : undefined}
          >
            {/* Left rail: to-do, habits, settings (bottom-left, as sketched) */}
            <motion.div variants={rise} className="order-1 flex min-h-0 flex-col gap-3 md:col-span-2 xl:col-span-1">
              <TodoSection onOpen={open} openTask={openTask} />
              {/* habits give way first: the to-do list keeps its minimum, an open habit scrolls here */}
              <div className="card flex min-h-0 flex-col px-4 pt-2.5 pb-2">
                <CardScan id="habits" />
                <Habits />
                <motion.button
                  layoutId={morph('panel-settings')}
                  onClick={() => open('settings')}
                  className="group -mx-2 mt-1 flex min-h-8 shrink-0 items-center gap-2 self-start rounded-md px-2 text-[13px] text-mute transition-colors hover:bg-arc/[0.07] hover:text-arc-hot"
                >
                  <Gear className="transition-transform duration-500 group-hover:rotate-90" />
                  <motion.span layoutId={morph('title-settings')} className="inline-block">Settings</motion.span>
                </motion.button>
              </div>
            </motion.div>

            {/* Middle-left: portfolio over finance news (linked) */}
            <div className="order-2 flex min-h-0 flex-col gap-3">
              <Panel id="portfolio" title="Portfolio today" onOpen={open} className="min-h-[260px] xl:min-h-0 xl:flex-[0_0_max(42%,290px)]">
                <Part label="Portfolio"><PortfolioPanel onOpen={() => open('portfolio')} covered={!!page} /></Part>
              </Panel>
              <LinkThread label="linked to the chart" />
              <Panel id="finance" title="Finance & economy news" onOpen={open} className="min-h-[300px] xl:min-h-0 xl:flex-1">
                <Part label="Finance news"><FinanceNewsPanel onStock={() => open('portfolio')} /></Part>
              </Panel>
            </div>

            {/* Middle-right: map over world news (linked) */}
            <div className="order-3 flex min-h-0 flex-col gap-3">
              <Panel id="map" title="World map" onOpen={open} className="min-h-[260px] xl:min-h-0 xl:flex-[0_0_max(42%,290px)]">
                <Part label="World map"><MapPanel onOpen={() => open('map')} /></Part>
              </Panel>
              <LinkThread label="linked to the map" />
              <Panel id="world" title="Politics, war & world news" onOpen={open} className="min-h-[300px] xl:min-h-0 xl:flex-1">
                <Part label="World news"><WorldNewsPanel /></Part>
              </Panel>
            </div>

            {/* Right rail: schedule. On phone/tablet it leads the page as the Now strip. */}
            <motion.div variants={rise} className="order-0 flex min-h-0 flex-col md:col-span-2 xl:order-4 xl:col-span-1">
              <Panel id="schedule" title="Schedule" onOpen={open} variant="rail" className="min-h-0 flex-1" aside={<span className="text-[12px] text-faint">Today</span>}>
                <div className="hidden min-h-0 flex-1 flex-col xl:flex">
                  <TodayStrip />
                </div>
                <div className="xl:hidden">
                  <NowStrip />
                </div>
              </Panel>
            </motion.div>
          </motion.main>
          </div>

          <AnimatePresence>
            {page && <FullPage key={page} id={page} onClose={() => go(null)} onNewTask={newTask} onGo={go} initialTask={page === 'todo' ? task : null} />}
          </AnimatePresence>
        </LayoutGroup>
        {FEATURES.ask ? <AskJarvis hidden={page === 'chats'} onChats={() => open('chats')} /> : <div aria-hidden className="edge-strip" />}
        <ErrorBoundary label="Story" compact><Suspense fallback={null}><StoryHost /></Suspense></ErrorBoundary>
        {/* keeps widget.json fresh for the phone widget and the Mac menu bar (only when connected) */}
        {FEATURES.widget && <ErrorBoundary label="Widget" compact><Suspense fallback={null}><WidgetWriter /></Suspense></ErrorBoundary>}
        <ToastHost />
      </div>
    </MotionConfig>
  )
}
