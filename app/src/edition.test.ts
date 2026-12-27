// The two copies of the app (edition.ts): Sahaj's Jarvis (default) and the friend's Dashboard.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { appNameOf, editionOf, featuresOf } from './editionCore'

afterEach(() => {
  vi.doUnmock('./edition')
  vi.resetModules()
})

/** Load app code as the Dashboard build would see it (VITE_EDITION=dashboard). */
function asDashboard() {
  vi.doMock('./edition', () => ({ EDITION: 'dashboard', IS_JARVIS: false, APP_NAME: appNameOf('dashboard'), FEATURES: featuresOf('dashboard') }))
}

describe('editionOf', () => {
  it('is Jarvis unless the setting says dashboard', () => {
    expect(editionOf(undefined)).toBe('jarvis')
    expect(editionOf('')).toBe('jarvis')
    expect(editionOf('jarvis')).toBe('jarvis')
    expect(editionOf('something-else')).toBe('jarvis')
    expect(editionOf('dashboard')).toBe('dashboard')
    expect(editionOf(' Dashboard \n')).toBe('dashboard')
  })
  it('names each copy', () => {
    expect(appNameOf('jarvis')).toBe('Jarvis')
    expect(appNameOf('dashboard')).toBe('Dashboard')
  })
  it('turns every personal part off for the dashboard and on for Jarvis; Discord pings are on for both', () => {
    expect(Object.values(featuresOf('jarvis')).every(Boolean)).toBe(true)
    // the friend sets up his own Discord (Settings → Alerts), so only Discord is on for him (18 Dec 2026)
    expect(featuresOf('dashboard')).toEqual({ ask: false, chat: false, discord: true, widget: false, status: false, routine: false, pinned: false, view: false, calendar: false })
  })
})

describe('the Jarvis build (no setting)', () => {
  it('keeps Sahaj’s repo, routine and categories', async () => {
    const { APP_NAME, IS_JARVIS } = await import('./edition')
    expect(APP_NAME).toBe('Jarvis')
    expect(IS_JARVIS).toBe(true)
    const { DEFAULT_REPO } = await import('./lib/sync')
    expect(DEFAULT_REPO).toBe('Godlyman132235/jarvis-data')
    const { routineBlocks } = await import('./lib/schedule')
    expect(routineBlocks('2026-12-14', 7).length).toBeGreaterThan(0)
    const { DEFAULT_SETTINGS } = await import('./lib/todo')
    expect(DEFAULT_SETTINGS.categories.map((c) => c.name)).toContain('Muay Thai')
  })
})

describe('the Dashboard build (VITE_EDITION=dashboard)', () => {
  it('never points at Sahaj’s data repo and refuses to sync without his own', async () => {
    asDashboard()
    const mem = new Map<string, string>([['jarvis.githubToken', 'github_pat_friend']])
    vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) })
    const fetchSpy = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetchSpy)
    try {
      const sync = await import('./lib/sync')
      expect(sync.DEFAULT_REPO).toBe('')
      expect(sync.getRepo()).toBe('')
      await sync.syncNow()
      expect(fetchSpy).not.toHaveBeenCalled()
      // a badly typed repo is refused too
      mem.set('jarvis.dataRepo', 'not a repo')
      await sync.syncNow()
      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('has no built-in routine and starts with general categories', async () => {
    asDashboard()
    const { routineBlocks, routineAt, blocksForDays } = await import('./lib/schedule')
    expect(routineBlocks('2026-12-14', 14)).toEqual([])
    expect(blocksForDays([], '2026-12-14', 7)).toEqual([])
    expect(routineAt(Date.parse('2026-12-15T23:00:00+08:00'))).toBeNull()
    const { DEFAULT_SETTINGS } = await import('./lib/todo')
    const names = DEFAULT_SETTINGS.categories.map((c) => c.name)
    expect(names).not.toContain('Muay Thai')
    expect(names).not.toContain('AI')
    expect(names.length).toBeGreaterThan(0)
  })
})

describe('repoLooksRight', () => {
  it('accepts owner/name only', async () => {
    const { repoLooksRight } = await import('./lib/sync')
    expect(repoLooksRight('Godlyman132235/jarvis-data')).toBe(true)
    expect(repoLooksRight('friend-name/my.data_1')).toBe(true)
    expect(repoLooksRight('')).toBe(false)
    expect(repoLooksRight('just-a-name')).toBe(false)
    expect(repoLooksRight('a/b/c')).toBe(false)
    expect(repoLooksRight('../x')).toBe(false)
    expect(repoLooksRight('owner/name?ref=x')).toBe(false)
  })
})
