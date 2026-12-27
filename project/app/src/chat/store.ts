// The chats on this device. Lists and names are always here; a chat's messages are here once it has been
// opened or written on this device. lib/sync.ts copies both to and from the data repo.
//
// Storage: one key for the lists, one per chat, so typing in one chat never rewrites another. Chats that are
// safely in the data repo may be dropped from this device to make room; unsaved ones never are.
import { useSyncExternalStore } from 'react'
import { newId } from '../lib/todo'
import { addRequest, CACHES, deviceName, getState, setState, subscribe as onAppChange } from '../lib/store'
import { FEATURES } from '../edition'
import {
  chatOk, fitAttached, indexOk, isArchived, MAX_ANSWER, MAX_NAME, MAX_QUESTION, MAX_TITLE, mergeChat, mergeIndex, projectOf, QUICK, stampAfter, STARTERS, titleFrom,
  type Answer, type Attached, type ChatFile, type ChatIndex, type ChatMeta, type Message, type Project, type Source,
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
  /** the panel above the Ask bar: null = closed, LIST = recent chats and requests, else the chat it shows */
  quick: string | null
  /** chats a brain is answering right now */
  answering: string[]
  /** the answer being written, per chat: on screen only, saved once it is finished */
  live: Record<string, Live>
  /** why the last question of a chat got no answer, and what can be done; gone after a restart */
  stopped: Record<string, Stopped>
  /** the AI Assistant on this Mac (mac.ts). 'none': this device has no door to it (the website, a phone) */
  door: 'none' | 'ready' | 'closed' | 'version'
}

export interface Live {
  /** the id the finished answer will be saved under */
  id: string
  text: string
  /** "Reading the news…" */
  doing?: string
  sources?: Source[]
}
/** One paid answer: which model, and the most it can cost in US dollars. */
export interface PaidOffer {
  model: string
  name: string
  most: number
}
export interface Stopped {
  message: string
  offer?: PaidOffer
}

export const ARCHIVED = ':archived'
export const NEW = ':new'
export const LIST = ':list'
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
  const idle = { view: { place: QUICK, chat: null }, quick: null, answering: [], live: {}, stopped: {}, door: 'none' as const }
  const seed: ChatIndex = { projects: STARTERS, chats: [] }
  const files: Record<string, LocalChat> = {}
  if (!canStore()) return { index: seed, files, ...idle }
  for (const k of chatKeys()) {
    const l = read(k, localOk)
    if (l) files[l.file.id] = l
  }
  return { index: mergeIndex(seed, read(INDEX_KEY, indexOk)), files, ...idle }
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
export function startChat(place: string, text: string, opts?: AskOptions): string | null {
  if (!questionFits(text)) return null
  const at = now()
  const project = projectOf(chats.index, place) ? place : QUICK
  const c: ChatMeta = { id: newId('c'), title: titleFrom(text), project, folder: project, archived: false, created: at, updated: at, last: at }
  saveIndex({ ...chats.index, chats: [...chats.index.chats, c] })
  ask(c.id, text, opts)
  return c.id
}

export const questionFits = (text: string): boolean => !!text.trim() && text.trim().length <= MAX_QUESTION

/** `asked`: it also goes on the requests list, and the question keeps a note of that. */
export interface AskOptions {
  hold?: boolean
  asked?: boolean
  attached?: Attached[]
}

/**
 * Add a question. `hold` is for a connected brain: the question stays on this device until finishAnswer()
 * (or releaseQuestion() when no answer came), so a question and its answer are one save.
 */
export function ask(id: string, text: string, { hold = false, asked = false, attached = [] }: AskOptions = {}): string | null {
  if (!questionFits(text) || !metaOf(id)) return null
  const goes = fitAttached(attached, text.trim()).fits // the same cut as the preview made
  const m: Message = { id: newId('m'), role: 'user', text: text.trim(), at: nextAt(id), device: deviceName(), ...(asked ? { asked: true as const } : {}), ...(goes.length ? { attached: goes } : {}) }
  if (hold) held.add(m.id)
  append(id, m)
  if (!hold) queueSync()
  return m.id
}

/** Save a finished answer: `text` is the short one (a few lines), `full` the explanation behind More. With the model that wrote it and where its figures came from. Never call this per word. */
export function finishAnswer(id: string, questionId: string, a: Pick<Answer, 'text' | 'full' | 'model' | 'sources'>, answerId = newId('m')): void {
  held.delete(questionId)
  const full = a.full?.trim() ? { full: a.full.slice(0, MAX_ANSWER) } : {}
  append(id, { id: answerId, role: 'assistant', text: a.text.slice(0, MAX_ANSWER), ...full, at: nextAt(id), model: a.model, sources: a.sources })
  queueSync()
}

/** No answer came: save the question on its own. */
export function releaseQuestion(questionId: string): void {
  if (held.delete(questionId)) queueSync()
}

// ---------- sending, and whoever answers ----------

export type Finished = Pick<Answer, 'text' | 'full' | 'model' | 'sources'> & {
  /** he stopped it: what had arrived is kept, and marked as cut short */
  cut?: boolean
}
export interface AnswerHelp {
  /** the id the finished answer will be saved under */
  answer: string
  /** aborted when he taps Stop: finish at once with what there is */
  signal: AbortSignal
  /** show the words written so far, or what is being looked up */
  show: (text: string, doing?: string, sources?: Source[]) => void
  /** set only when he tapped the paid button, for this one answer */
  paid?: PaidOffer
}
/** Throw this to say why there is no answer. `toMac`: file the question for the Mac straight away. */
export class NoAnswer extends Error {
  readonly offer?: PaidOffer
  readonly toMac: boolean
  constructor(message: string, { offer, toMac = false }: { offer?: PaidOffer; toMac?: boolean } = {}) {
    super(message)
    this.offer = offer
    this.toMac = toMac
  }
}
/** Answers the last question of a chat: on the website phone.ts (App.tsx connects it), in the Mac app the AI Assistant (mac.ts). */
export type Brain = (file: ChatFile, help: AnswerHelp) => Promise<Finished>
let brain: Brain | null = null
export function connectBrain(b: Brain | null): void {
  brain = b
  set({}) // the page says whether anyone answers
}
export const setDoor = (door: Chats['door']): void => {
  if (door !== chats.door) set({ door })
}

/** Text typed but not sent, per chat (or per place for a blank chat), so looking at another chat never loses it. */
export const drafts = new Map<string, string>()

/**
 * Send from the bar or the page: into chat `id`, or a new one in `place`. The answer is saved to that chat by the
 * store, whatever is on screen by then. null = nothing was saved (too long, or that chat is still being answered).
 */
export function sendQuestion(id: string | null, place: string, text: string, { asked = false, attached = [] as Attached[] } = {}): string | null {
  if (id && chats.answering.includes(id)) return null
  const answerer = brain
  const opts = { hold: !!answerer, asked, attached }
  const chat = id ? (ask(id, text, opts) ? id : null) : startChat(place, text, opts)
  if (chat && answerer) void answer(answerer, chat, chats.files[chat].file.messages.at(-1)!.id)
  return chat
}

const without = <T,>(all: Record<string, T>, id: string): Record<string, T> => Object.fromEntries(Object.entries(all).filter(([k]) => k !== id))

const stops = new Map<string, AbortController>()
/** The Stop button. */
export const stopAnswer = (id: string): void => stops.get(id)?.abort()
const STOPPED = '*You stopped this answer here, so it is not complete.*'
/** The mark goes where the words broke off, and always fits. */
const cutShort = (t: string) => `${t.slice(0, MAX_ANSWER - STOPPED.length - 2)}\n\n${STOPPED}`

async function answer(answerer: Brain, id: string, questionId: string, paid?: PaidOffer) {
  const answerId = newId('m')
  const stop = new AbortController()
  stops.set(id, stop)
  const show: AnswerHelp['show'] = (text, doing, sources) => set({ live: { ...chats.live, [id]: { id: answerId, text, doing, sources } } })
  set({ answering: [...chats.answering, id], stopped: without(chats.stopped, id) })
  try {
    const { cut, ...a } = await answerer(chats.files[id].file, { answer: answerId, signal: stop.signal, show, ...(paid ? { paid } : {}) })
    if (!a.text.trim()) throw cut ? new NoAnswer('You stopped it before an answer came.') : new Error('empty answer') // an empty message would spoil the chat's file
    finishAnswer(id, questionId, !cut ? a : a.full?.trim() ? { ...a, full: cutShort(a.full) } : { ...a, text: cutShort(a.text) }, answerId)
  } catch (e) {
    releaseQuestion(questionId) // the page says no answer came
    if (e instanceof NoAnswer && e.toMac) sendToMac(id)
    else if (e instanceof NoAnswer) set({ stopped: { ...chats.stopped, [id]: { message: e.message, offer: e.offer } } })
  } finally {
    stops.delete(id)
    set({ answering: chats.answering.filter((x) => x !== id), live: without(chats.live, id) })
  }
}

/** Ask the last question of a chat again, when no answer came. */
export function retry(id: string): void {
  const last = chats.files[id]?.file.messages.at(-1)
  if (brain && last?.role === 'user' && !chats.answering.includes(id)) void answer(brain, id, last.id)
}

/** His tap on "Get one paid answer": the last question once more, paid this one time. A second tap finds no offer left. */
export function payForAnswer(id: string): void {
  const offer = chats.stopped[id]?.offer
  const last = chats.files[id]?.file.messages.at(-1)
  if (!brain || !offer || last?.role !== 'user' || chats.answering.includes(id)) return
  void answer(brain, id, last.id, offer)
}

// ---------- "Send to my Mac": the question goes on the requests list, the answer comes back into the chat ----------

/** The request of a question. The same on every device, so it is filed once and its answer finds the chat. */
export const macRequestId = (questionId: string): string => `r${questionId}`
const lastQuestion = (id: string) => chats.files[id]?.file.messages.findLast((m) => m.role === 'user')
export const MAX_MAC = 2000
/** The requests list takes short words only, so it gets the names of what was attached, not the data. */
const withAbout = (text: string, attached?: Attached[]) => (attached?.length ? `${text}\n(About: ${attached.map((a) => a.label).join('; ')})`.slice(0, MAX_MAC) : text)

export function sendToMac(id: string): boolean {
  const q = lastQuestion(id)
  if (!q || q.text.length > MAX_MAC) return false
  addRequest(withAbout(q.text, q.role === 'user' ? q.attached : undefined), macRequestId(q.id))
  set({ stopped: without(chats.stopped, id) })
  return true
}

/** Put finished Mac answers under their question. The same words and id on every device, so they never double up. */
function takeMacAnswers() {
  const done = getState().requests.filter((r) => r.status === 'done' && r.result?.trim() && r.id.startsWith('rm'))
  for (const r of done) {
    const [questionId, answerId] = [r.id.slice(1), `m${r.id}`]
    const l = Object.values(chats.files).find((f) => f.file.messages.some((m) => m.id === questionId))
    if (!l || l.file.messages.some((m) => m.id === answerId)) continue
    const q = l.file.messages.find((m) => m.id === questionId)!
    append(l.file.id, { id: answerId, role: 'assistant', text: r.result!.trim(), at: stampAfter(q.at, r.doneAt ?? q.at), model: 'AI Assistant on your Mac', sources: [] })
    queueSync()
  }
}
const hasBrain = (): boolean => !!brain
export const useHasBrain = (): boolean => useChats(hasBrain)

if (FEATURES.chat) onAppChange(takeMacAnswers)

// ---------- the quick chat above the bar ----------

export const setQuick = (quick: string | null): void => set({ quick })

/** Send from the bar: to the chat the panel shows, else a new quick chat. */
export function quickSend(text: string, attached: Attached[] = []): boolean {
  const meta = chats.quick ? metaOf(chats.quick) : undefined
  // until a brain is connected, what is typed in the bar is still an ask for Jarvis, as it always was
  const asked = !brain
  const chat = sendQuestion(meta && !isArchived(chats.index, meta) ? meta.id : null, QUICK, text, { asked, attached })
  if (!chat) return false
  if (asked) addRequest(withAbout(text, attached))
  set({ quick: chat })
  return true
}

/** The "Open chats" button: the page opens on the chat the panel shows. True when the typed text went along. */
export function openInTab(typed: string): boolean {
  const id = chats.quick
  set({ quick: null })
  const meta = id ? metaOf(id) : undefined
  if (!id || !meta) return false // no chat showing: the page opens where it was
  viewChat(id)
  if (!typed.trim() || isArchived(chats.index, meta)) return false // no box to take the text to
  drafts.set(id, [drafts.get(id), typed].filter(Boolean).join(' '))
  return true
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
  if (FEATURES.chat) takeMacAnswers() // one may have been waiting for this chat to be opened
}
