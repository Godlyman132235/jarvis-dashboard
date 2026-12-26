// This device's pinned widgets: his own moves, sizes, removals and undos. Saved with the rest of the app's data
// and synced by lib/sync.ts (syncWidgets).
import { getState, setState } from '../../lib/store'
import { newId } from '../../lib/todo'
import { toast } from '../../ui/Toast'
import type { Who, WidgetFile } from './core'

/** Run one edit. A refused one is said in a toast; one that changes nothing isn't saved. Returns the history line's id. */
export function editWidgets(fn: (f: WidgetFile, who: Who) => WidgetFile): string | null {
  const id = newId('c')
  try {
    const next = fn(getState().widgets, { by: 'app', now: new Date().toISOString(), id })
    if (next === getState().widgets) return null
    setState(() => ({ widgets: next }))
    return id
  } catch (e) {
    toast((e as Error).message)
    return null
  }
}
