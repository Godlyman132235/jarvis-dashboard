// What the Chats page and the bar's quick chat both use: fetching an opened chat, what stands under the
// last message, and the "move to" list.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { useStore } from '../lib/store'
import { getToken, syncChat, useSyncStatus } from '../lib/sync'
import { isOnline, QUICK, QUICK_NAME, projectOf, type ChatIndex, type ChatMeta } from './core'
import { Formatted } from './format'
import { CLOSED, OTHER_VERSION, tryAgain } from './mac'
import { Sources } from './MessageView'
import { Proposals } from './ProposalCard'
import { isUnsaved, macRequestId, MAX_MAC, payForAnswer, sendToMac, stopAnswer, useChats, useHasBrain } from './store'

export type Load = 'ok' | 'loading' | 'offline' | 'sync-off' | 'missing' | { error: string }

/** Fetches the chat when it is opened (and once more when the connection comes back). What is on this device shows at once. */
export function useLoadChat(id: string | null): Load {
  const here = useChats((c) => !!(id && c.files[id]))
  const [state, setState] = useState<{ id: string | null; load: Load }>({ id: null, load: 'loading' })
  useEffect(() => {
    if (!id) return
    let gone = false
    const put = (load: Load) => !gone && setState({ id, load })
    const run = () => {
      if (!getToken()) return put('sync-off')
      if (!navigator.onLine) return put('offline')
      put('loading')
      syncChat(id).then(put, (e: Error) => put(navigator.onLine ? { error: e.message } : 'offline'))
    }
    run()
    window.addEventListener('online', run)
    return () => {
      gone = true
      window.removeEventListener('online', run)
    }
  }, [id])
  return here || !id ? 'ok' : state.id === id ? state.load : 'loading'
}

export const Middle = ({ children }: { children: ReactNode }) => (
  <div className="flex h-full flex-col items-center justify-center px-6 py-8 text-center">{children}</div>
)

export function LoadNote({ load }: { load: Load }) {
  const text =
    load === 'loading' ? 'Opening the chat…'
    : load === 'offline' ? 'This chat hasn’t been opened on this device yet. It opens when you’re back online.'
    : load === 'sync-off' ? 'This chat isn’t on this device. Turn on sync in Settings → Sync to open it.'
    : typeof load === 'object' ? load.error
    : 'The messages haven’t arrived yet. They are still on the device this chat was written on, and come over once it is online.'
  return <p role="status" className={`empty m-0 max-w-[48ch] ${typeof load === 'object' ? 'text-warn!' : ''}`}>{text}</p>
}

/** Keeps the newest words in view: jumps down for a new message or chat, and follows a growing answer unless he scrolled up. */
export function useStickToEnd(id: string | null, count: number) {
  const ref = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const answering = useChats((c) => !!id && c.answering.includes(id))
  const live = useChats((c) => (id ? c.live[id] : undefined))
  useLayoutEffect(() => {
    follow.current = true
    if (ref.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [id, count, answering])
  useLayoutEffect(() => {
    // `follow` and not a look at the height now: a whole paragraph may just have come in
    if (ref.current && live && follow.current) ref.current.scrollTop = ref.current.scrollHeight
  }, [live])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onScroll = () => void (follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [id])
  return ref
}

/** Rounded up, because it is shown as the most it can cost. */
function usd(x: number): string {
  const places = x < 0.01 ? 3 : 2
  const step = 10 ** places
  return `US$${(Math.ceil(x * step - 1e-9) / step).toFixed(places)}`
}

function MacButton({ id }: { id: string }) {
  const tooLong = useChats((c) => (c.files[id]?.file.messages.findLast((m) => m.role === 'user')?.text.length ?? 0) > MAX_MAC)
  if (tooLong) return <span className="text-[12px] text-faint">Too long to send to your Mac ({MAX_MAC.toLocaleString('en-AU')} characters at most).</span>
  return <button type="button" className="btn text-[13px]" onClick={() => sendToMac(id)}>Send to my Mac</button>
}

/** On the Mac, when the assistant can't be reached: how to open it. Null while it answers, and on other devices. */
export function useDoorNote(): string | null {
  const door = useChats((c) => c.door)
  return door === 'closed' ? CLOSED : door === 'version' ? OTHER_VERSION : null
}

/** In the Mac app: looks for the AI Assistant, then asks the question again. */
function TryAgain({ id }: { id: string }) {
  const [busy, setBusy] = useState(false)
  return (
    <button type="button" className="btn text-[13px]" disabled={busy} onClick={() => { setBusy(true); void tryAgain(id).finally(() => setBusy(false)) }}>
      {busy ? 'Looking…' : 'Try again'}
    </button>
  )
}

/** Under the last message: the answer being written, why there is none and what can be done, or a way to ask the Mac. */
export function ChatStatus({ id, className = '' }: { id: string; className?: string }) {
  const answering = useChats((c) => c.answering.includes(id))
  const live = useChats((c) => c.live[id])
  const stopped = useChats((c) => c.stopped[id])
  const waiting = useChats((c) => isUnsaved(c.files[id]))
  const last = useChats((c) => c.files[id]?.file.messages.at(-1))
  const question = useChats((c) => c.files[id]?.file.messages.findLast((m) => m.role === 'user')?.id)
  const onMac = useStore((s) => (question ? s.requests.find((r) => r.id === macRequestId(question)) : undefined))
  const brain = useHasBrain()
  const mac = useChats((c) => c.door !== 'none')
  const door = useDoorNote()
  const sync = useSyncStatus()
  if (answering)
    return (
      <div className={className}>
        {live?.text && <div className="mb-2 text-ink wrap-anywhere"><Formatted text={live.text} /></div>}
        {live?.sources && <Sources sources={live.sources} />}
        {live && <Proposals answer={live.id} />}
        <div className={mac ? 'mt-3 flex items-center gap-3' : ''}>
          <p role="status" className="m-0 text-[13px] text-mute">{live?.doing ?? 'Answering…'}</p>
          {mac && <button type="button" className="btn text-[13px]" onClick={() => stopAnswer(id)}>Stop</button>}
        </div>
      </div>
    )
  if (!last) return null
  const note = `m-0 border-l-2 pl-3 text-[13px] leading-snug text-mute ${className}`
  if (onMac?.status === 'pending')
    return (
      <p role="status" className={`${note} border-arc`}>
        <strong className="font-semibold text-ink">Sent to your Mac.</strong>{' '}
        {sync.kind === 'off' ? 'Turn on sync in Settings → Sync so it gets there.'
        : sync.kind === 'offline' ? 'It goes there when you’re back online.'
        : 'The answer comes here once the Mac is on with the AI Assistant open.'}
      </p>
    )
  if (last.role === 'assistant')
    return brain && !mac && !onMac && isOnline(last.model) ? (
      <div className={`flex flex-wrap items-center gap-x-3 gap-y-1 ${className}`}>
        <MacButton id={id} />
        <span className="text-[12px] text-faint">for a deeper answer</span>
      </div>
    ) : null
  const where =
    !waiting ? 'Your question is saved in this chat.'
    : sync.kind === 'off' ? 'Your question is saved on this device.'
    : sync.kind === 'offline' ? 'Your question is saved on this device and syncs when you’re back online.'
    : 'Your question is saved on this device and is syncing.'
  const jarvis =
    sync.kind === 'off' ? 'It also went on your requests list: turn on sync in Settings → Sync so Jarvis can see it.'
    : sync.kind === 'offline' ? 'It also went on your requests list, and goes to Jarvis when you’re back online.'
    : 'It also went on your requests list: on the Mac, say “Jarvis, check my requests”.'
  if (mac)
    return (
      <div className={`${note} border-warn`}>
        <p role="status" className="m-0">
          <strong className="font-semibold text-ink">No answer came.</strong> {stopped?.message ?? door ?? ''} {where} {last.asked && jarvis}
        </p>
        {/* not for one that is also on the requests list: that would do it twice */}
        {!last.asked && <div className="mt-2.5"><TryAgain id={id} /></div>}
      </div>
    )
  if (brain)
    return (
      <div className={`${note} border-warn`}>
        <p role="status" className="m-0">
          <strong className="font-semibold text-ink">No answer came.</strong> {stopped?.message ?? 'Send it again to retry.'} {where}
        </p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          {stopped?.offer && (
            <button type="button" className="btn text-[13px]" onClick={() => payForAnswer(id)}>
              Get one paid answer ({usd(stopped.offer.most)})
            </button>
          )}
          {!onMac && <MacButton id={id} />}
        </div>
        {stopped?.offer && (
          <p className="m-0 mt-2 text-[12px] text-faint">Paid means {stopped.offer.name}, for this one question, at most {usd(stopped.offer.most)} of your OpenRouter credit.</p>
        )}
      </div>
    )
  return (
    <p role="status" className={`${note} border-warn`}>
      <strong className="font-semibold text-ink">Not connected yet.</strong> No AI has read this. {where}{' '}
      {last.asked ? jarvis : 'For a to-do or a reminder, use the Ask Jarvis bar on the home screen.'}
    </p>
  )
}

/** Shows where the chat is, and moves it when another place is picked. */
export function MoveSelect({ index, meta, onMove, className = '' }: { index: ChatIndex; meta: ChatMeta; onMove: (project: string) => void; className?: string }) {
  const here = projectOf(index, meta.project)?.id ?? QUICK
  return (
    <select
      aria-label="Move this chat to"
      value={here}
      onChange={(e) => onMove(e.target.value)}
      className={`field w-auto! cursor-pointer py-1.5! text-[13px] text-mute ${className}`}
    >
      {[{ id: QUICK, name: QUICK_NAME }, ...index.projects.filter((p) => !p.archived)].map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  )
}
