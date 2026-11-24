// Three-way, item-level merge between this device and jarvis-data (00-core B2: newest wins).
// `base` = the ids present at the last successful sync, so a deletion on either side sticks
// instead of the other side bringing the item back.

export interface Stamped {
  id: string
  updated?: string
  created?: string
}

const stamp = (x: Stamped) => x.updated ?? x.created ?? ''

export function mergeItems<T extends Stamped>(local: T[], remote: T[], base: string[]): T[] {
  const baseSet = new Set(base)
  const l = new Map(local.map((x) => [x.id, x]))
  const r = new Map(remote.map((x) => [x.id, x]))
  const out: T[] = []
  const ids = [...new Set([...l.keys(), ...r.keys()])]
  for (const id of ids) {
    const a = l.get(id)
    const b = r.get(id)
    if (a && b) out.push(stamp(a) >= stamp(b) ? a : b)
    else if (a && !baseSet.has(id)) out.push(a) // new here
    else if (b && !baseSet.has(id)) out.push(b) // new on another device
    // else: was synced before and is now gone on one side -> deleted
  }
  return out
}

/** Habit log merge: each (date, habit) tick is one item. */
export function mergeLog(
  local: Record<string, string[]>,
  remote: Record<string, string[]>,
  base: string[],
): Record<string, string[]> {
  const pairs = (log: Record<string, string[]>) =>
    Object.entries(log).flatMap(([d, ids]) => ids.map((id) => ({ id: `${d}|${id}` })))
  const merged = mergeItems(pairs(local), pairs(remote), base)
  const out: Record<string, string[]> = {}
  for (const { id } of merged) {
    const [d, h] = id.split('|')
    ;(out[d] ??= []).push(h)
  }
  return out
}

export function logKeys(log: Record<string, string[]>): string[] {
  return Object.entries(log).flatMap(([d, ids]) => ids.map((id) => `${d}|${id}`))
}

/** Whole-file newest-wins (settings). */
export function newest<T extends { updated: string }>(local: T, remote: T | null): T {
  if (!remote) return local
  return remote.updated > local.updated ? remote : local
}
