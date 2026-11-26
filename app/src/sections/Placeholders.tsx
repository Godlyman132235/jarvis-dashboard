// Honest placeholders for sections built in later phases (product rule 2: no invented
// numbers, headlines or pins). Ghost shapes plus one plain line saying what arrives when.
import { Link } from '../ui/icons'

/** The thread that says "these two panels are linked" (Sahaj's sketch). */
export function LinkThread({ label }: { label: string }) {
  return (
    <div className="relative -my-1.5 flex h-3 items-center justify-center" aria-hidden>
      <span className="absolute inset-y-[-6px] left-1/2 w-px bg-gradient-to-b from-transparent via-ember/50 to-transparent" />
      <span className="relative z-10 inline-flex items-center gap-1 rounded-full border border-rule bg-night px-2 py-px text-[10.5px] text-faint">
        <Link className="h-3 w-3 text-ember/80" />
        {label}
      </span>
    </div>
  )
}
