// Plain helpers for edition.ts, with no import.meta.env, so vite.config.ts can use them too.

export type Edition = 'jarvis' | 'dashboard'

export function editionOf(value: string | undefined): Edition {
  return value?.trim().toLowerCase() === 'dashboard' ? 'dashboard' : 'jarvis'
}

export const appNameOf = (e: Edition): string => (e === 'jarvis' ? 'Jarvis' : 'Dashboard')

export interface Features {
  /** the Ask bar, asks synced to requests/, "Ask Jarvis for …" buttons */
  ask: boolean
  /** Discord reminders and price alerts (the timer and the alert job read Sahaj's data only) */
  discord: boolean
  /** widget.json for the iPhone widget and the Mac menu bar */
  widget: boolean
  /** Settings → Status: the health board of Sahaj's jobs and timers */
  status: boolean
  /** the fixed weekly routine in lib/schedule.ts ROUTINE */
  routine: boolean
}

export function featuresOf(e: Edition): Features {
  const mine = e === 'jarvis'
  return { ask: mine, discord: mine, widget: mine, status: mine, routine: mine }
}

