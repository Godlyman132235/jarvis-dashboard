// Plain helpers for edition.ts, with no import.meta.env, so vite.config.ts can use them too.

export type Edition = 'jarvis' | 'dashboard'

export function editionOf(value: string | undefined): Edition {
  return value?.trim().toLowerCase() === 'dashboard' ? 'dashboard' : 'jarvis'
}

export const appNameOf = (e: Edition): string => (e === 'jarvis' ? 'Jarvis' : 'Dashboard')

export interface Features {
  /** the Ask bar, asks synced to requests/, "Ask Jarvis for …" buttons */
  ask: boolean
  /** the Chats page and its button in the Ask bar, chats synced to chats/ */
  chat: boolean
  /** Discord pings: Settings → Alerts and reminder fields. The friend sets up his own Discord and Sahaj's timers
   *  send his pings (docs/friend-pings.md); his reminder fields show once he ticks "set up" (lib/pings.ts) */
  discord: boolean
  /** widget.json for the iPhone widget and the Mac menu bar */
  widget: boolean
  /** Settings → Status: the health board of Sahaj's jobs and timers */
  status: boolean
  /** "My widgets" on the Portfolio and stock pages (finance/widgets/), synced to portfolio/widgets.json,
   *  and the what-if fan on stock pages (finance/WhatIfs.tsx) */
  pinned: boolean
  /** the view at the end of a stock page (Leans positive / negative), what big investors think, and the limits it is
   *  checked against (finance/view/, portfolio/limits.json). Off = research only, and the view isn't even in the build:
   *  vite.config.ts leaves the whole folder out */
  view: boolean
  /** "Coming up": results, dividend and central bank dates on the Portfolio page (finance/Calendar.tsx) */
  calendar: boolean
  /** the fixed weekly routine in lib/schedule.ts ROUTINE */
  routine: boolean
}

export function featuresOf(e: Edition): Features {
  const mine = e === 'jarvis'
  return { ask: mine, chat: mine, discord: true, widget: mine, status: mine, routine: mine, pinned: mine, view: mine, calendar: mine }
}

