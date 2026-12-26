// What is waiting to be sent with the next question, per chat box ('bar' = the Ask bar). Kept on screen only:
// nothing leaves the device until he presses send.
import { useSyncExternalStore } from 'react'
import { toast } from '../ui/Toast'
import { MAX_ATTACHED, type Attached } from './core'
import { setQuick } from './store'

export const BAR = 'bar'
export interface Waiting {
  list: Attached[]
  /** things still being gathered */
  loading: number
}
const NOTHING: Waiting = { list: [], loading: 0 }
let all: Record<string, Waiting> = {}
const listeners = new Set<() => void>()

export const staged = (key: string): Waiting => all[key] ?? NOTHING
function set(key: string, next: (w: Waiting) => Waiting) {
  all = { ...all, [key]: next(staged(key)) }
  listeners.forEach((l) => l())
}
export function useStaged(key: string): Waiting {
  const get = () => staged(key)
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), get, get)
}

export function stage(key: string, a: Attached): void {
  set(key, (w) => ({ ...w, list: [...w.list.filter((x) => x.label !== a.label), a].slice(-MAX_ATTACHED) }))
}
export const unstage = (key: string, label: string): void => set(key, (w) => ({ ...w, list: w.list.filter((x) => x.label !== label) }))
export const clearStaged = (key: string): void => set(key, (w) => ({ ...w, list: [] }))
/** When the bar gives way to the Chats page, what was attached there goes to the page's box. */
export function moveStaged(from: string, to: string): void {
  const list = staged(from).list
  clearStaged(from)
  list.forEach((a) => stage(to, a))
}

/** The Ask bar listens for this, to put the cursor in its box. */
export const ASK_EVENT = 'jarvis:ask-about'

/** "Ask about this": a new quick chat at the bar, with the thing attached and shown above the box. */
export async function askAbout(make: () => Promise<Attached>): Promise<void> {
  setQuick(null)
  set(BAR, (w) => ({ ...w, loading: w.loading + 1 }))
  window.dispatchEvent(new CustomEvent(ASK_EVENT))
  try {
    stage(BAR, await make())
  } catch (e) {
    toast(`Couldn’t attach it: ${(e as Error).message}`)
  } finally {
    set(BAR, (w) => ({ ...w, loading: w.loading - 1 }))
  }
}
