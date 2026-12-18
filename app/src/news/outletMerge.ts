// How the news job keeps jarvis-data's news/outlets.json in step with jobs/news-outlets.json (plain, no I/O).
import type { Outlet } from './core'

/** Seed outlets that jarvis-data does not have yet, and ones the seed re-checked after jarvis-data's copy. */
export function outletChanges(have: Outlet[], seed: Outlet[]): { missing: Outlet[]; refreshed: Outlet[] } {
  const byId = new Map(have.map((h) => [h.id, h]))
  return {
    missing: seed.filter((s) => !byId.has(s.id)),
    refreshed: seed.filter((s) => byId.has(s.id) && (s.checked ?? '') > (byId.get(s.id)!.checked ?? '')),
  }
}

/** jarvis-data's outlets with new seed outlets added and re-checked ones replaced by the seed's copy. */
export function mergeOutlets(cur: Outlet[], seed: Outlet[]): Outlet[] {
  const { missing, refreshed } = outletChanges(cur, seed)
  const fresh = new Map(refreshed.map((s) => [s.id, s]))
  return [...cur.filter((c) => c.id).map((c) => fresh.get(c.id) ?? c), ...missing]
}
