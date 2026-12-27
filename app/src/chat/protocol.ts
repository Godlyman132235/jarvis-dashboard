// The messages between the Jarvis window and the AI Assistant on this Mac: docs/chat-protocol.md.
// This file knows their shapes; wire.ts carries them and mac.ts holds the conversation.
// The assistant reads web pages, so what it sends is checked here field by field: anything that isn't
// exactly one of these messages is refused.
import { MAX_ANSWER, MAX_MODEL, time, type Source } from './core'

/** Same number in tauri/proxy/chat.mjs (a test checks). */
export const PROTOCOL = 2

/** A change the assistant suggests. Nothing happens until OK is tapped; then our own code does it (proposals.ts). */
export type Change =
  | { kind: 'watchlist'; ticker: string | null; name: string; industry: string; tier: 'major' | 'emerging'; source: string; sourceUrl?: string }
  | { kind: 'todo'; title: string; desc?: string; due?: string; dueTime?: string; priority?: 1 | 2 | 3 | 4; categories?: string[] }
  | { kind: 'block'; title: string; category: string; start: string; end: string; note?: string }
  | { kind: 'card'; card: CardDraft }
  | { kind: 'delete'; item: 'todo' | 'habit' | 'block' | 'watchlist'; id: string }
export interface CardDraft {
  kind: 'analysis' | 'chart' | 'list' | 'note' | 'brief'
  panel: 'todo' | 'schedule' | 'finance' | 'news' | 'map'
  title: string
  body: string
  ticker?: string
  sources?: { name: string; url: string; accessed: string }[]
  confidence?: 'high' | 'medium' | 'low'
  chart?: { type: string; x: (string | number)[]; series: { name: string; values: number[] }[] }
}

/** One line of an answer. `n` counts 1, 2, 3… so a dropped connection can pick up at the right place. */
export type Line = { n: number } & (
  | { type: 'model'; name: string }
  | { type: 'words'; text: string; part?: 'full' }
  | ({ type: 'source' } & Source)
  | { type: 'proposal'; id: string; change: Change }
  | { type: 'done' }
)
export type FromAssistant = Line | { type: 'hello' } | { type: 'noted' } | { type: 'error'; code: string; text: string }

// ---------- checks ----------

type Check = (x: unknown) => boolean
const str = (min: number, max: number): Check => (x) => typeof x === 'string' && x.length >= min && x.length <= max
const match = (re: RegExp): Check => (x) => typeof x === 'string' && re.test(x)
const oneOf = (...all: unknown[]): Check => (x) => all.includes(x)
const list = (max: number, ok: Check): Check => (x) => Array.isArray(x) && x.length <= max && x.every(ok)
const num: Check = (x) => typeof x === 'number' && Number.isFinite(x)
const web: Check = (x) => str(9, 2000)(x) && /^https?:\/\/\S+$/i.test(x as string)
/** A real calendar day (2026-02-30 is not one). */
const day: Check = (x) => {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false
  const t = Date.parse(`${x}T00:00:00Z`)
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(x)
}
const dateTime: Check = (x) =>
  typeof x === 'string' && /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(x) && day(x.slice(0, 10)) && !Number.isNaN(Date.parse(x))

/** Every field named here is right, and there are no others. `?` marks one that may be left out. */
function shape(x: unknown, fields: Record<string, Check>): boolean {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false
  const o = x as Record<string, unknown>
  return (
    Object.keys(o).every((k) => Object.hasOwn(fields, k) || Object.hasOwn(fields, `${k}?`)) &&
    Object.entries(fields).every(([k, ok]) => (k.endsWith('?') ? o[k.slice(0, -1)] === undefined || ok(o[k.slice(0, -1)]) : ok(o[k])))
  )
}
const any: Check = () => true

const n: Check = (x) => Number.isSafeInteger(x) && (x as number) > 0
const inside = (name: string): Check => (x) => shape(x, FIELDS[name])

/** Every field of every message, and what it may hold. The table in docs/chat-protocol.md lists the same (protocol.test.mjs checks). */
export const FIELDS: Record<string, Record<string, Check>> = {
  model: { name: str(1, MAX_MODEL) },
  words: { text: str(1, MAX_ANSWER), 'part?': oneOf('full') },
  source: { name: str(1, 200), 'url?': web, at: time },
  error: { code: match(/^[a-z-]{1,40}$/), text: str(1, 300) },
  proposal: { id: match(/^p[1-9][0-9]?$/), change: (x) => changeOk(x) },
  watchlist: {
    ticker: (x) => x === null || match(/^[A-Z0-9][A-Z0-9.^=-]{0,14}$/)(x),
    name: str(1, 120),
    industry: oneOf('defence', 'energy', 'banking-fintech', 'ai-tech', 'healthcare', 'entertainment', 'other'),
    tier: oneOf('major', 'emerging'),
    source: str(1, 200),
    'sourceUrl?': web,
  },
  todo: {
    title: str(1, 200),
    'desc?': str(1, 2000),
    'due?': day,
    'dueTime?': match(/^([01]\d|2[0-3]):[0-5]\d$/),
    'priority?': oneOf(1, 2, 3, 4),
    'categories?': list(10, str(1, 40)),
  },
  block: { title: str(1, 120), category: str(1, 40), start: dateTime, end: dateTime, 'note?': str(1, 2000) },
  delete: { item: oneOf('todo', 'habit', 'block', 'watchlist'), id: str(1, 120) },
  card: {
    kind: oneOf('analysis', 'chart', 'list', 'note', 'brief'),
    panel: oneOf('todo', 'schedule', 'finance', 'news', 'map'),
    title: str(1, 160),
    body: str(1, 20_000),
    'ticker?': str(1, 12),
    'sources?': list(30, inside('card source')),
    'confidence?': oneOf('high', 'medium', 'low'),
    'chart?': inside('card chart'),
  },
  'card source': { name: str(1, 200), url: web, accessed: day },
  'card chart': { type: str(1, 20), x: list(2000, (p) => num(p) || str(1, 60)(p)), series: list(20, inside('chart series')) },
  'chart series': { name: str(1, 80), values: list(2000, num) },
}

const CHANGES: Record<Change['kind'], Record<string, Check>> = {
  watchlist: FIELDS.watchlist,
  todo: FIELDS.todo,
  block: FIELDS.block,
  card: { card: inside('card') },
  delete: FIELDS.delete,
}
export const changeOk = (x: unknown): x is Change => {
  const kind = (x as Change | null)?.kind
  return typeof kind === 'string' && Object.hasOwn(CHANGES, kind) && shape(x, { kind: any, ...CHANGES[kind] })
}

const LINES: Record<FromAssistant['type'], Record<string, Check>> = {
  hello: {},
  noted: {},
  error: FIELDS.error,
  model: { n, ...FIELDS.model },
  words: { n, ...FIELDS.words },
  source: { n, ...FIELDS.source },
  proposal: { n, ...FIELDS.proposal },
  done: { n },
}

/** One line from the assistant. 'version' = it speaks another version; null = not a message we know. */
export function readLine(line: string): FromAssistant | 'version' | null {
  let x: unknown
  try {
    x = JSON.parse(line)
  } catch {
    return null
  }
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null
  const { v, ...m } = x as Record<string, unknown>
  if (typeof v === 'number' && v !== PROTOCOL) return 'version'
  const type = m.type
  if (v !== PROTOCOL || typeof type !== 'string' || !Object.hasOwn(LINES, type)) return null
  if (!shape(m, { type: any, ...LINES[type as FromAssistant['type']] })) return null
  return m as unknown as FromAssistant
}
