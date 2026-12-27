// The "Ask about this" button. What it attaches is gathered by attach.ts, loaded only on a tap.
import { FEATURES } from '../edition'
import type { Attached } from './core'

type Make = (about: typeof import('./attach')) => Attached | Promise<Attached>

export function AskButton({ make, label = 'Ask about this', about, className = 'btn btn-quiet min-h-8! text-[12.5px]', before }: {
  make: Make
  label?: string
  /** said to a screen reader after the label */
  about?: string
  className?: string
  /** e.g. close the story, so the bar can be seen */
  before?: () => void
}) {
  if (!FEATURES.chat) return null
  return (
    <button type="button" className={className} title="Ask about this" aria-label={about ? `Ask about ${about}` : undefined}
      onClick={(e) => {
        e.stopPropagation()
        before?.()
        // loaded on the tap: a stock page or a story doesn't need the chat store until then
        void import('./staged').then((s) => s.askAbout(async () => make(await import('./attach'))))
      }}>
      {label}
    </button>
  )
}
