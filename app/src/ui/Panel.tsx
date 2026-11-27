import { motion } from 'motion/react'
import type { PointerEvent, ReactNode } from 'react'
import { Expand } from './icons'
import type { PageId } from './nav'

export const rise = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.22, 1, 0.36, 1] as const } },
}

function trackGlow(e: PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`)
  e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`)
}

interface Props {
  id: PageId
  title: string
  onOpen: (id: PageId) => void
  /** "card" = middle columns, "rail" = edge columns (no card chrome) */
  variant?: 'card' | 'rail'
  aside?: ReactNode
  className?: string
  children: ReactNode
}

/** A home-screen section. Its title opens the full page; the frame morphs into it (shared layoutId). */
export function Panel({ id, title, onOpen, variant = 'card', aside, className = '', children }: Props) {
  return (
    <motion.section
      variants={rise}
      layoutId={`panel-${id}`}
      onPointerMove={variant === 'card' ? trackGlow : undefined}
      className={`${variant === 'card' ? 'card' : ''} flex min-h-0 flex-col ${className}`}
      style={{ borderRadius: variant === 'card' ? 12 : 0 }}
      aria-labelledby={`h-${id}`}
    >
      <header className={`flex items-center gap-2 ${variant === 'card' ? 'px-4 pt-3.5 pb-2' : 'pb-2'}`}>
        <h2 id={`h-${id}`} className="m-0 min-w-0">
          <button
            onClick={() => onOpen(id)}
            className="group -mx-1.5 flex items-center gap-2 rounded-md px-1.5 py-1 text-[15px] font-medium tracking-[-0.01em] text-ink"
          >
            <motion.span layoutId={`title-${id}`} className="inline-block">
              {title}
            </motion.span>
            <Expand className="h-3.5 w-3.5 text-faint transition-colors group-hover:text-ember" />
          </button>
        </h2>
        <div className="ml-auto flex items-center gap-2">{aside}</div>
      </header>
      {children}
    </motion.section>
  )
}
