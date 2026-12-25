// What the Chats page and the bar's quick chat both use: fetching an opened chat, the line under an
// unanswered question, and the "move to" list.
import { useEffect, useState, type ReactNode } from 'react'
import { getToken, syncChat, useSyncStatus } from '../lib/sync'
import { QUICK, QUICK_NAME, projectOf, type ChatIndex, type ChatMeta } from './core'
import { hasBrain, isUnsaved, useChats } from './store'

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

/** Under a question that has no answer: being answered, no answer came, or nothing is connected to answer it. */
export function ChatStatus({ id, className = '' }: { id: string; className?: string }) {
  const answering = useChats((c) => c.answering.includes(id))
  const waiting = useChats((c) => isUnsaved(c.files[id]))
  const asked = useChats((c) => {
    const last = c.files[id]?.file.messages.at(-1)
    return last?.role === 'user' && !!last.asked
  })
  const sync = useSyncStatus()
  if (answering) return <p role="status" className={`m-0 text-[13px] text-mute ${className}`}>Answering…</p>
  const where =
    !waiting ? 'Your question is saved in this chat.'
    : sync.kind === 'off' ? 'Your question is saved on this device.'
    : sync.kind === 'offline' ? 'Your question is saved on this device and syncs when you’re back online.'
    : 'Your question is saved on this device and is syncing.'
  const jarvis =
    sync.kind === 'off' ? 'It also went on your requests list: turn on sync in Settings → Sync so Jarvis can see it.'
    : sync.kind === 'offline' ? 'It also went on your requests list, and goes to Jarvis when you’re back online.'
    : 'It also went on your requests list: on the Mac, say “Jarvis, check my requests”.'
  return (
    <p role="status" className={`m-0 border-l-2 border-warn pl-3 text-[13px] leading-snug text-mute ${className}`}>
      {hasBrain() ? (
        <><strong className="font-semibold text-ink">No answer came.</strong> {where} Send it again to retry.</>
      ) : (
        <>
          <strong className="font-semibold text-ink">Not connected yet.</strong> No AI has read this. {where}{' '}
          {asked ? jarvis : 'For a to-do or a reminder, use the Ask Jarvis bar on the home screen.'}
        </>
      )}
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
