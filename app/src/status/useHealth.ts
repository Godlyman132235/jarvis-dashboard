// The status board in the app: reads the same files the jobs and Jarvis read (jarvis-data),
// every 2 minutes while visible, and works out each part's status with healthOf().
import { useEffect, useSyncExternalStore } from 'react'
import { gatherHealth, healthOf, type Health, type Reader } from '../lib/health'
import { getToken, listDir, readFile, readText } from '../lib/sync'
import { DATA_REPO_WORD } from '../edition'

export const reader: Reader = {
  json: async <T>(p: string) => (await readFile<T>(p)).data,
  text: (p: string) => readText(p),
  list: (d: string) => listDir(d),
}

interface State {
  health: Health | null
  checked: string | null
  error: string | null
}
let state: State = { health: null, checked: null, error: null }
const ls = new Set<() => void>()
let running: Promise<void> | null = null
let last = 0

export function refreshHealth(): Promise<void> {
  if (running) return running
  last = Date.now()
  running = (async () => {
    try {
      if (!getToken()) {
        state = { health: null, checked: new Date().toISOString(), error: `Connect ${DATA_REPO_WORD} in Settings → Sync to see the status of each part.` }
      } else {
        const inputs = await gatherHealth(reader)
        state = { health: healthOf(inputs), checked: new Date().toISOString(), error: null }
      }
    } catch (e) {
      state = { ...state, error: (e as Error).message, checked: new Date().toISOString() }
    } finally {
      running = null
      ls.forEach((l) => l())
    }
  })()
  return running
}

export function useHealth(): State {
  useEffect(() => {
    if (Date.now() - last > 60_000) void refreshHealth()
    const t = window.setInterval(() => document.visibilityState === 'visible' && void refreshHealth(), 120_000)
    return () => window.clearInterval(t)
  }, [])
  return useSyncExternalStore((l) => (ls.add(l), () => ls.delete(l)), () => state)
}
