import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useSyncExternalStore } from 'react'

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
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8, transition: { duration: 0.15 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="pointer-events-auto relative flex max-w-[min(92vw,440px)] items-center gap-4 overflow-hidden rounded-xl border border-rule-2 bg-slate px-4 py-3 shadow-[0_12px_40px_rgb(0_0_0/0.5)]"
          >
            <span className="min-w-0 line-clamp-2">{t.text}</span>
            {t.action && (
              <button
                className="shrink-0 font-semibold text-ember hover:text-ember-hot"
                onClick={() => {
                  t.action!.run()
                  dismiss(t.id)
                }}
              >
                {t.action.label}
              </button>
            )}
            <motion.span
              aria-hidden
              className="absolute bottom-0 left-0 h-[2px] w-full origin-left bg-ember/70"
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: 5, ease: 'linear' }}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
