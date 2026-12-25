// The chats on this device. Lists and names are always here; a chat's messages are here once it has been
// opened or written on this device. lib/sync.ts copies both to and from the data repo.
//
// Storage: one key for the lists, one per chat, so typing in one chat never rewrites another. Chats that are
// safely in the data repo may be dropped from this device to make room; unsaved ones never are.
import { useSyncExternalStore } from 'react'
import { newId } from '../lib/todo'
import { CACHES, deviceName, setState } from '../lib/store'
import { FEATURES } from '../edition'
import {
  chatOk, indexOk, isArchived, MAX_ANSWER, MAX_NAME, MAX_QUESTION, MAX_TITLE, mergeChat, mergeIndex, projectOf, QUICK, stampAfter, STARTERS, titleFrom,
  type Answer, type ChatFile, type ChatIndex, type ChatMeta, type Message, type Project,
} from './core'

export interface LocalChat {
  file: ChatFile
  /** ids of the messages known to be in the data repo; any other message still has to be sent */
  saved: string[]
}
/** What the Chats page shows. Kept here so it survives closing the page. */
export interface View {
  /** QUICK, a project id or ARCHIVED */
  place: string
  /** the open chat, NEW for a blank one, null for none */
  chat: string | null
}
export interface Chats {
  index: ChatIndex
  files: Record<string, LocalChat>
  view: View
}

export const ARCHIVED = ':archived'
export const NEW = ':new'
const INDEX_KEY = 'jarvis.chats.v1'
const CHAT_KEY = 'jarvis.chat.'
/** Characters of already-synced chats kept on this device. Browsers allow about 5 million for the whole app. */
const KEEP = 500_000

const canStore = () => typeof localStorage !== 'undefined'
const now = () => new Date().toISOString()

function read<T>(key: string, ok: (x: unknown) => x is T): T | null {
  try {
    const x: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    return ok(x) ? x : null
  } catch {
    return null
  }
}
const localOk = (x: unknown): x is LocalChat => {
  const l = x as LocalChat | null
  return !!l && Array.isArray(l.saved) && chatOk(l.file)
}
const chatKeys = () => Object.keys(localStorage).filter((k) => k.startsWith(CHAT_KEY))

function load(): Chats {
  const seed: ChatIndex = { projects: STARTERS, chats: [] }
  const files: Record<string, LocalChat> = {}
  if (!canStore()) return { index: seed, files, view: { place: QUICK, chat: null } }
  for (const k of chatKeys()) {
    const l = read(k, localOk)
    if (l) files[l.file.id] = l
  }
  return { index: mergeIndex(seed, read(INDEX_KEY, indexOk)), files, view: { place: QUICK, chat: null } }
}

let chats: Chats = load()
const listeners = new Set<() => void>()
const subscribe = (l: () => void) => {
  listeners.add(l)
  return () => void listeners.delete(l)
}
export const getChats = (): Chats => chats
export function useChats<T>(select: (c: Chats) => T): T {
  const get = () => select(chats)
  return useSyncExternalStore(subscribe, get, get)
}
function set(patch: Partial<Chats>) {
  chats = { ...chats, ...patch }
  listeners.forEach((l) => l())
}

// ---------- questions waiting for their answer ----------

/** Questions being answered right now: they are sent to the data repo together with the answer, in one save. */
const held = new Set<string>()
const unsaved = (l: LocalChat): Message[] => {
  const saved = new Set(l.saved)
  return l.file.messages.filter((m) => !saved.has(m.id) && !held.has(m.id))
}
export const isUnsaved = (l: LocalChat | undefined): boolean => !!l && unsaved(l).length > 0
/** Chats with something the data repo doesn't have yet. */
export const unsavedChats = (): string[] => Object.keys(chats.files).filter((id) => isUnsaved(chats.files[id]))
/** This device's copy as it should be sent: without a question that is still being answered. */
export function sendable(id: string): ChatFile | null {
  const f = chats.files[id]?.file
  return f ? { ...f, messages: f.messages.filter((m) => !held.has(m.id)) } : null
}

// ---------- storage ----------

/** Drop synced chats, longest unused first, until at most `keep` characters of them are left. */
function makeRoom(keep: number) {
  const last = (id: string) => chats.index.chats.find((c) => c.id === id)?.last ?? ''
  const synced = chatKeys()
    .map((k) => ({ k, id: k.slice(CHAT_KEY.length), size: localStorage.getItem(k)?.length ?? 0 }))
    .filter(({ id }) => chats.files[id]?.file.messages.every((m) => chats.files[id].saved.includes(m.id)))
    .sort((a, b) => (last(a.id) < last(b.id) ? 1 : -1))
  let used = 0
  for (const { k, size } of synced) {
    used += size
    if (used > keep) localStorage.removeItem(k)
  }
}

function write(key: string, value: unknown) {
  if (!canStore()) return
  const text = JSON.stringify(value)
  const attempts = [() => {}, () => makeRoom(0), () => CACHES.forEach((k) => localStorage.removeItem(k))]
  for (const prepare of attempts) {
    try {
      prepare()
      localStorage.setItem(key, text)
      return
    } catch {
      /* full: make room, then try again */
    }
  }
  // still full: it stays in memory and still syncs, but say so
  window.dispatchEvent(new CustomEvent('jarvis:storage-full'))
}

/** Another tab may have written since, so both savers join with what is stored instead of replacing it. */
function saveIndex(next: ChatIndex) {
  const index = mergeIndex(next, canStore() ? read(INDEX_KEY, indexOk) : null)
  set({ index })
  write(INDEX_KEY, index)
}
function saveChat(id: string, next: LocalChat) {
  const stored = canStore() ? read(CHAT_KEY + id, localOk) : null
  const l: LocalChat = stored ? { file: mergeChat(next.file, stored.file), saved: [...new Set([...next.saved, ...stored.saved])] } : next
  set({ files: { ...chats.files, [id]: l } })
  write(CHAT_KEY + id, l)
  if (canStore()) makeRoom(KEEP)
}

/** Tell the sync loop there is something to send (it waits 2 s, and retries when back online). */
const queueSync = () => setState(() => ({}))

// ---------- projects ----------

export function addProject(name: string): Project | null {
  const n = name.trim().slice(0, MAX_NAME)
  if (!n) return null
  const at = now()
  const p: Project = { id: newId('g'), name: n, instructions: '', tickers: [], documents: [], archived: false, created: at, updated: at }
  saveIndex({ ...chats.index, projects: [...chats.index.projects, p] })
  queueSync()
  return p
}

export function updateProject(id: string, patch: Partial<Pick<Project, 'name' | 'archived'>>): void {
  const name = patch.name?.trim().slice(0, MAX_NAME)
  if (patch.name !== undefined && !name) return
  saveIndex({
    ...chats.index,
    projects: chats.index.projects.map((p) => (p.id === id ? { ...p, ...patch, ...(name ? { name } : {}), updated: stampAfter(p.updated) } : p)),
  })
  queueSync()
}

// ---------- chats ----------

const metaOf = (id: string): ChatMeta | undefined => chats.index.chats.find((c) => c.id === id)

/** Rename, move to another project, archive or bring back. */
export function updateChat(id: string, patch: Partial<Pick<ChatMeta, 'title' | 'project' | 'archived'>>): void {
  const title = patch.title?.trim().slice(0, MAX_TITLE)
  if (patch.title !== undefined && !title) return
  saveIndex({
    ...chats.index,
    chats: chats.index.chats.map((c) => (c.id === id ? { ...c, ...patch, ...(title ? { title } : {}), updated: stampAfter(c.updated) } : c)),
  })
  queueSync()
}

/** Bring an archived chat back, and its project too if that was archived. */
export function restoreChat(id: string): void {
  const c = metaOf(id)
  if (!c) return
  if (projectOf(chats.index, c.project)?.archived) updateProject(c.project, { archived: false })
  if (c.archived) updateChat(id, { archived: false })
}

/** Always after the last message, so a reply never sorts above it (two in one moment, or a clock that is behind). */
const nextAt = (id: string) => stampAfter(metaOf(id)?.last ?? new Date(0).toISOString())

function append(id: string, m: Message) {
  const meta = metaOf(id)
  if (!meta) return
  const old = chats.files[id] ?? { file: { id, created: meta.created, messages: [] }, saved: [] }
  saveChat(id, { ...old, file: { ...old.file, messages: [...old.file.messages, m] } })
  saveIndex({ ...chats.index, chats: chats.index.chats.map((c) => (c.id === id && Date.parse(m.at) > Date.parse(c.last) ? { ...c, last: m.at } : c)) })
}

/** Start a chat with its first question. A blank chat is never saved. */
export function startChat(place: string, text: string, opts?: { hold?: boolean }): string | null {
  if (!questionFits(text)) return null
  const at = now()
  const project = projectOf(chats.index, place) ? place : QUICK
  const c: ChatMeta = { id: newId('c'), title: titleFrom(text), project, folder: project, archived: false, created: at, updated: at, last: at }
  saveIndex({ ...chats.index, chats: [...chats.index.chats, c] })
  ask(c.id, text, opts)
  return c.id
}

export const questionFits = (text: string): boolean => !!text.trim() && text.trim().length <= MAX_QUESTION

/**
 * Add a question. `hold` is for a connected brain: the question stays on this device until finishAnswer()
 * (or releaseQuestion() when no answer came), so a question and its answer are one save.
 */
export function ask(id: string, text: string, { hold = false } = {}): string | null {
  if (!questionFits(text) || !metaOf(id)) return null
  const m: Message = { id: newId('m'), role: 'user', text: text.trim(), at: nextAt(id), device: deviceName() }
  if (hold) held.add(m.id)
  append(id, m)
  if (!hold) queueSync()
  return m.id
}

/** Save a finished answer: `text` is the short one (a few lines), `full` the explanation behind More. With the model that wrote it and where its figures came from. Never call this per word. */
export function finishAnswer(id: string, questionId: string, a: Pick<Answer, 'text' | 'full' | 'model' | 'sources'>): void {
  held.delete(questionId)
  const full = a.full?.trim() ? { full: a.full.slice(0, MAX_ANSWER) } : {}
  append(id, { id: newId('m'), role: 'assistant', text: a.text.slice(0, MAX_ANSWER), ...full, at: nextAt(id), model: a.model, sources: a.sources })
  queueSync()
}

/** No answer came: save the question on its own. */
export function releaseQuestion(questionId: string): void {
  if (held.delete(questionId)) queueSync()
}

// ---------- what the page shows ----------

export function setView(patch: Partial<View>): void {
  set({ view: { ...chats.view, ...patch } })
}
/** Show this chat, in the place it belongs to. */
export function viewChat(id: string): void {
  const c = metaOf(id)
  if (!c) return
  const place = isArchived(chats.index, c) ? ARCHIVED : projectOf(chats.index, c.project) ? c.project : QUICK
  setView({ place, chat: id })
}

/** For Settings → Data → backup: the lists, and the chats that are on this device. */
export const chatsBackup = () => (FEATURES.chat ? { chats: { ...chats.index, files: Object.values(chats.files).map((l) => l.file) } } : {})

// ---------- from the data repo (lib/sync.ts) ----------

export function adoptIndex(ix: ChatIndex): void {
  const next = mergeIndex(chats.index, ix)
  if (JSON.stringify(next) !== JSON.stringify(chats.index)) saveIndex(next)
}
/** `file` is what the data repo holds now. Messages typed meanwhile stay, and stay unsaved. */
export function adoptChat(file: ChatFile): void {
  const old = chats.files[file.id]
  const saved = file.messages.map((m) => m.id)
  if (old && old.saved.length === saved.length && old.file.messages.length === saved.length && saved.every((id) => old.saved.includes(id))) return
  saveChat(file.id, { file: old ? mergeChat(old.file, file) : file, saved })
}
