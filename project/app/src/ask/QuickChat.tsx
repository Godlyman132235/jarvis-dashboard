// The quick chat: one chat in a small panel above the Ask Jarvis bar. It is an ordinary chat (chat/store.ts),
// so it is saved as it goes, and closing the panel or opening the Chats page loses nothing.
import { useLayoutEffect, useRef } from 'react'
import { placeName } from '../chat/core'
import { MessageView } from '../chat/MessageView'
import { ChatStatus, LoadNote, MoveSelect, useLoadChat } from '../chat/shared'
import { getChats, updateChat, useChats } from '../chat/store'
import { Close } from '../ui/icons'
import { toast } from '../ui/Toast'

export function QuickChat({ id, onClose, onOpenTab }: { id: string; onClose: () => void; onOpenTab: () => void }) {
  const index = useChats((c) => c.index)
  const meta = index.chats.find((c) => c.id === id)
  const messages = useChats((c) => c.files[id]?.file.messages)
  const answering = useChats((c) => c.answering.includes(id))
  const load = useLoadChat(meta ? id : null)
  const scroller = useRef<HTMLDivElement>(null)
  const count = messages?.length ?? 0
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [id, count, answering])

  const move = (project: string) => {
    updateChat(id, { project })
    toast(`Moved to ${placeName(getChats().index, project)}.`)
  }

  return (
    <>
      <header className="flex items-center gap-1 border-b border-rule py-1 pr-2 pl-4">
        <h2 className="m-0 min-w-0 flex-1 truncate text-[14px] font-medium" title={meta?.title}>{meta?.title ?? 'Chat'}</h2>
        {meta && <MoveSelect index={index} meta={meta} onMove={move} className="max-w-[132px] shrink-0" />}
        <button className="btn btn-quiet btn-icon shrink-0" aria-label="Open this chat in Chats" title="Open in Chats" onClick={onOpenTab}>
          <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" />
          </svg>
        </button>
        <button className="btn btn-quiet btn-icon shrink-0" aria-label="Close chat" onClick={onClose}>
          <Close className="h-3.5 w-3.5" />
        </button>
      </header>
      <div ref={scroller} role="log" aria-label="Quick chat" className="scroll-quiet min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        {messages ? (
          <>
            <ol className="m-0 space-y-4 p-0 text-[14.5px] leading-relaxed">
              {messages.map((m) => <MessageView key={m.id} m={m} />)}
            </ol>
            {messages.at(-1)?.role === 'user' && <ChatStatus id={id} className="mt-3" />}
          </>
        ) : (
          <LoadNote load={load} />
        )}
      </div>
      <p className="m-0 border-t border-rule px-4 py-1.5 text-[11.5px] text-faint">Research only. Not financial advice.</p>
    </>
  )
}
