// Sync with the private jarvis-data repo through the GitHub REST API.
// Re-read before write, three-way item merge, newest wins (00-core B2).
// The token is typed once per device and kept only in this browser's storage
// (macOS Keychain arrives with the Mac app in Phase 8). It never goes in the repo.
import { useSyncExternalStore } from 'react'
import type { Habit, HabitLog } from './habits'
import { logKeys, mergeItems, mergeLog, newest } from './merge'
import { getState, setState, subscribe, syncRoutineEdits, type Req } from './store'
import type { Todo, TodoSettings } from './todo'
import { migrateSeries, type Block, type Mark, type Pin, type RoutineEdit, type SchedCategory, type TemplateItem } from './schedule'
import type { Lot } from './market'
import { normWatch, type WatchItem } from './watchlist'
import type { AlertSettings } from './alerts'
import type { Term } from './quiet'
import { chatOk, chatPath, indexOk, mergeChat, mergeIndex, type ChatFile, type ChatIndex } from '../chat/core'
import { adoptChat, adoptIndex, getChats, sendable, unsavedChats } from '../chat/store'
import { FEATURES, IS_JARVIS } from '../edition'
import { decisionsOk, mergeDecisions, type Decision } from '../finance/decisions'
import { limitsOk, mergeLimits, type Limits } from '../finance/limits'
import { fileOk, mergeFile, type WidgetFile } from '../finance/widgets/core'

const EPOCH = new Date(0).toISOString()
/** Old files had categories without id/updated: give them stable ones so they merge item by item. */
const normCats = (l: SchedCategory[] | null) =>
  (l ?? []).map((c) => ({ ...c, id: c.id ?? c.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), updated: c.updated ?? EPOCH }))
const normTpl = (l: TemplateItem[] | null) => (l ?? []).map((t) => ({ ...t, updated: t.updated ?? EPOCH }))

const TOKEN_KEY = 'jarvis.githubToken'
const REPO_KEY = 'jarvis.dataRepo'
// the friend's copy has no default: he types his own repo, so it can never point at Sahaj's
export const DEFAULT_REPO = IS_JARVIS ? 'Godlyman132235/jarvis-data' : ''
/** owner/name, as GitHub writes it */
export const repoLooksRight = (repo: string) => /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repo)

export type SyncStatus =
  | { kind: 'off' }
  | { kind: 'syncing' }
  | { kind: 'synced'; at: string }
  | { kind: 'offline' }
  | { kind: 'error'; message: string }

let status: SyncStatus = { kind: 'off' }
const statusListeners = new Set<() => void>()
function setStatus(s: SyncStatus) {
  status = s
  statusListeners.forEach((l) => l())
}
export function useSyncStatus(): SyncStatus {
  return useSyncExternalStore(
    (l) => {
      statusListeners.add(l)
      return () => statusListeners.delete(l)
    },
    () => status,
    () => status, // tests render to plain HTML
  )
}

export function getToken(): string {
  return localStorage.getItem(TOKEN_KEY) ?? ''
}
export function getRepo(): string {
  return localStorage.getItem(REPO_KEY) || DEFAULT_REPO
}
export function saveConnection(token: string, repo: string): void {
  if (token) localStorage.setItem(TOKEN_KEY, token.trim())
  else localStorage.removeItem(TOKEN_KEY)
  localStorage.setItem(REPO_KEY, repo.trim() || DEFAULT_REPO)
  setStatus(token ? { kind: 'syncing' } : { kind: 'off' })
  if (token) void syncNow()
}

// ---------- GitHub contents API ----------

class Conflict extends Error {}

function b64encode(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}
function b64decode(b64: string): string {
  const bin = atob(b64.replace(/\n/g, ''))
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
}

async function gh(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`https://api.github.com/repos/${getRepo()}/contents/${path}`, {
    ...init,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${getToken()}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.headers ?? {}),
    },
  })
}

// Conditional reads: an unchanged file answers 304, which GitHub does not count against the
// hourly limit (the sync loop reads ~14 files every 45 s).
const etags = new Map<string, { etag: string; data: unknown; sha: string | null }>()

export async function readFile<T>(path: string): Promise<{ data: T | null; sha: string | null }> {
  const prev = etags.get(path)
  const res = await gh(path, prev ? { headers: { 'If-None-Match': prev.etag } } : {})
  if (res.status === 304 && prev) return { data: prev.data as T, sha: prev.sha }
  if (res.status === 404) {
    etags.delete(path)
    return { data: null, sha: null }
  }
  if (res.status === 401) throw new Error('GitHub token was refused. Paste a new one in Settings → Sync.')
  if (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000
    throw new Error(`GitHub's hourly limit was reached; syncing resumes at ${new Date(reset).toLocaleTimeString('en-AU', { timeZone: 'Australia/Perth', hour: 'numeric', minute: '2-digit' })} Perth time.`)
  }
  if (!res.ok) throw new Error(`Couldn't read ${path} (GitHub ${res.status}).`)
  const body = await res.json()
  let text: string
  if (!body.content && body.size > 0) {
    // files over 1 MB come back without content: fetch the raw file (the sha above stays valid)
    const raw = await gh(path, { headers: { Accept: 'application/vnd.github.raw' } })
    if (!raw.ok) throw new Error(`Couldn't read ${path} (GitHub ${raw.status}).`)
    text = await raw.text()
  } else text = b64decode(body.content)
  const data = JSON.parse(text) as T
  const etag = res.headers.get('etag')
  if (etag) etags.set(path, { etag, data, sha: body.sha })
  return { data, sha: body.sha }
}

export async function listDir(path: string): Promise<string[]> {
  const res = await gh(path)
  if (res.status === 404) return []
  if (!res.ok) throw new Error(`Couldn't list ${path} (GitHub ${res.status}).`)
  const body = (await res.json()) as { name: string; type: string }[]
  return Array.isArray(body) ? body.filter((x) => x.type === 'file').map((x) => x.name) : []
}

async function writeFile(path: string, data: unknown, sha: string | null, compact = false): Promise<void> {
  const res = await gh(path, {
    method: 'PUT',
    body: JSON.stringify({
      message: `app: update ${path}`,
      content: b64encode((compact ? JSON.stringify(data) : JSON.stringify(data, null, 2)) + '\n'),
      ...(sha ? { sha } : {}),
    }),
  })
  if (res.status === 409 || res.status === 422) throw new Conflict(path)
  if (!res.ok) throw new Error(`Couldn't save ${path} (GitHub ${res.status}).`)
  etags.delete(path)
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** alerts/settings.json is whole-file newest-wins. A device that never changed it does not create the file. */
const mergeAlertSettings = (local: AlertSettings, remote: AlertSettings | null): AlertSettings | null => {
  if (!remote) return Date.parse(local.updated ?? '') > 0 ? local : null
  return (remote.updated ?? '') > (local.updated ?? '') ? remote : local
}

/** A text file, read raw (snapshot.md). Missing → null. */
export async function readText(path: string): Promise<string | null> {
  const res = await gh(path, { headers: { Accept: 'application/vnd.github.raw' } })
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`Couldn't read ${path} (GitHub ${res.status}).`)
  return res.text()
}

/**
 * Whole-file write with a fresh read first (widget.json). `next(current)` returns the file to
 * write, or null to leave it alone (e.g. only the time changed). Retries a write race twice.
 */
export async function writeWhole<T>(path: string, next: (current: T | null) => T | null): Promise<'written' | 'unchanged'> {
  for (let attempt = 0; ; attempt++) {
    const { data, sha } = await readFile<T>(path)
    const out = next(data)
    if (out === null) return 'unchanged'
    try {
      await writeFile(path, out, sha, true)
      return 'written'
    } catch (e) {
      if (e instanceof Conflict && attempt < 2) continue
      throw e
    }
  }
}

/** Save a new text file (a card). A file that is already there is left as it is. */
export async function createText(path: string, text: string): Promise<void> {
  if (!getToken()) throw new Error('Sync is off, so there is nowhere to save it. Turn it on in Settings → Sync.')
  const res = await gh(path, { method: 'PUT', body: JSON.stringify({ message: `app: add ${path}`, content: b64encode(text) }) })
  if (res.ok) return
  if ((res.status === 409 || res.status === 422) && (await readText(path)) !== null) return
  throw new Error(`Couldn't save ${path} (GitHub ${res.status}).`)
}

/** Read, merge, write back if changed. Retries once on a write race. */
async function syncFile<T>(path: string, merge: (remote: T | null) => T): Promise<T>
async function syncFile<T>(path: string, merge: (remote: T | null) => T | null): Promise<T | null>
async function syncFile<T>(path: string, merge: (remote: T | null) => T | null): Promise<T | null> {
  for (let attempt = 0; ; attempt++) {
    const { data, sha } = await readFile<T>(path)
    const merged = merge(data)
    if (same(merged, data)) return merged
    try {
      await writeFile(path, merged, sha)
      return merged
    } catch (e) {
      if (e instanceof Conflict && attempt < 2) continue
      throw e
    }
  }
}

// ---------- requests: one file each, so phone and Mac never clash ----------

type ReqFile = Omit<Req, 'synced'>
const toFile = ({ synced: _s, ...r }: Req): ReqFile => r

async function syncRequests(): Promise<void> {
  // 1. send asks typed on this device (offline ones included)
  for (const r of getState().requests.filter((x) => !x.synced)) {
    try {
      await writeFile(`requests/${r.id}.json`, toFile(r), null)
    } catch (e) {
      if (!(e instanceof Conflict)) throw e // Conflict = already there from an earlier try
    }
    setState((s) => ({ requests: s.requests.map((x) => (x.id === r.id ? { ...x, synced: true } : x)) }), false)
  }
  // 2. pick up answers, and asks made on other devices
  const names = (await listDir('requests')).filter((n) => /^r[0-9a-z]+\.json$/.test(n))
  const remoteIds = new Set(names.map((n) => n.slice(0, -5)))
  const local = new Map(getState().requests.map((r) => [r.id, r]))
  const fetched: Req[] = []
  // side by side; one unreadable file is skipped instead of stopping the whole sync
  await Promise.all([...remoteIds].map(async (id) => {
    const mine = local.get(id)
    if (mine && mine.status === 'done') return
    try {
      const { data } = await readFile<ReqFile>(`requests/${id}.json`)
      if (data) fetched.push({ ...data, doneAt: data.doneAt ?? null, result: data.result ?? null, synced: true })
    } catch (e) {
      // a broken file is skipped; a refused token or the hourly limit is still shown
      if (/token was refused|hourly limit/.test((e as Error).message)) throw e
    }
  }))
  setState((s) => {
    const byId = new Map(s.requests.map((r) => [r.id, r]))
    for (const r of fetched) byId.set(r.id, r)
    // a synced ask that is gone from jarvis-data was cleared there; drop it here too
    const kept = [...byId.values()].filter((r) => !r.synced || remoteIds.has(r.id))
    return { requests: kept.sort((a, b) => (a.created < b.created ? -1 : 1)) }
  }, false)
}

// ---------- chats: one file each, read only when opened (chat/core.ts has the shapes) ----------

/** A file with a shape this app doesn't know is reported and left as it is, never written over. */
function sound<T>(path: string, data: T | null, ok: (x: unknown) => boolean): T | null {
  if (data !== null && !ok(data)) throw new Error(`${path} doesn't look right, so it was left alone. Nothing on this device was lost.`)
  return data
}

/** Join this device's copy of one chat with the data repo's. 'missing' = neither has it. */
export async function syncChat(id: string): Promise<'ok' | 'missing'> {
  const meta = getChats().index.chats.find((c) => c.id === id)
  if (!meta) return 'missing'
  const path = chatPath(meta)
  const file = await syncFile<ChatFile>(path, (r) => {
    const remote = sound(path, r, chatOk)
    const mine = sendable(id) // read here, not before: a retry must include what was typed meanwhile
    return mine?.messages.length ? mergeChat(mine, remote) : remote
  })
  if (!file) return getChats().files[id] ? 'ok' : 'missing'
  adoptChat(file)
  return 'ok'
}

async function syncChats(): Promise<void> {
  // one after another: GitHub refuses two writes to the same repo at the same moment
  const open = getChats().view.chat
  let failed: unknown = null
  // lists first, so a chat started on another device is known before it is opened
  adoptIndex(await syncFile<ChatIndex>('chats/projects.json', (r) => mergeIndex(getChats().index, sound('chats/projects.json', r, indexOk))))
  for (const id of new Set([...unsavedChats(), ...(open ? [open] : [])])) {
    try {
      await syncChat(id)
    } catch (e) {
      failed ??= e // one bad chat file must not hold back the others
    }
  }
  if (failed) throw failed
}

// ---------- pinned widgets: one file, joined record by record and part by part (finance/widgets/core.ts) ----------

async function syncWidgets(): Promise<void> {
  const file = await syncFile<WidgetFile>('portfolio/widgets.json', (r) => {
    const remote = sound('portfolio/widgets.json', r, fileOk)
    const mine = getState().widgets // read here, not before: a retry must include what he moved meanwhile
    return remote || mine.widgets.length ? mergeFile(mine, remote) : null // no widgets yet: don't make the file
  })
  if (file) setState((s) => ({ widgets: keep(s.widgets, mergeFile(s.widgets, file)) }), false)
}

// ---------- his own limits: whole file, newest wins (finance/limits.ts) ----------

async function syncLimits(): Promise<void> {
  const file = await syncFile<Limits>('portfolio/limits.json', (r) => mergeLimits(getState().limits, sound('portfolio/limits.json', r, limitsOk)))
  if (file) setState((s) => ({ limits: keep(s.limits, mergeLimits(s.limits, file) ?? s.limits) }), false)
}

// ---------- the decision journal: joined record by record (finance/decisions.ts) ----------

async function syncDecisions(): Promise<void> {
  const file = await syncFile<Decision[]>('portfolio/decisions.json', (r) => {
    const remote = sound('portfolio/decisions.json', r, decisionsOk)
    const mine = getState().decisions
    return remote || mine.length ? mergeDecisions(mine, remote) : null // none yet: don't make the file
  })
  if (file) setState((s) => ({ decisions: keep(s.decisions, mergeDecisions(s.decisions, file)) }), false)
}

// ---------- the sync loop ----------

/** The old value when the new one has the same content (same JSON), else the new one. */
function keep<T>(old: T, next: T): T {
  return old === next || JSON.stringify(old) === JSON.stringify(next) ? old : next
}

let running: Promise<void> | null = null

export function syncNow(): Promise<void> {
  if (!getToken()) {
    setStatus({ kind: 'off' })
    return Promise.resolve()
  }
  if (!repoLooksRight(getRepo())) {
    setStatus({ kind: 'error', message: 'Type your data repo as your-name/repo-name in Settings → Sync.' })
    return Promise.resolve()
  }
  if (!navigator.onLine) {
    setStatus({ kind: 'offline' })
    return Promise.resolve()
  }
  if (running) return running
  running = (async () => {
    setStatus({ kind: 'syncing' })
    const startRev = getState().rev
    const s = getState()
    try {
      // independent files: read/merge/write them side by side, not one after another
      const [todos, settings, habits, log, blocks, schedCats, pins, marks, template, lots, watch, alertSettings, terms, routineEdits] = await Promise.all([
        syncFile<Todo[]>('todos/items.json', (r) => mergeItems(s.todos, r ?? [], s.base.todos)),
        syncFile<TodoSettings>('todos/settings.json', (r) => newest(s.settings, r)),
        syncFile<Habit[]>('habits/habits.json', (r) => mergeItems(s.habits, r ?? [], s.base.habits)),
        syncFile<HabitLog>('habits/log.json', (r) => mergeLog(s.log, r ?? {}, s.base.log)),
        // older copied-out repeats (from any device or Jarvis) collapse to one rule before merging
        syncFile<Block[]>('schedule/blocks.json', (r) => migrateSeries(mergeItems(migrateSeries(s.blocks), migrateSeries(r ?? []), s.base.blocks))),
        syncFile<SchedCategory[]>('schedule/categories.json', (r) =>
          mergeItems(normCats(s.schedCats) as (SchedCategory & { id: string })[], normCats(r), s.base.schedCats),
        ),
        syncFile<Pin[]>('schedule/pins.json', (r) => mergeItems(s.pins, r ?? [], s.base.pins)),
        syncFile<Mark[]>('schedule/marks.json', (r) => mergeItems(s.marks, r ?? [], s.base.marks)),
        syncFile<TemplateItem[]>('schedule/template.json', (r) => mergeItems(normTpl(s.template), normTpl(r), s.base.template)),
        syncFile<Lot[]>('holdings/lots.json', (r) => mergeItems(s.lots, r ?? [], s.base.lots)),
        syncFile<WatchItem[]>('watchlist.json', (r) => mergeItems(s.watch, normWatch(r), s.base.watch)),
        syncFile<AlertSettings>('alerts/settings.json', (r) => mergeAlertSettings(s.alertSettings, r)),
        syncFile<(Term & { id: string })[]>('schedule/terms.json', (r) => mergeItems(s.terms as (Term & { id: string })[], r ?? [], s.base.terms)),
        syncFile<RoutineEdit[]>('schedule/routine.json', (r) => mergeItems(s.routineEdits, r ?? [], s.base.routineEdits)),
      ])
      const at = new Date().toISOString()
      setState((cur) => {
        // edits made while we were syncing stay queued for the next round
        // (and the base stays as it was, so nothing fetched this round looks "deleted here")
        if (cur.rev !== startRev) return { lastSync: at }
        // unchanged lists keep their old object, so screens and the reminder planner don't redo work every 45 s
        return {
          todos: keep(cur.todos, todos),
          settings: keep(cur.settings, settings),
          habits: keep(cur.habits, habits),
          log: keep(cur.log, log),
          blocks: keep(cur.blocks, blocks),
          schedCats: keep(cur.schedCats, schedCats),
          pins: keep(cur.pins, pins),
          marks: keep(cur.marks, marks),
          template: keep(cur.template, template),
          lots: keep(cur.lots, lots),
          watch: keep(cur.watch, watch),
          alertSettings: keep(cur.alertSettings, alertSettings ?? cur.alertSettings),
          terms: keep(cur.terms, terms),
          routineEdits: keep(cur.routineEdits, routineEdits),
          base: {
            todos: todos.map((t) => t.id),
            habits: habits.map((h) => h.id),
            log: logKeys(log),
            blocks: blocks.map((b) => b.id),
            schedCats: schedCats.map((c) => c.id!),
            pins: pins.map((p) => p.id),
            marks: marks.map((m) => m.id),
            template: template.map((t) => t.id),
            lots: lots.map((l) => l.id),
            watch: watch.map((w) => w.id),
            terms: terms.map((t) => t.id),
            routineEdits: routineEdits.map((e) => e.id),
          },
          lastSync: at,
          syncedRev: cur.rev,
        }
      }, false)
      // a routine change made on another device moves the routine blocks saved here too
      syncRoutineEdits()
      // asks to Jarvis after the main data, so a problem there never holds back everything else
      // (and a widgets problem never holds back the asks and chats: it is reported after them)
      let widgetsFailed: unknown = null
      if (FEATURES.pinned) await syncWidgets().catch((e: unknown) => (widgetsFailed = e))
      if (FEATURES.pinned) await syncDecisions().catch((e: unknown) => (widgetsFailed ??= e))
      if (FEATURES.view) await syncLimits().catch((e: unknown) => (widgetsFailed ??= e))
      if (FEATURES.ask) await syncRequests()
      if (FEATURES.chat) await syncChats()
      if (widgetsFailed) throw widgetsFailed
      setStatus({ kind: 'synced', at })
    } catch (e) {
      setStatus(navigator.onLine ? { kind: 'error', message: (e as Error).message } : { kind: 'offline' })
    } finally {
      running = null
    }
  })()
  return running
}

/** Start background sync: on load, after edits (2 s debounce), every 45 s while visible, and when back online. */
export function startSync(): () => void {
  let timer: number | undefined
  const kick = () => {
    window.clearTimeout(timer)
    timer = window.setTimeout(() => void syncNow(), 2000)
  }
  const unsub = subscribe(() => {
    const s = getState()
    if (s.rev !== s.syncedRev) {
      if (!navigator.onLine && getToken()) setStatus({ kind: 'offline' })
      kick()
    }
  })
  const every = window.setInterval(() => {
    if (document.visibilityState === 'visible') void syncNow()
  }, 45000)
  const online = () => void syncNow()
  const offline = () => getToken() && setStatus({ kind: 'offline' })
  window.addEventListener('online', online)
  window.addEventListener('offline', offline)
  document.addEventListener('visibilitychange', online)
  void syncNow()
  return () => {
    unsub()
    window.clearInterval(every)
    window.clearTimeout(timer)
    window.removeEventListener('online', online)
    window.removeEventListener('offline', offline)
    document.removeEventListener('visibilitychange', online)
  }
}
