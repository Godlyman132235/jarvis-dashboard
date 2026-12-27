// The chat's answers when the Mac is off (J05): asks /api/chat, runs the reading tools it wants, asks again.
// The tools run here and not on the server because this device's GitHub token never leaves it for anything but GitHub.
// What may be sent is decided by plain code: api/_lib/chatPrivacy.js, here and again on the server.
import { cleanTool, hideAmounts, isGeneral } from '../../../api/_lib/chatPrivacy.js'
import { getCompanyFigures, getNews, getPortfolio, getResearch, getTrades, type ReadingSource } from '../../../mcp/src/reading'
import { apiUrl } from '../lib/api'
import { displayTicker } from '../lib/market'
import { getState } from '../lib/store'
import { getToken, readFile } from '../lib/sync'
import { newId } from '../lib/todo'
import { isOnline, PORTFOLIO_SOURCE, type ChatFile, type Source } from './core'
import { getChats, NoAnswer, type AnswerHelp, type Finished, type PaidOffer } from './store'

const MORE = /\n?[ \t]*-{2,}\s*MORE\s*-{2,}[ \t]*\n?/i
const LONG = 700

/** The first part is the short answer; the rest goes behind More. Without the marker a long answer is cut after a paragraph. */
export function splitAnswer(raw: string): { text: string; full?: string } {
  const at = MORE.exec(raw)
  if (at) {
    const [text, full] = [raw.slice(0, at.index).trim(), raw.slice(at.index + at[0].length).trim()]
    if (text && full) return { text, full }
    return { text: text || full }
  }
  const all = raw.trim()
  if (all.length <= LONG) return { text: all }
  const parts = all.split(/\n\s*\n/)
  let text = parts[0]
  for (const p of parts.slice(1)) {
    if (text.length + p.length > LONG / 2) break
    text += `\n\n${p}`
  }
  return text.length < all.length ? { text, full: all } : { text: all }
}
/** What to show while it is still being written: the short part only. */
const soFar = (raw: string) => raw.split(MORE)[0].replace(/\n[ \t]*-[-MORE\s]*$/, '').trim()

// ---------- the reading tools ----------

type Args = Record<string, unknown>
const TOOLS: Record<string, { doing: string; run: (s: ReadingSource, a: Args) => Promise<string> }> = {
  get_news: { doing: 'Reading the news', run: (s, a) => getNews(s, { section: oneOf(a.section, ['world', 'finance']), region: oneOf(a.region, ['IN', 'AU', 'US', 'CN', 'WORLD']), ticker: text(a.ticker, 12), search: text(a.search, 80), limit: count(a.limit) }) },
  get_company_figures: { doing: 'Looking up company figures', run: (s, a) => getCompanyFigures(s, { ticker: text(a.ticker, 12) ?? '' }) },
  get_research: { doing: 'Reading the daily research', run: (s, a) => getResearch(s, { ticker: text(a.ticker, 12) }) },
  get_trades: { doing: 'Looking up insider trades', run: (s, a) => getTrades(s, { ticker: text(a.ticker, 12), who: oneOf(a.who, ['all', 'insiders', 'politicians']), side: oneOf(a.side, ['buy', 'sell']), person: text(a.person, 60), limit: count(a.limit) }) },
  get_portfolio: { doing: 'Looking at your portfolio', run: (s) => getPortfolio(s) },
}
// a model wrote these arguments, so anything odd is dropped
const text = (x: unknown, max: number) => (typeof x === 'string' && x.trim() ? x.trim().slice(0, max) : undefined)
const count = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : undefined)
const oneOf = <T extends string>(x: unknown, all: T[]) => all.find((v) => v === x)

const NAMED: Record<string, string> = {
  'news/meta.json': 'Jarvis news list',
  'research/stocks.json': 'Daily research (Alpha Vantage)',
  'market/insiders/companies.json': 'Company insider trades (SEC Form 4)',
  'market/insiders/politicians.json': 'US House trade reports (House Clerk)',
}
const EDGAR = 'https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK='

/** The files and price service the tools read, noting where each figure came from and when it was true. */
export function readingSource(general: boolean, note: (s: Source) => void): ReadingSource {
  const add = (name: string, at: unknown, url?: string) => {
    const t = typeof at === 'string' ? Date.parse(at) : NaN
    if (Number.isFinite(t)) note({ name, at: new Date(t).toISOString(), ...(url ? { url } : {}) })
  }
  return {
    read: async (path) => {
      if (!getToken()) throw new Error('sync is off on this device (Settings → Sync)')
      const { data } = await readFile<unknown>(path)
      if (NAMED[path]) add(NAMED[path], (data as { built?: unknown } | null)?.built)
      // story tags come from his holdings and watchlist: a general chat never sees them
      if (general && path === 'news/stories.json' && Array.isArray(data)) return data.map((s: object) => ({ ...s, tickers: [] }))
      return data
    },
    api: async <T>(path: string) => {
      const res = await fetch(apiUrl(path), { cache: 'no-store' })
      const body = (await res.json().catch(() => null)) as (T & { error?: string }) | null
      if (!res.ok || !body || body.error) throw new Error(body?.error ?? `price service ${res.status}`)
      if (path.startsWith('/api/quotes')) {
        const quotes = Object.entries(body as Record<string, { asOf?: string; error?: string; suspect?: boolean }>).filter(([, q]) => q.asOf && !q.error && !q.suspect)
        const names = quotes.map(([t]) => displayTicker(t))
        const oldest = quotes.map(([, q]) => q.asOf!).sort()[0]
        add(`Yahoo Finance prices (${names.slice(0, 6).join(', ')}${names.length > 6 ? '…' : ''})`, oldest, quotes.length === 1 ? `https://finance.yahoo.com/quote/${encodeURIComponent(quotes[0][0])}` : undefined)
      } else if (path.startsWith('/api/sec/company')) {
        const t = new URLSearchParams(path.split('?')[1]).get('ticker') ?? ''
        add(`SEC EDGAR filings (${t})`, (body as { asOf?: string }).asOf, EDGAR + encodeURIComponent(t))
      } else if (path.startsWith('/api/fx') && path.includes('date=latest')) {
        const fx = body as { date?: string; source?: string }
        add(`Exchange rates (${fx.source ?? 'source not given'})`, fx.date)
      }
      return body
    },
  }
}

interface Call {
  id: string
  name: string
  args: string
}
async function runTool(c: Call, general: boolean, note: (s: Source) => void): Promise<string> {
  const tool = Object.hasOwn(TOOLS, c.name) ? TOOLS[c.name] : null
  if (!tool || (general && (c.name === 'get_portfolio' || c.name === 'get_research'))) return '[NO DATA: there is no such tool in this chat]'
  try {
    const args: unknown = JSON.parse(c.args || '{}')
    const out = await tool.run(readingSource(general, note), args && typeof args === 'object' ? (args as Args) : {})
    if (c.name === 'get_portfolio') note({ name: PORTFOLIO_SOURCE, at: new Date().toISOString() })
    return cleanTool(c.name, out)
  } catch (e) {
    return `[NO DATA: ${(e as Error).message}]`
  }
}

/** For the one paid request nothing can be looked up along the way, so plain code picks what to look up first. */
export function lookUpFor(question: string, general: boolean): Call[] {
  const call = (name: string, args: object = {}): Call => ({ id: `look_${name}_${Object.values(args).join('')}`, name, args: JSON.stringify(args) })
  const low = ` ${question.toLowerCase().replace(/[^\p{L}\p{N}.]+/gu, ' ')} `
  const { lots, watch } = getState()
  const known = [...lots.map((l) => ({ ticker: l.ticker, name: '' })), ...watch.map((w) => ({ ticker: w.ticker ?? '', name: w.name }))].filter((x) => x.ticker)
  const hit = general ? [] : known.filter((x) => low.includes(` ${displayTicker(x.ticker).toLowerCase()} `) || low.includes(` ${x.ticker.toLowerCase()} `) || (x.name.split(/[ ,]/)[0].length > 3 && low.includes(` ${x.name.split(/[ ,]/)[0].toLowerCase()} `)))
  const tickers = [...new Set(hit.map((x) => x.ticker.toUpperCase()))].slice(0, 2)
  return [
    ...tickers.flatMap((ticker) => [call('get_company_figures', { ticker }), call('get_research', { ticker }), call('get_trades', { ticker, limit: 5 })]),
    ...(general ? [] : [call('get_portfolio')]),
    call('get_news', { limit: 8 }),
  ].slice(0, 8)
}

// ---------- asking ----------

/** A request to change something (a to-do, a reminder, the schedule). The online AI can only read, so it goes to the Mac. */
export const isChange = (question: string): boolean =>
  /^\W*(?:(?:hey |ok )?jarvis\W+)?(?:please |can you |could you )?(?:(?:add|remind|delete|remove|reschedule|snooze|rename)\b|(?:move|tick|mark|schedule|cancel|create|set|put|book|complete|finish|change) (?:off |up )?(?:a|an|the|my|this|that|it|all|another|new)\b)/i.test(question)

type Event =
  | { t: 'model'; id: string; label: string }
  | { t: 'words'; text: string }
  | { t: 'again' }
  | { t: 'calls'; calls: Call[]; general: boolean; lead: string }
  | { t: 'done' }
  | { t: 'stop'; why: string; message: string; offer?: PaidOffer }

const DROPPED = 'The connection dropped before the answer was finished. Send it again to retry.'

/** One request to /api/chat, one event at a time. */
async function* turn(body: object): AsyncGenerator<Event> {
  let res: Response
  try {
    res = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' })
  } catch {
    throw new NoAnswer(navigator.onLine ? DROPPED : 'You’re offline. Send it again when you’re back online.')
  }
  if (!res.ok || !res.body || !/ndjson/.test(res.headers.get('Content-Type') ?? '')) {
    const why = (await res.json().catch(() => null)) as { message?: string } | null
    throw new NoAnswer(why?.message ?? 'The online AI isn’t available here right now.')
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let rest = ''
  try {
    for (;;) {
      const part = await reader.read().catch(() => null)
      if (!part) throw new NoAnswer(DROPPED)
      rest += decoder.decode(part.value ?? new Uint8Array(), { stream: !part.done })
      const lines = rest.split('\n')
      rest = lines.pop()!
      for (const l of lines) if (l.trim()) yield JSON.parse(l) as Event
      if (part.done) return
    }
  } finally {
    void reader.cancel().catch(() => {})
  }
}

const MAX_TURNS = 5

/** Answers the last question of a chat. `help.paid` is set only by his tap on the paid button. */
export async function phoneBrain(file: ChatFile, help: AnswerHelp): Promise<Finished> {
  const last = file.messages.findLastIndex((m) => m.role === 'user')
  const question = file.messages[last].text
  if (isChange(question)) throw new NoAnswer('The online AI can only read, so this went to your Mac.', { toMac: true })

  const index = getChats().index
  const project = index.projects.find((p) => p.id === index.chats.find((c) => c.id === file.id)?.project)
  const about = hideAmounts([project?.instructions, project?.tickers.length ? `Tickers: ${project.tickers.join(', ')}` : ''].filter(Boolean).join('\n')).slice(0, 9000)
  const recent = file.messages.slice(Math.max(0, last - 12), last + 1)
  const attached = recent.flatMap((m) => (m.role === 'user' ? (m.attached ?? []) : [])).reverse() // newest first
  // what is attached says what he is looking at, so only private models get it
  const priv = project?.id === 'portfolio' || !!about || attached.length > 0
  const messages = recent.map((m) => {
    if (m.role === 'user') {
      // public figures go as looked-up data (below); any other attached words go with the question, amounts hidden
      const notes = (m.attached ?? []).flatMap((a) => a.parts.filter((p) => !p.tool).map((p) => `${a.label}: ${p.text}`))
      return { role: 'user', text: hideAmounts([m.text, ...notes].join('\n\n')) }
    }
    // an answer from the Mac may hold his amounts; one from here was written without them
    const online = isOnline(m.model)
    const words = (m.full ?? m.text).slice(0, 4000)
    return { role: 'assistant', text: online ? words : hideAmounts(words), online }
  })
  const general = !priv && file.messages.slice(0, last + 1).every((m) => m.role === 'user' || isOnline(m.model)) && isGeneral(file.messages.slice(0, last + 1).flatMap((m) => (m.role === 'user' ? [m.text] : [])))

  const sources: Source[] = []
  const note = (s: Source) => {
    if (!sources.some((x) => x.name === s.name)) sources.push(s)
  }
  const steps: { calls: Call[]; results: string[] }[] = []
  const lookUp = async (calls: Call[], open: boolean) => {
    help.show('', `${[...new Set(calls.map((c) => TOOLS[c.name]?.doing ?? 'Looking that up'))].join(', ')}…`)
    steps.push({ calls, results: await Promise.all(calls.map((c) => runTool(c, open, note))) })
  }
  // one result per tool, however many things are attached (the server takes 8 results of 20,000 characters)
  const found = new Map<string, string[]>()
  for (const p of attached.flatMap((a) => a.parts)) if (p.tool) found.set(p.tool, [...(found.get(p.tool) ?? []), p.text])
  if (found.size) {
    const tools = [...found].slice(0, 8)
    steps.push({
      calls: tools.map(([name], i) => ({ id: `attached_${i}`, name, args: '{"attached":true}' })),
      results: tools.map(([name, texts]) => cleanTool(name, texts.join('\n\n')).slice(0, 20_000)),
    })
    if (found.get('get_portfolio')?.some((t) => t.includes('weight'))) note({ name: PORTFOLIO_SOURCE, at: new Date().toISOString() })
  }
  attached.flatMap((a) => a.sources).forEach(note)
  const paid = help.paid ? { tap: newId('t'), model: help.paid.model, most: help.paid.most } : undefined
  if (paid) await lookUp(lookUpFor(question, general), general)

  let lead: string | undefined
  for (let n = 0; n < MAX_TURNS; n++) {
    let words = ''
    let model = ''
    let shown = 0
    let more = false
    help.show('')
    for await (const e of turn({ messages, steps, private: !general, ...(about ? { about } : {}), ...(lead ? { lead } : {}), ...(paid ? { paid } : {}) })) {
      if (e.t === 'model') model = e.label
      else if (e.t === 'words') {
        words += e.text
        if (Date.now() - shown > 80) {
          shown = Date.now()
          help.show(soFar(words))
        }
      } else if (e.t === 'again') {
        words = ''
        help.show('')
      } else if (e.t === 'calls') {
        await lookUp(e.calls, e.general)
        lead = e.lead
        more = true
        break
      } else if (e.t === 'stop') throw new NoAnswer(e.message, { offer: e.offer })
      else if (e.t === 'done') return { ...splitAnswer(words), model, sources }
    }
    if (!more) throw new NoAnswer(DROPPED)
  }
  throw new NoAnswer('It kept looking things up without answering. Send it again, or send it to your Mac.')
}
