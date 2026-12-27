import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState } from 'react'
import { placeName, recentChats, whenPerth } from '../chat/core'
import { AttachPreview, useAttachments } from '../chat/Attachments'
import { ASK_EVENT, BAR, moveStaged } from '../chat/staged'
import { drafts, getChats, LIST, NEW, openInTab, quickSend, setQuick, useChats } from '../chat/store'
import { FEATURES } from '../edition'
import { addRequest, markAnswersSeen, useStore, type Req } from '../lib/store'
import { getToken, useSyncStatus } from '../lib/sync'
import { Core, setCoreTyping } from '../ui/Core'
import { Close } from '../ui/icons'
import { useReducedMotionSafe } from '../ui/motion'
import { usePopupOpen } from '../ui/popup'
import { toast } from '../ui/Toast'
import { QuickChat } from './QuickChat'

/**
 * iPhone: the keyboard shrinks only the visual viewport, so a fixed bottom bar ends up behind it.
 * Measure the keyboard and lift the bubble by that much (reports/iPhone PWA bubble and keyboard.md).
 */
function useKeyboardLift() {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    let raf = 0
    const measure = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
        const open = kb > 80 // smaller values are toolbar/rounding noise
        document.documentElement.style.setProperty('--kb', `${open ? kb : 0}px`)
        document.documentElement.toggleAttribute('data-kb', open)
      })
    }
    // iOS 26 can leave the viewport short after the keyboard closes: measure again shortly after blur
    const late = () => window.setTimeout(measure, 150)
    vv.addEventListener('resize', measure)
    vv.addEventListener('scroll', measure)
    window.addEventListener('focusout', late)
    measure()
    return () => {
      cancelAnimationFrame(raf)
      vv.removeEventListener('resize', measure)
      vv.removeEventListener('scroll', measure)
      window.removeEventListener('focusout', late)
    }
  }, [])
}

const when = (iso: string) =>
  new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Perth', weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso))

function RequestRow({ r, fresh }: { r: Req; fresh: boolean }) {
  return (
    <li className={`list-none rounded-lg px-3 py-2.5 ${fresh ? 'needs' : ''}`}>
      <p className="m-0 text-[14px] leading-snug text-ink">
        {fresh && <span className="sr-only">New answer: </span>}
        {r.text}
      </p>
      {r.status === 'done' ? (
        <p className="m-0 mt-1 text-[13px] leading-snug text-mute">
          <span className="text-up">Done</span>
          {r.result ? `: ${r.result}` : ''}
        </p>
      ) : (
        <p className="m-0 mt-1 text-[12.5px] text-faint">{r.synced ? 'Waiting for Jarvis' : 'Saved on this device, not sent yet'}</p>
      )}
      <p className="num m-0 mt-1 text-[11px] text-faint">
        {r.device}, {when(r.created)}
      </p>
    </li>
  )
}

/** The last few chats, to pick one up in the panel. */
function RecentChats() {
  const index = useChats((c) => c.index)
  const chats = recentChats(index, 4)
  if (!chats.length) return null
  return (
    <>
      <h3 className="m-0 px-3 pt-1 pb-0.5 text-[12px] font-medium text-mute">Recent chats</h3>
      <ul className="m-0 mb-2 p-0">
        {chats.map((c) => (
          <li key={c.id} className="list-none">
            <button onClick={() => setQuick(c.id)} className="flex min-h-9 w-full items-baseline gap-2 rounded-lg px-3 py-1.5 text-left transition-colors hover:bg-white/[0.05] pointer-coarse:min-h-11">
              <span className="min-w-0 flex-1 truncate text-[14px] text-ink">{c.title}</span>
              <span className="max-w-[35%] shrink-0 truncate text-[11px] text-faint">{placeName(index, c.project)}</span>
              <span className="num shrink-0 text-[11px] text-faint">{whenPerth(c.last)}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

/** The Ask Jarvis bubble: at the bottom of every screen, on the Mac and the phone, except the Chats page (`hidden`:
 *  that page has its own box; the bar keeps its text and still measures the phone keyboard for it).
 *  What you send shows in a quick chat above it (QuickChat.tsx). */
export function AskJarvis({ hidden, onChats }: { hidden: boolean; onChats: () => void }) {
  useKeyboardLift()
  const m = useReducedMotionSafe()
  const requests = useStore((s) => s.requests)
  const seen = useStore((s) => s.seen)
  const sync = useSyncStatus()
  const [text, setText] = useState('')
  // the panel: closed, the list of recent chats and requests, or one quick chat (chat/store.ts)
  const quick = useChats((c) => c.quick)
  const open = quick !== null
  const list = quick === LIST
  const chat = list ? null : quick
  const busy = useChats((c) => !!chat && c.answering.includes(chat))
  // "Ask about this" and $CODEs: what will go with the question, shown above the box
  const attach = useAttachments(BAR, text)
  const [focus, setFocus] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)

  // the core spins up while there is text in the bar
  const typing = text.trim().length > 0
  useEffect(() => setCoreTyping(typing), [typing])
  useEffect(() => () => setCoreTyping(false), [])

  const waiting = requests.filter((r) => r.status === 'pending').length
  const answers = requests.filter((r) => r.status === 'done' && !seen.includes(r.id)).length
  const recent = [...requests].reverse().slice(0, 30)

  useEffect(() => {
    if (hidden) setQuick(null)
  }, [hidden])

  // "/" focuses the bubble from anywhere (not while typing elsewhere)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
      if (e.key === '/' && input.current && !typing && !e.metaKey && !e.ctrlKey) {
        e.preventDefault()
        input.current?.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    // after the tap that asked has finished: on a phone the keyboard only comes up with a tap on the box itself
    const focusBox = () => window.setTimeout(() => input.current?.focus(), 50)
    window.addEventListener(ASK_EVENT, focusBox)
    return () => window.removeEventListener(ASK_EVENT, focusBox)
  }, [])

  usePopupOpen(open)
  useEffect(() => {
    if (list) markAnswersSeen()
  }, [list, requests.length])
  // close the panel on outside click / Esc: the chat in it is already saved
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setQuick(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setQuick(null)
      }
    }
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const openChats = () => {
    const shown = quick && quick !== LIST ? quick : null
    if (openInTab(text)) setText('')
    else if (!shown && attach.list.length) {
      // no chat on the panel: the words and what is attached go to the page's box
      const { place, chat: open } = getChats().view
      const key = open && open !== NEW ? open : place
      if (text.trim()) drafts.set(key, [drafts.get(key), text].filter(Boolean).join(' '))
      setText('')
    }
    if (attach.list.length) {
      const { view } = getChats()
      moveStaged(BAR, shown ?? (view.chat && view.chat !== NEW ? view.chat : view.place))
    }
    onChats()
  }

  const send = () => {
    if (FEATURES.chat) {
      // nothing saved (still answering), so the text stays in the bar
      if (attach.busy) return // what goes with it must be shown first
      if (quickSend(text, attach.list)) {
        setText('')
        attach.sent()
      }
      return
    }
    const r = addRequest(text)
    if (!r) return
    setText('')
    if (!getToken()) toast('Saved on this device. Turn on sync in Settings → Sync so Jarvis can see it.')
    else if (!navigator.onLine) toast('Saved offline. It goes to Jarvis when you’re back online.')
    else toast('Saved for Jarvis. On the Mac, say “Jarvis, check my requests”.')
  }

  if (hidden) return null
  return (
    <div
      ref={root}
      className="ask pointer-events-none fixed inset-x-0 z-[45] flex justify-center px-3"
    >
      <div className="pointer-events-auto relative w-full max-w-[560px]">
        <AnimatePresence>
          {open && (
            <motion.section
              key="panel"
              id="ask-panel"
              aria-label={chat ? 'Quick chat' : 'Recent chats and requests'}
              {...m.popup}
              className="ask-panel sheet absolute inset-x-0 bottom-full mb-2 flex origin-bottom flex-col overflow-hidden rounded-2xl border bg-sheet/95 backdrop-blur-md max-md:bg-sheet max-md:backdrop-blur-none"
            >
              {chat ? (
                <QuickChat id={chat} onClose={() => setQuick(null)} onOpenTab={openChats} />
              ) : (
                <>
                  <header className="flex items-center gap-2 border-b border-rule px-4 py-2.5">
                    <h2 className="m-0 text-[14px] font-medium">Your requests</h2>
                    <span className="text-[12px] text-faint">
                      {waiting ? `${waiting} waiting` : 'none waiting'}
                    </span>
                    <button className="btn btn-quiet btn-icon -my-1.5 ml-auto -mr-2" aria-label="Close requests" onClick={() => setQuick(null)}>
                      <Close className="h-3.5 w-3.5" />
                    </button>
                  </header>
                  <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
                    <ul className="m-0 space-y-1 p-0">
                      {recent.map((r) => (
                        <RequestRow key={r.id} r={r} fresh={r.status === 'done' && !seen.includes(r.id)} />
                      ))}
                      {!recent.length && (
                        <li className="empty list-none px-3 py-4">
                          Nothing asked yet. Type below, e.g. “add back up photos to AI”. Jarvis picks it up when you say “check my requests” on the Mac.
                        </li>
                      )}
                    </ul>
                  </div>
                  {FEATURES.chat && (
                    <div className="scroll-quiet max-h-[45%] shrink-0 overflow-y-auto border-t border-rule px-2 pt-1.5">
                      <RecentChats />
                    </div>
                  )}
                  {sync.kind === 'off' && (
                    <p className="m-0 border-t border-rule px-4 py-2.5 text-[12px] text-faint">
                      Sync is off, so requests stay on this device. Turn it on in Settings → Sync.
                    </p>
                  )}
                </>
              )}
            </motion.section>
          )}
        </AnimatePresence>

        {FEATURES.chat && <AttachPreview list={attach.list} over={attach.over} busy={attach.busy} onRemove={attach.remove} className="mb-2" />}

        <form
          aria-label="Ask Jarvis"
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
          className={`ask-pill flex items-center gap-1.5 rounded-[22px] border bg-[#08111a]/92 py-1.5 pr-1.5 pl-2 max-md:bg-[#08111a] shadow-[0_14px_40px_rgb(0_0_0/0.5)] backdrop-blur-md transition-[border-color,box-shadow] duration-200 max-md:backdrop-blur-none ${
            focus ? 'border-arc/60 shadow-[0_0_0_3px_rgb(28_203_232/0.14),0_14px_40px_rgb(0_0_0/0.5)]' : 'border-rule-2'
          }`}
        >
          {/* The living core: spins up while you type and after you send, flashes when an answer arrives */}
          <Core size={28} className="ml-0.5" />
          <label htmlFor="ask-input" className="sr-only">
            Ask Jarvis
          </label>
          <input
            ref={input}
            id="ask-input"
            name="ask"
            autoComplete="off"
            enterKeyHint="send"
            maxLength={2000}
            placeholder={chat ? 'Reply…' : 'Ask Jarvis…'}
            aria-keyshortcuts="/"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => setFocus(true)}
            onBlur={() => setFocus(false)}
            onKeyDown={(e) => e.key === 'Escape' && (e.currentTarget.blur(), e.stopPropagation())}
            className="min-w-0 flex-1 bg-transparent px-1.5 py-1.5 text-[max(16px,1rem)] text-ink outline-none placeholder:text-faint"
          />
          {!focus && !text && (
            <kbd className="num mr-1 hidden rounded border border-rule px-1.5 text-[10.5px] text-faint lg:inline" aria-hidden>
              /
            </kbd>
          )}
          <button
            type="button"
            onClick={() => setQuick(list ? null : LIST)}
            aria-expanded={list}
            aria-controls="ask-panel"
            aria-label={`Recent chats and requests: ${waiting} waiting${answers ? `, ${answers} new answer${answers === 1 ? '' : 's'}` : ''}`}
            className="relative grid h-9 min-w-9 place-items-center rounded-full px-2 text-mute transition-colors hover:bg-white/[0.06] hover:text-ink pointer-coarse:h-11 pointer-coarse:min-w-11"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
              <path d="M3 4.5h10M3 8h10M3 11.5h6" />
            </svg>
            {(waiting > 0 || answers > 0) && (
              <span
                className={`num absolute -top-0.5 -right-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10.5px] font-medium ${
                  answers ? 'bg-arc text-[#021016] shadow-[0_0_10px_rgb(28_203_232/0.7)]' : 'bg-navy text-ink ring-1 ring-rule-2'
                }`}
              >
                {answers || waiting}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={openChats}
            aria-label="Open chats"
            title="Open chats"
            className="grid h-9 min-w-9 place-items-center rounded-full text-mute transition-colors hover:bg-white/[0.06] hover:text-ink pointer-coarse:h-11 pointer-coarse:min-w-11"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M2.5 3.5h11v7.5H7.5L4.5 13.5V11h-2z" />
            </svg>
          </button>
          <button
            type="submit"
            disabled={!text.trim() || busy || attach.busy}
            aria-label="Send to Jarvis"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-arc text-[#021016] transition-[opacity,background-color] hover:bg-arc-hot disabled:opacity-30 pointer-coarse:h-11 pointer-coarse:w-11"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" />
            </svg>
          </button>
        </form>
      </div>
    </div>
  )
}
