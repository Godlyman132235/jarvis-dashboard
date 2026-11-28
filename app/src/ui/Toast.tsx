import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useSyncExternalStore } from 'react'
import { useReducedMotionSafe } from './motion'

interface ToastData {
  id: number
  text: string
  action?: { label: string; run: () => void }
}

let current: ToastData | null = null
let seq = 0
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

/** One toast at a time; a new one replaces the old. Undo window is 5 s (schedule-todo-ui). */
export function toast(text: string, action?: ToastData['action']): void {
  current = { id: ++seq, text, action }
  emit()
}
if (typeof window !== 'undefined')
  window.addEventListener('jarvis:storage-full', () => toast('This device’s storage is full: changes still sync to jarvis-data, but may not survive closing the app offline.'))

function dismiss(id: number) {
  if (current?.id === id) {
    current = null
    emit()
  }
}

export function ToastHost() {
  const t = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
  const m = useReducedMotionSafe()
  useEffect(() => {
    if (!t) return
    const timer = window.setTimeout(() => dismiss(t.id), 5000)
    return () => window.clearTimeout(timer)
  }, [t])

  return (
    <div data-story aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-0 z-[70] flex justify-center p-4 pb-[calc(var(--ask-space)+var(--kb,0px))]">
      <AnimatePresence>
        {t && (
          <motion.div
            key={t.id}
            {...m.popup}
            className="sheet pointer-events-auto relative flex min-h-12 max-w-[min(92vw,440px)] origin-bottom items-center gap-3 overflow-hidden rounded-xl border py-2 pr-2 pl-4"
          >
            <span className="min-w-0 py-1 text-[13.5px] leading-snug text-ink line-clamp-2">{t.text}</span>
            {t.action && (
              <button
                className="btn btn-quiet min-h-8! shrink-0 px-3! font-semibold text-ember! hover:text-ember-hot!"
                onClick={() => {
                  t.action!.run()
                  dismiss(t.id)
                }}
              >
                {t.action.label}
              </button>
            )}
            {m.level !== 'none' && <motion.span
              aria-hidden
              className="absolute bottom-0 left-0 h-[2px] w-full origin-left bg-ember/70"
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: 5, ease: 'linear' }}
            />}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
