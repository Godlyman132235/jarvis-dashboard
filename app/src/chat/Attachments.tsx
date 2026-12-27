// What goes with a question, shown above the box before it is sent, and under the question afterwards.
import { useEffect, useState } from 'react'
import { hideAmounts } from '../../../api/_lib/chatPrivacy.js'
import { Close } from '../ui/icons'
import { fitAttached, type Attached, type Part } from './core'
import { Formatted } from './format'
import { unstage, useStaged } from './staged'
import { useChats, useHasBrain } from './store'

/** Same test as attach.ts codesIn, which is only loaded once there is a $ and a letter. */
const MAYBE_CODE = /\$[A-Za-z]/
/** Wait for a pause in typing before looking a code up. */
export const PAUSE = 600

/** The waiting attachments of one box, with what the $CODEs typed in it pull in. */
export function useAttachments(key: string, text: string) {
  const manual = useStaged(key)
  const [codes, setCodes] = useState('')
  const [found, setFound] = useState<{ for: string; list: Attached[] }>({ for: '', list: [] })
  const [dropped, setDropped] = useState<string[]>([])

  // which codes are in the box, without loading anything for ordinary words
  const [read, setRead] = useState<{ text: string; codes: string }>({ text: '', codes: '' })
  const maybe = MAYBE_CODE.test(text)
  useEffect(() => {
    if (!maybe) {
      setCodes('')
      setDropped([])
      return setRead({ text, codes: '' })
    }
    let gone = false
    void import('./attach').then((a) => {
      if (gone) return
      const now = a.codesIn(text).join(',')
      setCodes(now)
      setRead({ text, codes: now })
    })
    return () => void (gone = true)
  }, [text, maybe])

  useEffect(() => {
    if (!codes) return setFound({ for: '', list: [] })
    let gone = false
    const timer = setTimeout(() => {
      void import('./attach')
        .then((a) => a.gatherCodes(codes.split(',')))
        .catch((e: Error) => [{ label: 'Codes not looked up', parts: [{ text: `[NO DATA: ${e.message}]` }], sources: [] }] as Attached[])
        .then((list) => !gone && setFound({ for: codes, list }))
    }, PAUSE)
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [codes])

  const auto = codes && found.for === codes ? found.list : []
  const typed = auto.filter((a) => !dropped.includes(a.label) && !manual.list.some((m) => m.label === a.label))
  // exactly what will be sent: the preview never shows more than goes
  const { fits: list, over } = fitAttached([...manual.list, ...typed], text.trim())
  // not ready while something it would send is still on its way, so nothing goes unseen
  const busy = manual.loading > 0 || (maybe && read.text !== text) || (!!codes && found.for !== codes)
  return {
    list,
    over: over.map((a) => a.label),
    busy,
    remove: (label: string) => {
      unstage(key, label)
      setDropped((d) => [...d, label])
    },
    // what didn't fit stays attached, for the next question
    sent: () => list.forEach((a) => unstage(key, a.label)),
  }
}

const tableFrom = (text: string) => text.startsWith('| ')
/** The words of one part as they will leave this device. */
const shown = (p: Part, online: boolean) => (online && !p.tool ? hideAmounts(p.text) : p.text)

function Body({ a, online }: { a: Attached; online: boolean }) {
  return (
    <div className="space-y-1.5 text-[12px] leading-snug text-mute wrap-anywhere">
      {a.parts.map((p, i) =>
        tableFrom(p.text)
          ? <div key={i} className="scroll-quiet overflow-x-auto text-ink"><Formatted text={shown(p, online)} /></div>
          : <p key={i} className="m-0 whitespace-pre-wrap">{shown(p, online)}</p>,
      )}
    </div>
  )
}

function useOnline(): boolean {
  const brain = useHasBrain()
  const door = useChats((c) => c.door)
  return brain && door === 'none'
}

/** Above the box: everything that will go with the question, word for word. */
export function AttachPreview({ list, over, busy, onRemove, className = '' }: { list: Attached[]; over: string[]; busy: boolean; onRemove: (label: string) => void; className?: string }) {
  const online = useOnline()
  if (!list.length && !busy) return null
  return (
    <section data-attached aria-label="Sent with your question" className={`scroll-quiet max-h-[min(34dvh,300px)] overflow-y-auto overscroll-contain rounded-xl border border-rule-2 bg-[#08111a] px-3 py-2 ${className}`}>
      <p className="m-0 text-[11.5px] text-faint" role="status">
        {busy ? 'Looking it up… you can send once it is shown here.' : `Sent with your question${online ? '. Dollar amounts and share counts are taken out first' : ''}:`}
      </p>
      {over.length > 0 && <p className="m-0 mt-1 text-[11.5px] text-warn">Too much for one question, so not sent: {over.join('; ')}. Remove one above, shorten your question, or ask about it next.</p>}
      {list.map((a) => (
        <div key={a.label} className="mt-1 flex items-start gap-1">
          <details open className="min-w-0 flex-1">
            <summary className="cursor-pointer py-0.5 text-[12.5px] font-medium text-ink wrap-anywhere">{a.label}</summary>
            <Body a={a} online={online} />
          </details>
          <button type="button" className="btn btn-quiet btn-icon shrink-0" aria-label={`Don’t send ${a.label}`} title="Don’t send this" onClick={() => onRemove(a.label)}>
            <Close className="h-3 w-3" />
          </button>
        </div>
      ))}
    </section>
  )
}

/** Under a sent question: what went with it. A comparison is shown open. */
export function SentAttached({ list, onPin }: { list: Attached[]; onPin?: (a: Attached) => void }) {
  return (
    <div className="mt-1.5 space-y-1">
      {list.map((a) => (
        <details key={a.label} open={a.table} className="rounded-lg border border-rule px-3 py-1.5">
          <summary className="cursor-pointer text-[12px] text-mute wrap-anywhere">Attached: {a.label}</summary>
          <div className="mt-1"><Body a={a} online={false} /></div>
          {a.table && onPin && <button type="button" className="btn mt-2 text-[12px]" onClick={() => onPin(a)}>Pin this comparison (live)</button>}
        </details>
      ))}
    </div>
  )
}
