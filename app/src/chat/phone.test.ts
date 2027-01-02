// The whole way of a question on the phone: the app (store, phone.ts, reading tools) → the real server code
// (api/_lib/chat.js) → a pretend OpenRouter. Pretend GitHub and price service too; all data is made up.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearChatMemory, handleChat } from '../../../api/_lib/chat.js'
import { VIA } from '../../../api/_lib/chatPrivacy.js'
import { COOKIE, makeToken } from '../../../api/_lib/lock.js'
import { lotResult, totals, type Lot, type Quote } from '../lib/market'
import { ONLINE } from './core'

// ---------- made-up data, with amounts that are easy to spot ----------
const lot = (id: string, ticker: string, units: number, price: number, currency: string): Lot => ({ id, ticker, exchange: currency === 'AUD' ? 'ASX' : 'US', date: '2025-01-10', units, price, fees: 7.77, currency, source: 'manual' })
const LOTS = [lot('l1', 'AAPL', 7331, 123.45, 'USD'), lot('l2', 'BHP.AX', 9113, 41.19, 'AUD')]
const quote = (symbol: string, price: number, prevClose: number, currency: string) => ({
  symbol, name: `${symbol} Inc.`, currency, price, prevClose, changePct: ((price - prevClose) / prevClose) * 100, low52: price / 2, high52: price * 2, volume: 1_500_000,
  asOf: '2026-12-24T21:00:00Z', source: 'Yahoo Finance', delayed: false, suspect: false,
}) as unknown as Quote
const QUOTES: Record<string, Quote> = { AAPL: quote('AAPL', 200, 196, 'USD'), 'BHP.AX': quote('BHP.AX', 50, 52, 'AUD') }
const story = { id: 's1', title: 'Rates on hold', section: 'finance', regions: ['AU'], topic: 'economy', badges: [], tickers: ['BHP.AX'], first: '2026-12-25T01:00:00Z', last: '2026-12-25T02:00:00Z', score: 1, articles: [{ outlet: 'abc', url: 'https://www.abc.net.au/news/s1', time: '2026-12-25T02:00:00Z', headline: 'Rates on hold' }] }
const FILES: Record<string, unknown> = {
  'holdings/lots.json': LOTS,
  'news/stories.json': [story],
  'news/outlets.json': [{ id: 'abc', name: 'ABC News', url: 'https://www.abc.net.au' }],
  'news/meta.json': { built: '2026-12-25T03:00:00Z', feeds: [] },
  'research/stocks.json': { built: '2026-12-24T22:00:00Z', names: { AAPL: { overview: null, earnings: { fetched: '2026-12-24T22:00:00Z', source: 'Alpha Vantage earnings calendar', reportDate: '2027-01-28', estimate: 2.6, currency: 'USD' } } } },
  'market/insiders/companies.json': { built: '2026-12-25T02:00:00Z', from: '2026-11-25', unread: 0, note: null, trades: [{ acc: 'a', cik: 1, ticker: 'AAPL', company: 'Apple', who: 'Jane Made-up', role: 'Director', group: 'director', side: 'buy', date: '2026-12-20', filed: '2026-12-22', shares: 1000, price: 200, value: 200000 }] },
  'market/insiders/politicians.json': { built: '2026-12-25T02:00:00Z', from: '2026-11-25', unread: 0, note: null, reports: [] },
}
const rows = LOTS.map((l) => lotResult(l, QUOTES[l.ticker], l.currency === 'AUD' ? 1 : 1.5, l.currency === 'AUD' ? 1 : 1.6))
const t = totals(rows)
const SECRETS = [7331, 9113, 123.45, 41.19, ...[t.costAud, t.valueAud, t.gainAud, t.dayAud, ...rows.flatMap((r) => [r.cost, r.value!, r.costAud!, r.valueAud!, r.dayAud!])].map((c) => c / 100)].map((x) => String(Math.abs(x) > 999 ? Math.floor(Math.abs(x)) : Math.abs(x)))

// ---------- the pretend outside ----------
type Sent = { model: string; messages: { role: string; content: string | null }[]; tools?: { function: { name: string } }[]; provider: { data_collection: string } }
const env = { SITE_PASSWORD: 'pw', SESSION_KEY: 'k'.repeat(64), OPENROUTER_API_KEY: 'not-a-secret' }
const free = { context_length: 200_000, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['tools', 'max_tokens'] }
const MODELS = [{ id: 'z-ai/glm-5.3:free', name: 'Z.ai: GLM 5.3 (free)', ...free }, { id: 'anthropic/claude-haiku-5.5', name: 'Anthropic: Claude Haiku 5.5', ...free, pricing: { prompt: '0.0000001', completion: '0.0000005' } }]
const sse = (...chunks: object[]) => new Response(chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n')
const says = (content: string) => sse({ choices: [{ delta: { content } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }] })
const wants = (...names: [string, object?][]) => sse({ choices: [{ delta: { tool_calls: names.map(([name, args = {}], index) => ({ index, id: `c${index}`, function: { name, arguments: JSON.stringify(args) } })) }, finish_reason: 'tool_calls' }] })
const busy = () => new Response('{}', { status: 503 })

let brainSays: (b: Sent, n: number) => Response
let raw: string[]
let toGithub: string[]
let seenByServer: { url: string; headers: string; body: string }[]
const sent = () => raw.map((r) => JSON.parse(r) as Sent)
const openRouter = async (url: string, init?: RequestInit) => {
  if (url.endsWith('/models')) return Response.json({ data: MODELS })
  raw.push(String(init!.body))
  return brainSays(sent().at(-1)!, raw.length)
}
async function outside(url: string, init: RequestInit = {}): Promise<Response> {
  if (url === '/api/chat') {
    seenByServer.push({ url, headers: JSON.stringify(init.headers), body: String(init.body) })
    const cookie = `${COOKIE}=${await makeToken(env, Math.floor(Date.now() / 1000))}`
    return handleChat(new Request('https://x.test/api/chat', { method: 'POST', body: init.body, headers: { ...(init.headers as object), Cookie: cookie } }), env, openRouter)
  }
  const u = new URL(url, 'https://x.test')
  if (u.pathname === '/api/quotes') return Response.json(Object.fromEntries(u.searchParams.get('s')!.split(',').map((s) => [s, QUOTES[s] ?? { error: 'not found' }])))
  if (u.pathname === '/api/fx') return Response.json({ rate: u.searchParams.get('date') === 'latest' ? 1.6 : 1.5, date: '2026-12-24', source: 'Frankfurter (ECB)' })
  if (u.pathname === '/api/sec/company') return Response.json({ error: 'EDGAR is down' }, { status: 502 })
  if (u.hostname !== 'api.github.com') throw new Error(`unexpected address ${url}`)
  const path = url.split('/contents/')[1]
  toGithub.push(path)
  if (!(path in FILES)) return new Response('{}', { status: 404 })
  const text = JSON.stringify(FILES[path])
  return Response.json({ content: btoa(text), sha: 's', size: text.length })
}

let online = true
async function app(brain = true) {
  vi.resetModules()
  const store = await import('./store')
  const lib = await import('../lib/store')
  const phone = await import('./phone')
  if (brain) store.connectBrain(phone.phoneBrain)
  /** Ask, and wait until it is answered or given up on. */
  const settle = async (id: string) => {
    for (let i = 0; store.getChats().answering.includes(id) && i < 500; i++) await new Promise((r) => setTimeout(r, 2))
    expect(store.getChats().answering).toEqual([])
    return store.getChats().files[id].file.messages
  }
  const ask = async (text: string, id: string | null = null, place = 'quick') => {
    const chat = store.sendQuestion(id, place, text)!
    return { id: chat, messages: await settle(chat) }
  }
  return { ...store, ...phone, requests: () => lib.getState().requests, setState: lib.setState, settle, ask }
}

beforeEach(() => {
  clearChatMemory()
  raw = []
  toGithub = []
  seenByServer = []
  online = true
  brainSays = () => says('Fine.')
  const s: Record<string, string> = { 'jarvis.githubToken': 'github_pat_made_up', 'jarvis.dataRepo': 'someone/test-data' }
  vi.stubGlobal('localStorage', new Proxy(s, {
    get: (_, k: string) => (k === 'getItem' ? (n: string) => s[n] ?? null : k === 'setItem' ? (n: string, v: string) => void (s[n] = String(v)) : k === 'removeItem' ? (n: string) => void delete s[n] : s[k]),
  }))
  vi.stubGlobal('navigator', { get onLine() { return online }, userAgent: 'iPhone' })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('fetch', vi.fn(outside))
})
afterEach(() => vi.unstubAllGlobals())

const TOOLS: [string, object?][] = [['get_portfolio'], ['get_news'], ['get_research', { ticker: 'AAPL' }], ['get_trades', { ticker: 'AAPL' }], ['get_company_figures', { ticker: 'AAPL' }]]

describe('his amounts', () => {
  it.each(TOOLS)('the exact text sent after %s holds no holding value, cost, dollar gain or share count', async (name, args) => {
    brainSays = (_, n) => (n === 1 ? wants([name, args]) : says('Done.'))
    const d = await app()
    const { messages } = await d.ask('How is my portfolio of 7331 AAPL shares, bought at $123.45?')
    expect(messages.at(-1)).toMatchObject({ role: 'assistant', text: 'Done.' })
    const tool = sent()[1].messages.at(-1)!
    expect(tool.role).toBe('tool')
    expect(tool.content!.length).toBeGreaterThan(40)
    expect(tool.content).toMatch(name === 'get_portfolio' ? /weight \d/ : name === 'get_news' ? /Rates on hold/ : name === 'get_research' ? /2027-01-28/ : name === 'get_trades' ? /Jane Made-up/ : /Price: 200 USD/)
    const all = [...raw, ...seenByServer.map((s) => s.body)].join('\n').replace(/,(?=\d{3})/g, '')
    for (const x of SECRETS) expect(all, x).not.toContain(x)
  })

  it('an answer written on the Mac is cleaned before it is sent along; the chat itself keeps it', async () => {
    const d = await app(false)
    const id = d.startChat('quick', 'What do I hold?')!
    d.finishAnswer(id, 'x', { text: `You hold 7331 AAPL worth A$2,345,920.00, up +12.5%.`, model: 'Claude Opus', sources: [] })
    d.connectBrain(d.phoneBrain)
    await d.ask('and why?', id)
    expect(raw[0]).toContain('+12.5%')
    expect(raw[0]).not.toMatch(/7331|2,345,920/)
    expect(d.getChats().files[id].file.messages[1].text).toContain('7331')
  })

  it('the paid answer looks things up first, in the same clean way', async () => {
    brainSays = (b) => (b.model.endsWith(':free') ? busy() : says('Paid words.'))
    const d = await app()
    const { id } = await d.ask('How is my portfolio?')
    d.payForAnswer(id)
    const messages = await d.settle(id)
    expect(messages.at(-1)).toMatchObject({ text: 'Paid words.', model: 'Claude Haiku 5.5, paid, via OpenRouter' })
    const paid = sent().at(-1)!
    expect(paid.messages.at(-1)!.content).toMatch(/weight \d.*Rates on hold/s)
    for (const x of SECRETS) expect(raw.at(-1)!.replace(/,(?=\d{3})/g, ''), x).not.toContain(x)
  })
})

describe('money', () => {
  it('nothing is paid until the tap, and two quick taps are one paid request', async () => {
    brainSays = (b) => (b.model.endsWith(':free') ? busy() : new Response('{}', { status: 502 }))
    const paid = () => sent().filter((b) => !b.model.endsWith(':free')).length
    const d = await app()
    const { id, messages } = await d.ask('How is my portfolio?')
    expect(messages).toHaveLength(1)
    expect(d.getChats().stopped[id]).toMatchObject({ message: expect.stringMatching(/^No free private model could answer/), offer: { most: 0.0044 } })
    await d.ask('How is my portfolio?', id) // asking again is free again
    expect(paid()).toBe(0)
    d.payForAnswer(id)
    d.payForAnswer(id)
    await d.settle(id)
    expect(paid()).toBe(1)
    expect(d.getChats().stopped[id].offer).toBeUndefined() // it failed: no button that pays again by itself
    d.payForAnswer(id)
    await d.settle(id)
    expect(paid()).toBe(1)
  })
})

describe('a general question', () => {
  it('gets no tool that shows his shares, and news without the tags made from his lists', async () => {
    brainSays = (_, n) => (n === 1 ? wants(['get_news'], ['get_portfolio'], ['get_research']) : says('Inflation is…'))
    const d = await app()
    await d.ask('What is the latest news in Australia?')
    const tools = sent()[1].messages.filter((m) => m.role === 'tool').map((m) => m.content!)
    expect(tools[0]).toContain('Rates on hold')
    expect(tools[0]).not.toContain('BHP')
    expect(tools[1]).toBe('[NO DATA: there is no such tool in this chat]')
    expect(tools[2]).toBe(tools[1])
    expect(toGithub).not.toContain('holdings/lots.json')
  })
  it('in the My portfolio project counts as private', async () => {
    const d = await app()
    await d.ask('What is inflation?', null, 'portfolio')
    expect(sent()[0].tools!.map((x) => x.function.name)).toContain('get_portfolio')
  })
})

describe('answers', () => {
  it('short first, the rest behind More, with sources, times and the model', async () => {
    brainSays = (_, n) => (n === 1 ? wants(['get_portfolio'], ['get_news']) : says('Up a little.\n---MORE---\nThe long story.'))
    const d = await app()
    const { messages } = await d.ask('What moved my portfolio today?')
    const a = messages.at(-1)!
    expect(a).toMatchObject({ role: 'assistant', text: 'Up a little.', full: 'The long story.', model: 'GLM 5.3, free, via OpenRouter' })
    const sources = (a as { sources: { name: string; at: string }[] }).sources
    expect(sources).toContainEqual({ name: 'Yahoo Finance prices (AAPL, BHP)', at: '2026-12-24T21:00:00.000Z' })
    expect(sources).toContainEqual({ name: 'Jarvis news list', at: '2026-12-25T03:00:00.000Z' })
    expect(sources.map((s) => s.name)).toContain('Your portfolio')
    const { chatOk } = await import('./core')
    expect(chatOk(d.getChats().files[d.getChats().index.chats[0].id].file)).toBe(true)
    expect(d.getChats().live).toEqual({})
  })
  it('splitAnswer: the marker, a missing marker, and no marker on a short answer', async () => {
    const { splitAnswer } = await app()
    expect(splitAnswer('One.\n\n---MORE---\n\nTwo.')).toEqual({ text: 'One.', full: 'Two.' })
    expect(splitAnswer('One.\n---MORE---')).toEqual({ text: 'One.' })
    expect(splitAnswer('Only this.')).toEqual({ text: 'Only this.' })
    const long = `First part.\n\n${'word '.repeat(300)}`
    expect(splitAnswer(long)).toEqual({ text: 'First part.', full: long.trim() })
  })
  it('the app and the server mean the same by "written online"', () => expect(ONLINE).toBe(VIA))
  it('the GitHub token goes only to GitHub', async () => {
    brainSays = (_, n) => (n === 1 ? wants(['get_news']) : says('ok'))
    await (await app()).ask('latest news in India')
    expect(seenByServer).toHaveLength(2)
    expect(JSON.stringify(seenByServer) + raw.join()).not.toContain('github_pat')
  })
  it('offline: says so, keeps the question, asks nobody', async () => {
    const d = await app()
    online = false
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Load failed'))))
    const { id, messages } = await d.ask('What is inflation?')
    expect(messages).toHaveLength(1)
    expect(d.getChats().stopped[id].message).toContain('offline')
  })
})

describe('Send to my Mac', () => {
  it('files the question once; the answer comes back into the chat, once', async () => {
    const d = await app()
    const { id, messages } = await d.ask('How is my portfolio?')
    expect(d.sendToMac(id)).toBe(true)
    d.sendToMac(id)
    const mine = d.requests()
    expect(mine).toMatchObject([{ id: `r${messages[0].id}`, text: 'How is my portfolio?', status: 'pending' }])
    expect(mine[0].id).toMatch(/^r[0-9a-z]{6,40}$/) // the requests schema
    const done = () => d.setState((s) => ({ requests: s.requests.map((r) => ({ ...r, status: 'done' as const, doneAt: '2099-01-01T00:00:00.000Z', result: 'A deep answer.' })) }))
    done()
    done()
    const after = d.getChats().files[id].file.messages
    expect(after).toHaveLength(3)
    expect(after[2]).toMatchObject({ id: `mr${messages[0].id}`, text: 'A deep answer.', at: '2099-01-01T00:00:00.000Z', model: 'AI Assistant on your Mac' })
  })
  it('a request to change something goes straight to the Mac, as before, and no online AI sees it', async () => {
    const d = await app()
    d.quickSend('add a to-do: buy milk')
    await d.settle(d.getChats().quick!)
    expect(d.requests()).toMatchObject([{ text: 'add a to-do: buy milk', status: 'pending' }])
    expect(seenByServer).toEqual([])
    for (const q of ['Remind me to call', 'please move my gym block', 'Jarvis, book a haircut']) expect(d.isChange(q), q).toBe(true)
    for (const q of ['Book value of BHP?', 'Mark Zuckerberg sold shares?', 'How do I add to a position?', 'What moved?']) expect(d.isChange(q), q).toBe(false)
  })
})
