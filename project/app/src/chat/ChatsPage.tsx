import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { getToken, syncChat, useSyncStatus } from '../lib/sync'
import { Core, setCoreTyping } from '../ui/Core'
import { Chevron, Pencil, Plus } from '../ui/icons'
import { toast } from '../ui/Toast'
import {
  archivedChats, chatsIn, isArchived, MAX_NAME, MAX_QUESTION, MAX_TITLE, placeName, projectOf, QUICK, QUICK_NAME, searchChats, whenPerth,
  type ChatIndex, type ChatMeta,
} from './core'
import { MessageView } from './MessageView'
import {
  addProject, ARCHIVED, ask, getChats, isUnsaved, NEW, questionFits, restoreChat, setView, startChat, updateChat, updateProject, useChats, viewChat,
} from './store'

// The Chats page: projects, the chats in the chosen one, and the open chat. Three columns on a wide window;
// on a phone the lists are one screen and the open chat the next.
// No AI answers here yet (steps J04 and J05 connect one). Until then a question is saved and the page says so.

const coarse = () => matchMedia('(pointer: coarse)').matches

/** Text typed but not sent, per chat (or per place for a blank chat), so looking at another chat never loses it. */
const drafts = new Map<string, string>()

export default function ChatsPage() {
  const { place, chat } = useChats((c) => c.view)
  return (
    <div className="flex min-h-0 min-w-0 flex-1 pb-[var(--kb,0px)]">
      <div className={`${chat ? 'hidden lg:flex' : 'flex'} min-h-0 min-w-0 flex-1 flex-col lg:flex-none lg:flex-row`}>
        <Places place={place} />
        <ChatList place={place} open={chat} />
      </div>
      <section aria-label="Open chat" className={`${chat ? 'flex' : 'hidden lg:flex'} min-h-0 min-w-0 flex-1 flex-col`}>
        <OpenChat place={place} id={chat === NEW ? null : chat} />
      </section>
    </div>
  )
}

// ---------- projects ----------

const go = (place: string) => setView({ place, chat: null })

function Places({ place }: { place: string }) {
  const index = useChats((c) => c.index)
  const [adding, setAdding] = useState(false)
  const row = (id: string, name: string) => (
    <button
      key={id}
      aria-current={place === id ? 'true' : undefined}
      onClick={() => go(id)}
      className={`min-h-9 max-w-[220px] shrink-0 truncate rounded-md px-3 text-left text-[14px] transition-colors pointer-coarse:min-h-11 lg:w-full lg:max-w-none ${
        place === id ? 'bg-dim-arc text-arc-hot' : 'text-mute hover:bg-white/[0.05] hover:text-ink'
      }`}
    >
      {name}
    </button>
  )
  return (
    <nav aria-label="Projects" className="flex min-h-0 shrink-0 flex-col border-b border-rule lg:w-[210px] lg:border-r lg:border-b-0">
      <div className="scroll-quiet flex gap-1 overflow-x-auto px-3 py-2 lg:min-h-0 lg:flex-1 lg:flex-col lg:overflow-x-hidden lg:overflow-y-auto lg:py-4">
        {row(QUICK, QUICK_NAME)}
        {index.projects.filter((p) => !p.archived).map((p) => row(p.id, p.name))}
        <button className="btn btn-quiet shrink-0 px-3! text-[13px] lg:self-start" onClick={() => setAdding(true)}>
          <Plus className="h-3.5 w-3.5" /> New project
        </button>
        <div className="contents lg:mt-auto lg:block">{row(ARCHIVED, 'Archived')}</div>
      </div>
      {adding && (
        <div className="px-3 pb-3">
          <NameField
            label="Name of the new project"
            max={MAX_NAME}
            onDone={(name) => {
              setAdding(false)
              const p = name && addProject(name)
              if (p) go(p.id)
            }}
          />
        </div>
      )}
    </nav>
  )
}

/** A name being typed. Enter or leaving the field saves it, Esc cancels (onDone gets null). */
function NameField({ label, value = '', max, onDone }: { label: string; value?: string; max: number; onDone: (name: string | null) => void }) {
  const done = useRef(false)
  const finish = (name: string | null) => {
    if (done.current) return
    done.current = true
    onDone(name?.trim() || null)
  }
  return (
    <input
      autoFocus
      aria-label={label}
      placeholder={label}
      defaultValue={value}
      maxLength={max}
      autoComplete="off"
      enterKeyHint="done"
      onFocus={(e) => e.currentTarget.select()}
      onBlur={(e) => finish(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) finish(e.currentTarget.value)
        else if (e.key === 'Escape') {
          e.stopPropagation() // Esc closes the field, not the page
          finish(null)
        }
      }}
      className="field min-w-0"
    />
  )
}

// ---------- the chats in one place ----------

function ChatList({ place, open }: { place: string; open: string | null }) {
  const index = useChats((c) => c.index)
  const files = useChats((c) => c.files)
  const [query, setQuery] = useState('')
  const [renaming, setRenaming] = useState(false)
  const sync = useSyncStatus()
  useEffect(() => setRenaming(false), [place])
  const project = projectOf(index, place)
  const searching = !!query.trim()
  const rows = searching
    ? searchChats(index, files, query)
    : (place === ARCHIVED ? archivedChats(index) : chatsIn(index, place)).map((chat) => ({ chat, snippet: null }))
  const oldProjects = place === ARCHIVED && !searching ? index.projects.filter((p) => p.archived) : []

  const archiveProject = () => {
    if (!project) return
    updateProject(project.id, { archived: true })
    go(QUICK)
    toast(`${project.name} and its chats are archived.`, { label: 'Undo', run: () => { updateProject(project.id, { archived: false }); go(project.id) } })
  }

  return (
    <section aria-label="Chats" className="flex min-h-0 flex-1 flex-col border-rule lg:w-[280px] lg:flex-none lg:border-r">
      <div className="space-y-2.5 px-3 pt-3 pb-2.5 lg:pt-4">
        <input type="search" aria-label="Search all chats" placeholder="Search all chats" autoComplete="off" value={query} onChange={(e) => setQuery(e.target.value)} className="field" />
        {!searching && (
          renaming && project ? (
            <NameField label="Project name" value={project.name} max={MAX_NAME} onDone={(name) => { setRenaming(false); if (name) updateProject(project.id, { name }) }} />
          ) : (
            <div className="flex min-h-9 items-center gap-1">
              <h3 className="m-0 min-w-0 flex-1 truncate pl-1 text-[15px] font-semibold text-ink">{place === ARCHIVED ? 'Archived' : placeName(index, place)}</h3>
              {project && (
                <>
                  <button className="btn btn-quiet btn-icon" aria-label={`Rename ${project.name}`} title="Rename project" onClick={() => setRenaming(true)}><Pencil className="h-3.5 w-3.5" /></button>
                  <button className="btn btn-quiet px-2.5! text-[13px]" onClick={archiveProject} aria-label={`Archive ${project.name}`}>Archive</button>
                </>
              )}
            </div>
          )
        )}
        {!searching && place !== ARCHIVED && (
          <button className="btn w-full" onClick={() => setView({ chat: NEW })}>
            <Plus className="h-3.5 w-3.5" /> New chat
          </button>
        )}
      </div>

      <ul className="scroll-quiet m-0 min-h-0 flex-1 space-y-0.5 overflow-y-auto overscroll-contain px-2 pb-3">
        {oldProjects.map((p) => (
          <li key={p.id} className="flex list-none items-center gap-2 px-2 py-1">
            <span className="min-w-0 flex-1 truncate text-[14px] text-ink">{p.name} <span className="text-[12px] text-faint">project</span></span>
            <button className="btn btn-quiet px-2.5! text-[13px]" onClick={() => { updateProject(p.id, { archived: false }); go(p.id) }} aria-label={`Restore ${p.name}`}>Restore</button>
          </li>
        ))}
        {rows.map(({ chat, snippet }) => (
          <li key={chat.id} className="list-none">
            <button
              aria-current={open === chat.id ? 'true' : undefined}
              onClick={() => (searching ? viewChat(chat.id) : setView({ chat: chat.id }))}
              className={`block w-full rounded-md px-3 py-2 text-left transition-colors ${open === chat.id ? 'bg-dim-arc' : 'hover:bg-white/[0.05]'}`}
            >
              <span className="flex items-baseline gap-2">
                <span className={`line-clamp-2 min-w-0 flex-1 text-[14px] leading-snug ${open === chat.id ? 'text-arc-hot' : 'text-ink'}`}>{chat.title}</span>
                <span className="num shrink-0 text-[11px] text-faint">{whenPerth(chat.last)}</span>
              </span>
              {snippet && <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-snug text-mute">{snippet}</span>}
              {(searching || place === ARCHIVED) && (
                <span className="mt-0.5 block truncate text-[12px] text-faint">{placeName(index, chat.project)}{searching && isArchived(index, chat) ? ', archived' : ''}</span>
              )}
            </button>
          </li>
        ))}
        {!rows.length && !oldProjects.length && (
          <li className="empty list-none px-3 py-2">
            {searching ? 'No chat matches those words.' : place === ARCHIVED ? 'Nothing is archived.' : 'No chats here yet. Start one with New chat.'}
          </li>
        )}
        {searching && <li className="list-none px-3 pt-2 text-[12px] leading-snug text-faint">Searches every chat’s name, and the messages of chats opened on this device.</li>}
      </ul>
      {sync.kind === 'off' && (
        <p className="m-0 border-t border-rule px-4 py-2.5 text-[12px] text-faint">Sync is off, so chats stay on this device. Turn it on in Settings → Sync.</p>
      )}
    </section>
  )
}

// ---------- the open chat ----------

type Load = 'ok' | 'loading' | 'offline' | 'sync-off' | 'missing' | { error: string }

/** Fetches the chat when it is opened (and once more when the connection comes back). What is on this device shows at once. */
function useLoadChat(id: string | null): Load {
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

function OpenChat({ place, id }: { place: string; id: string | null }) {
  const index = useChats((c) => c.index)
  const meta = id ? index.chats.find((c) => c.id === id) : undefined
  const messages = useChats((c) => (id ? c.files[id]?.file.messages : undefined))
  const load = useLoadChat(meta ? meta.id : null)
  const scroller = useRef<HTMLDivElement>(null)
  const count = messages?.length ?? 0
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
  }, [id, count])

  if (!meta && place === ARCHIVED) return <Middle><p className="empty m-0">Pick an archived chat to read it.</p></Middle>
  const archived = !!meta && isArchived(index, meta)
  const last = messages?.[count - 1]

  return (
    <>
      <ChatHeader key={`head ${meta?.id ?? place}`} meta={meta} index={index} place={place} archived={archived} />
      <div ref={scroller} className="scroll-quiet min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 lg:px-8">
        {!meta ? (
          <Middle>
            <Core size={64} />
            <p className="m-0 mt-5 text-[17px] font-medium text-ink">{place === QUICK ? 'Ask anything' : `New chat in ${placeName(index, place)}`}</p>
            <p className="empty m-0 mt-1.5 max-w-[44ch]">No AI is connected to this page yet, so nothing will answer. What you write is saved as a chat, ready for when one is.</p>
          </Middle>
        ) : messages ? (
          <>
            <ol className="m-0 mx-auto max-w-[680px] space-y-6 px-0 py-5 text-[15px] leading-relaxed">
              {messages.map((m) => <MessageView key={m.id} m={m} />)}
            </ol>
            {last?.role === 'user' && !archived && <NotConnected id={meta.id} />}
          </>
        ) : (
          <Middle><LoadNote load={load} /></Middle>
        )}
      </div>
      {archived ? (
        <div className="flex items-center justify-center gap-3 border-t border-rule px-4 py-3">
          <span className="text-[13px] text-mute">This chat is archived.</span>
          <button className="btn" onClick={() => { restoreChat(meta!.id); viewChat(meta!.id) }}>Restore</button>
        </div>
      ) : (
        <Composer key={`box ${meta?.id ?? place}`} place={place} id={meta?.id ?? null} />
      )}
    </>
  )
}

const Middle = ({ children }: { children: ReactNode }) => (
  <div className="flex h-full flex-col items-center justify-center px-6 py-8 text-center">{children}</div>
)

function LoadNote({ load }: { load: Load }) {
  const text =
    load === 'loading' ? 'Opening the chat…'
    : load === 'offline' ? 'This chat hasn’t been opened on this device yet. It opens when you’re back online.'
    : load === 'sync-off' ? 'This chat isn’t on this device. Turn on sync in Settings → Sync to open it.'
    : typeof load === 'object' ? load.error
    : 'The messages haven’t arrived yet. They are still on the device this chat was written on, and come over once it is online.'
  return <p role="status" className={`empty m-0 max-w-[48ch] ${typeof load === 'object' ? 'text-warn!' : ''}`}>{text}</p>
}

function NotConnected({ id }: { id: string }) {
  const waiting = useChats((c) => isUnsaved(c.files[id]))
  const sync = useSyncStatus()
  const where =
    !waiting ? 'Your question is saved in this chat.'
    : sync.kind === 'off' ? 'Your question is saved on this device.'
    : sync.kind === 'offline' ? 'Your question is saved on this device and syncs when you’re back online.'
    : 'Your question is saved on this device and is syncing.'
  return (
    <p role="status" className="m-0 mx-auto mb-5 max-w-[680px] border-l-2 border-warn pl-3 text-[13px] leading-snug text-mute">
      <strong className="font-semibold text-ink">Not connected yet.</strong> No AI has read this. {where} For a to-do or a reminder, use the Ask Jarvis bar on the home screen.
    </p>
  )
}

function ChatHeader({ meta, index, place, archived }: { meta?: ChatMeta; index: ChatIndex; place: string; archived: boolean }) {
  const [renaming, setRenaming] = useState(false)
  const move = (project: string) => {
    if (!meta) return
    updateChat(meta.id, { project })
    viewChat(meta.id)
    toast(`Moved to ${placeName(getChats().index, project)}.`)
  }
  const archive = () => {
    if (!meta) return
    updateChat(meta.id, { archived: true })
    setView({ chat: null })
    toast('Chat archived.', { label: 'Undo', run: () => { restoreChat(meta.id); viewChat(meta.id) } })
  }
  return (
    <header className={`flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-rule px-3 py-2 lg:px-8 ${meta ? '' : 'lg:hidden'}`}>
      <button className="btn btn-quiet btn-icon lg:hidden" aria-label="Back to the list of chats" onClick={() => setView({ chat: null })}>
        <Chevron className="rotate-180" />
      </button>
      {!meta ? (
        <h3 className="m-0 min-w-0 flex-1 truncate text-[15px] font-semibold">New chat <span className="font-normal text-faint">in {placeName(index, place)}</span></h3>
      ) : renaming ? (
        <div className="min-w-0 flex-1">
          <NameField label="Chat name" value={meta.title} max={MAX_TITLE} onDone={(title) => { setRenaming(false); if (title) updateChat(meta.id, { title }) }} />
        </div>
      ) : (
        <>
          <h3 className="m-0 min-w-0 flex-1 truncate text-[15px] font-semibold text-ink" title={meta.title}>{meta.title}</h3>
          {!archived && (
            <div className="flex w-full items-center gap-1 pl-1 sm:w-auto sm:pl-0">
              <button className="btn btn-quiet px-2.5! text-[13px]" onClick={() => setRenaming(true)}>Rename</button>
              <button className="btn btn-quiet px-2.5! text-[13px]" onClick={archive}>Archive</button>
              <select
                aria-label="Move this chat to"
                value=""
                onChange={(e) => move(e.target.value)}
                className="field ml-auto w-auto! max-w-[150px] cursor-pointer py-1.5! text-[13px] text-mute"
              >
                <option value="" disabled>Move to…</option>
                {[{ id: QUICK, name: QUICK_NAME }, ...index.projects.filter((p) => !p.archived)]
                  .filter((p) => p.id !== meta.project)
                  .map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
          )}
        </>
      )}
    </header>
  )
}

function Composer({ place, id }: { place: string; id: string | null }) {
  const key = id ?? place
  const [text, setText] = useState(() => drafts.get(key) ?? '')
  const box = useRef<HTMLTextAreaElement>(null)
  const change = (t: string) => {
    setText(t)
    if (t) drafts.set(key, t)
    else drafts.delete(key)
  }
  const typing = !!text.trim()
  useEffect(() => setCoreTyping(typing), [typing])
  useEffect(() => () => setCoreTyping(false), [])
  // the box grows with the text, up to 40% of the window
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [text])
  // ready to type with a keyboard; on a phone this would throw the keyboard up
  useEffect(() => {
    if (!coarse()) box.current?.focus()
  }, [])
  // "/" goes to the box from anywhere on the page, like the Ask bar
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null
      if (e.key !== '/' || e.metaKey || e.ctrlKey || el?.matches('input, textarea, select, [contenteditable]')) return
      e.preventDefault()
      box.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const over = text.trim().length - MAX_QUESTION
  const send = () => {
    if (!questionFits(text)) return
    const sent = id ? ask(id, text) && id : startChat(place, text)
    if (!sent) return // nothing was saved, so the text stays in the box
    change('')
    if (!id) viewChat(sent)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    // on a phone Enter makes a new line and the button sends
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing || coarse()) return
    e.preventDefault()
    send()
  }

  return (
    <form
      aria-label="Write a message"
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
      className="shrink-0 border-t border-rule px-3 pt-3 pb-[max(10px,env(safe-area-inset-bottom))] lg:px-8"
    >
      <div className="mx-auto max-w-[680px]">
        <div className="flex items-end gap-2">
          <textarea
            ref={box}
            rows={1}
            aria-label="Your question"
            aria-keyshortcuts="/"
            placeholder={id ? 'Ask a follow-up…' : 'Ask a question…'}
            value={text}
            onChange={(e) => change(e.target.value)}
            onKeyDown={onKeyDown}
            className="field scroll-quiet max-h-[40dvh] min-h-11 resize-none rounded-[10px]! px-3.5! py-2.5! text-[15px]"
          />
          <button type="submit" disabled={!typing || over > 0} aria-label="Send" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-arc text-[#021016] transition-[opacity,background-color] hover:bg-arc-hot disabled:opacity-30">
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" /></svg>
          </button>
        </div>
        <p role={over > 0 ? 'alert' : undefined} className={`m-0 mt-1.5 text-[11.5px] ${over > 0 ? 'text-warn' : 'text-faint'}`}>
          {over > 0 ? `Too long by ${over.toLocaleString('en-AU')} characters. Shorten it to send.` : 'Research only. Not financial advice.'}
        </p>
      </div>
    </form>
  )
}
