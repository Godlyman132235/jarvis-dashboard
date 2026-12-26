// The brain on the Mac: the AI Assistant, reached through the app's helper. Asks, gathers the answer line by
// line, picks up again when the connection drops, and stops it. Messages: docs/chat-protocol.md.
import { isOnline, MAX_MODEL, projectOf, sentText, type ChatFile } from './core'
import { addProposal } from './proposals'
import { readLine } from './protocol'
import { connectBrain, getChats, NoAnswer, retry, setDoor, type Brain, type Finished } from './store'
import { lines, onMac, post, tell } from './wire'

/** Characters of the chat sent along with a question: the newest messages that fit. */
const HISTORY = 400_000
/** Waits before picking up again, in ms. Any new line starts them over. */
export const WAITS = [300, 600, 1200, 2400, 4800]

/** How often the words on screen are redrawn while they stream in, in ms. */
const REDRAW = 80

export const CLOSED = 'The AI Assistant isn’t answering. To open it, press Command (⌘) and Space together, type AI Assistant, then press Return. If it is already open, it may need updating.'
export const OTHER_VERSION = 'This Jarvis app and the AI Assistant are different versions, so they can’t talk. Update both, then try again.'
const WRONG = 'The AI Assistant sent something Jarvis doesn’t understand, so Jarvis stopped it. Nothing was changed.'
const LOST = 'The connection to the AI Assistant kept dropping, so the answer didn’t arrive.'

function historyOf(file: ChatFile) {
  const out: { role: string; text: string; full?: string; at: string }[] = []
  let size = 0
  for (const m of [...file.messages].reverse()) {
    const full = m.role === 'assistant' ? m.full : undefined
    // what was attached to a question goes along in its words (no new field, so the protocol stays as it is)
    const text = m.role === 'user' ? sentText(m) : m.text
    size += text.length + (full?.length ?? 0)
    if (out.length && size > HISTORY) break
    out.unshift({ role: m.role, text, ...(full ? { full } : {}), at: m.at })
  }
  return out
}

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((done) => {
    const end = () => {
      clearTimeout(timer)
      signal.removeEventListener('abort', end)
      done()
    }
    const timer = setTimeout(end, ms)
    if (signal.aborted) end()
    else signal.addEventListener('abort', end)
  })

/** Tell the assistant to stop; three goes, because a stop that got lost leaves it working for nothing. */
async function sendStop(answer: string) {
  for (let i = 0; i < 3; i++) if (await tell({ type: 'stop', answer })) return
}

const HERE = ', on your Mac'
/** A name ending like the online AI's would say his amounts were left out (core.ts isOnline). Always short enough to be saved. */
const macName = (name: string) => (isOnline(name) ? `${name.slice(0, MAX_MODEL - HERE.length)}${HERE}` : name)

export const macBrain: Brain = async (file, { answer, signal, show }) => {
  const meta = getChats().index.chats.find((c) => c.id === file.id)
  const p = meta && projectOf(getChats().index, meta.project)
  const start = {
    type: 'start',
    answer,
    chat: file.id,
    project: p ? { name: p.name, instructions: p.instructions, tickers: p.tickers } : null,
    messages: historyOf(file),
  }
  const a: Finished & { full: string } = { text: '', full: '', model: 'AI Assistant (model not named)', sources: [] }
  let proposals = 0
  let last = 0
  const finished = (): Finished => {
    if (a.text.trim()) return a
    if (a.full.trim()) return { ...a, text: a.full, full: '' }
    return { ...a, text: proposals ? 'I can do this for you. Nothing changes until you tap OK.' : '' }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const draw = () => {
    timer = undefined
    show(a.text || a.full, a.text && a.full ? 'Writing the full explanation…' : undefined, a.sources)
  }

  try {
    for (let tries = 0; ; tries++) {
      if (tries > WAITS.length) throw new NoAnswer(LOST)
      if (tries) await wait(WAITS[tries - 1], signal)
      try {
        if (signal.aborted) throw new Error('stopped')
        for await (const line of lines(await post(last ? { type: 'resume', answer, after: last } : start, signal))) {
          if (signal.aborted) throw new Error('stopped')
          const m = readLine(line)
          if (m === 'version') throw new NoAnswer(OTHER_VERSION)
          if (!m || m.type === 'hello' || m.type === 'noted') throw new NoAnswer(WRONG)
          if (m.type === 'error') {
            if (m.code === 'version') throw new NoAnswer(OTHER_VERSION)
            if (m.code !== 'not-running') throw new NoAnswer(m.text)
            if (!last && !tries) throw new NoAnswer(CLOSED)
            break // it was there a moment ago: try again
          }
          if (m.n <= last) continue // already have it
          if (m.n > last + 1) break // one went missing: ask again from there
          last = m.n
          tries = 0
          if (m.type === 'done') return finished()
          if (m.type === 'model') a.model = macName(m.name)
          else if (m.type === 'words') a[m.part ?? 'text'] += m.text
          else if (m.type === 'source') a.sources = [...a.sources, { name: m.name, at: m.at, ...(m.url ? { url: m.url } : {}) }]
          else if (!addProposal(answer, m.id, m.change)) throw new NoAnswer(WRONG)
          else proposals++
          if (a.text.length + a.full.length > 200_000 || a.sources.length > 100) throw new NoAnswer(WRONG)
          timer ??= setTimeout(draw, REDRAW)
        }
      } catch (e) {
        if (signal.aborted) {
          void sendStop(answer)
          return { ...finished(), cut: true }
        }
        if (e instanceof NoAnswer) {
          if (e.message === CLOSED) closeDoor('closed')
          else void sendStop(answer)
          throw e
        }
        // anything else is a dropped connection: pick up again
      }
    }
  } finally {
    clearTimeout(timer)
  }
}

// ---------- is the assistant there? ----------

function closeDoor(state: 'closed' | 'version') {
  setDoor(state)
  connectBrain(null)
}

/** Say hello. The assistant answers chats only while this got an answer; until then the bar files asks as before. */
export async function checkDoor(): Promise<boolean> {
  const m = await tell({ type: 'hello' })
  if (m && m !== 'version' && m.type === 'hello') {
    connectBrain(macBrain)
    setDoor('ready')
    return true
  }
  closeDoor(m === 'version' || (m?.type === 'error' && m.code === 'version') ? 'version' : 'closed')
  return false
}

/** On the Mac: look for the assistant now, and again each time he comes back to the window (he may just have opened it). */
export function startDoor(): () => void {
  if (!onMac()) return () => {}
  const check = () => void checkDoor()
  check()
  window.addEventListener('focus', check)
  return () => window.removeEventListener('focus', check)
}

/** The "Try again" button: look for the assistant, then ask the chat's last question once more. */
export async function tryAgain(chat: string): Promise<void> {
  if (!onMac() || (await checkDoor())) retry(chat)
}
