// Step J15: what is attached to a question, what each brain then gets, and pinning an answer. The real store,
// gathering, phone brain, server code and widget rules; a pretend price service, GitHub and OpenRouter.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clearChatMemory, handleChat } from '../../../api/_lib/chat.js'
import { COOKIE, makeToken } from '../../../api/_lib/lock.js'
import { okWidget, problem, type Widget } from '../finance/widgets/core'
import { chatOk, sentText, type Answer, type Question } from './core'

const AT = '2026-12-24T21:00:00Z'
const quote = (symbol: string, price: number) => ({ symbol, name: `${symbol} Inc.`, currency: 'USD', price, prevClose: price - 2, changePct: (2 / (price - 2)) * 100, low52: price / 2, high52: price * 2, volume: 1_500_000, asOf: AT, source: 'Yahoo Finance', delayed: false, suspect: false })
const QUOTES: Record<string, unknown> = { NVDA: quote('NVDA', 181), AMD: quote('AMD', 214) }
const story = { id: 's1', title: 'Chip rules tighten', section: 'finance', regions: ['US'], topic: 'economy', badges: [], tickers: ['NVDA'], first: AT, last: AT, score: 1, articles: [{ outlet: 'abc', url: 'https://www.abc.net.au/news/s1', time: AT, headline: 'Chip export rules tighten' }] }
const FILES: Record<string, unknown> = {
  'holdings/lots.json': [{ id: 'l1', ticker: 'NVDA', exchange: 'US', date: '2025-01-10', units: 7331, price: 123.45, fees: 7.77, currency: 'USD', source: 'manual' }],
  'news/stories.json': [story],
  'news/outlets.json': [{ id: 'abc', name: 'ABC News', url: 'https://www.abc.net.au' }],
  'news/meta.json': { built: AT, feeds: [] },
  'market/insiders/companies.json': { built: AT, from: '2026-11-25', unread: 0, note: null, trades: [{ acc: 'a', cik: 1, ticker: 'NVDA', company: 'Nvidia', who: 'Jane Made-up', role: 'Director', group: 'director', side: 'sell', date: '2026-12-20', filed: '2026-12-22', shares: 1000, price: 180, value: 180000 }] },
  'market/insiders/politicians.json': { built: AT, from: '2026-11-25', unread: 0, note: null, reports: [] },
}

let secDown = false
const env = { SITE_PASSWORD: 'pw', SESSION_KEY: 'k'.repeat(64), OPENROUTER_API_KEY: 'not-a-secret' }
const MODEL = { id: 'z-ai/glm-5.3:free', name: 'Z.ai: GLM 5.3 (free)', context_length: 200_000, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['tools', 'max_tokens'] }
let toModel: string[]
const openRouter = async (url: string, init?: RequestInit) => {
  if (url.endsWith('/models')) return Response.json({ data: [MODEL] })
  toModel.push(String(init!.body))
  return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'It is about export rules.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
}
let servicesDown = false
async function outside(url: string, init: RequestInit = {}): Promise<Response> {
  if (url === '/api/chat') {
    const cookie = `${COOKIE}=${await makeToken(env, Math.floor(Date.now() / 1000))}`
    return handleChat(new Request('https://x.test/api/chat', { method: 'POST', body: init.body, headers: { ...(init.headers as object), Cookie: cookie } }), env, openRouter)
  }
  const u = new URL(url, 'https://x.test')
  if (u.pathname === '/api/quotes') {
    if (servicesDown) return Response.json({ error: 'price service is down' }, { status: 502 })
    return Response.json(Object.fromEntries(u.searchParams.get('s')!.split(',').map((s) => [s, QUOTES[s] ?? { error: 'No data found' }])))
  }
  if (u.pathname === '/api/fx') return Response.json({ rate: 1.5, date: '2026-12-24', source: 'Frankfurter (ECB)' })
  if (u.pathname === '/api/sec/company' && secDown) return Response.json({ error: 'EDGAR is down' }, { status: 502 })
  if (u.pathname === '/api/sec/company') return Response.json({ cik: '1', name: 'Made-up Co', sic: 'Chips', asOf: AT, facts: {}, filings: [] })
  if (u.hostname !== 'api.github.com') throw new Error(`unexpected address ${url}`)
  const path = url.split('/contents/')[1]
  if (!(path in FILES)) return new Response('{}', { status: 404 })
  const text = JSON.stringify(FILES[path])
  return Response.json({ content: btoa(text), sha: 's', size: text.length })
}

async function app() {
  vi.resetModules()
  const store = await import('./store')
  const lib = await import('../lib/store')
  const attach = await import('./attach')
  const staged = await import('./staged')
  const pin = await import('./pin')
  const phone = await import('./phone')
  store.connectBrain(phone.phoneBrain)
  const answered = async (id: string) => {
    for (let i = 0; store.getChats().answering.includes(id) && i < 500; i++) await new Promise((r) => setTimeout(r, 2))
    expect(store.getChats().answering).toEqual([])
    return store.getChats().files[id].file
  }
  return { ...store, ...attach, ...staged, ...pin, lib, answered }
}

beforeEach(() => {
  const data = new Map<string, string>([['jarvis.githubToken', 'not-a-secret-test-token']])
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    get length() { return data.size },
    key: (i: number) => [...data.keys()][i] ?? null,
  })
  // Object.keys(localStorage) is how the chat store lists chats
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setTimeout, clearTimeout }))
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'Macintosh' })
  vi.stubGlobal('fetch', outside)
  clearChatMemory()
  toModel = []
  servicesDown = false
  secDown = false
})
afterEach(() => vi.unstubAllGlobals())

describe('$CODE', () => {
  it('finds codes, and leaves money alone', async () => {
    const { codesIn } = await app()
    expect(codesIn('compare $nvda and $AMD, $BHP.AX. $nvda again')).toEqual(['NVDA', 'AMD', 'BHP.AX'])
    expect(codesIn('I have $500, A$20 and US$m to spend')).toEqual([])
  })

  it('pulls in price, news, figures, trades and the holding, with sources and no amounts', async () => {
    const t = await app()
    t.lib.setState(() => ({ lots: FILES['holdings/lots.json'] as never }))
    const [a] = await t.gatherCodes(['NVDA'])
    const words = a.parts.map((p) => p.text).join('\n')
    expect(words).toContain('Price: 181 USD')
    expect(words).toContain('Chip rules tighten')
    expect(words).toContain('Jane Made-up')
    expect(words).toMatch(/Your holding[\s\S]*weight 100\.0%/)
    for (const amount of ['7331', '123.45', '7.77']) expect(words).not.toContain(amount)
    expect(a.sources.map((s) => s.url)).toContain('https://finance.yahoo.com/quote/NVDA')
  })

  it('says so when a code is unknown, and looks nothing else up for it', async () => {
    const { gatherCodes } = await app()
    const list = await gatherCodes(['ZZZQ'])
    expect(list).toHaveLength(1)
    expect(list[0].label).toBe('$ZZZQ: not found')
    expect(list[0].parts[0].text).toContain('[NO DATA: Yahoo Finance gave no price for ZZZQ')
    expect(list[0].sources).toEqual([])
  })

  it('says the service is down rather than that the code is unknown', async () => {
    servicesDown = true
    const { gatherCodes } = await app()
    expect((await gatherCodes(['NVDA']))[0].parts[0].text).toContain('couldn’t be reached')
  })

  it('puts two companies side by side in a table, and an unknown one says so beside it', async () => {
    const { gatherCodes } = await app()
    const list = await gatherCodes(['NVDA', 'AMD', 'ZZZQ'])
    expect(list.map((a) => a.label)).toEqual(['Comparison: NVDA, AMD', '$ZZZQ: not found'])
    const table = list[0].parts[0].text
    expect(table).toContain('| Figure | NVDA | AMD |')
    expect(table).toContain('| Price | 181 USD | 214 USD |')
    expect(table).toContain('[NO DATA]') // the pretend accounts are empty
    expect(table).toMatch(/NVDA: price Yahoo Finance, last trade .+accounts SEC EDGAR, fetched/)
  })
})

describe('a comparison’s sources', () => {
  it('names SEC only for accounts that were really read, at the time they were fetched', async () => {
    const { gatherCodes } = await app()
    const [read] = await gatherCodes(['NVDA', 'AMD'])
    expect(read.sources.filter((s) => s.name.startsWith('SEC')).map((s) => [s.name, s.at])).toEqual([
      ['SEC EDGAR filings (NVDA)', '2026-12-24T21:00:00.000Z'],
      ['SEC EDGAR filings (AMD)', '2026-12-24T21:00:00.000Z'],
    ])
    secDown = true
    const [failed] = await gatherCodes(['NVDA', 'AMD'])
    expect(failed.parts[0].text).toContain('accounts [NO DATA: EDGAR is down]')
    expect(failed.sources.filter((s) => s.name.startsWith('SEC'))).toEqual([])
  })
})

describe('a chat starts knowing the thing it came from', () => {
  it('Ask about this waits at the bar until send, and nothing leaves before that', async () => {
    const t = await app()
    await t.askAbout(async () => t.aboutStory(story as never, new Map([['abc', { id: 'abc', name: 'ABC News' } as never]])))
    expect(t.staged(t.BAR).list.map((a) => a.label)).toEqual(['Story: Chip rules tighten'])
    expect(toModel).toEqual([])

    expect(t.quickSend('what does this mean?', t.staged(t.BAR).list)).toBe(true)
    const id = t.getChats().quick!
    const file = await t.answered(id)
    expect(chatOk(file)).toBe(true)
    // the model got the story as looked-up data, and only a model that keeps nothing
    const body = JSON.parse(toModel[0]) as { messages: { role: string; content: string | null }[]; provider: { data_collection: string } }
    expect(body.messages.find((m) => m.role === 'tool')?.content).toContain('Chip export rules tighten')
    expect(body.provider.data_collection).toBe('deny')
    expect((file.messages[1] as Answer).sources).toContainEqual({ name: 'ABC News', url: 'https://www.abc.net.au/news/s1', at: '2026-12-24T21:00:00.000Z' })
    // the Mac brain gets the same thing, in the words of the question
    expect(sentText(file.messages[0] as Question)).toContain('Chip export rules tighten')
  })

  it('his own words about it go to the online AI with amounts taken out', async () => {
    const t = await app()
    const widget = { id: 'wnote1', kind: 'note', title: 'My plan', ticker: null, settings: { text: 'x' } } as unknown as Widget
    const a = await t.aboutWidget(widget, 'I own 7331 shares and paid $123.45')
    t.quickSend('is this still right?', [a])
    await t.answered(t.getChats().quick!)
    expect(toModel[0]).toContain('My plan')
    expect(toModel[0]).not.toContain('7331')
    expect(toModel[0]).not.toContain('123.45')
  })

  it('a trade and a share know who, what and his saved decisions', async () => {
    const t = await app()
    const trade = t.aboutTrade({ key: 'k', group: 'director', side: 'sell', what: 'Sale', who: 'Jane Made-up', role: 'Director', ticker: 'NVDA', company: 'Nvidia', date: '2026-12-20', filed: '2026-12-22', shares: 1000, price: 180, value: 180000, amount: null, after: null, note: null, url: 'https://www.sec.gov/x' } as never)
    expect(trade.parts[0].text).toContain('Sale of NVDA (Nvidia) by Jane Made-up')
    expect(trade.sources[0].url).toBe('https://www.sec.gov/x')

    t.lib.saveDecision(null, { ticker: 'NVDA', action: 'pass', day: '2026-12-01', reason: 'Too dear for me' })
    const share = await t.aboutShare('nvda')
    expect(share.parts.at(-1)!.text).toContain('Decided not to buy. Why: Too dear for me')
    expect(share.parts.at(-1)!.tool).toBeUndefined()
  })
})

describe('pin an answer', () => {
  it('makes a working research widget with its sources, on that share’s page', async () => {
    const t = await app()
    t.quickSend('what is going on with $NVDA?', await t.gatherCodes(['NVDA']))
    const file = await t.answered(t.getChats().quick!)
    t.pinAnswer(file.messages[1].id)
    const [w] = t.lib.getState().widgets.widgets
    expect(problem(w)).toBeNull()
    expect(okWidget(w)).toBe(true)
    expect(w).toMatchObject({ kind: 'research', ticker: 'NVDA' })
    const s = w.settings as { text: string; sources: { name: string; url: string; accessed: string }[] }
    expect(s.text).toContain('It is about export rules.')
    expect(s.sources.map((x) => x.url)).toContain('https://finance.yahoo.com/quote/NVDA')
    expect(s.text).toContain('Also used:') // sources without a web address are named, not given one
  })

  it('with no web address it is a note that names the sources, and a long one still fits', async () => {
    const { answerWidget } = await app()
    const a: Answer = { id: 'mabc1234', role: 'assistant', text: 'x'.repeat(5000), at: AT, model: 'test', sources: [{ name: 'A report', at: AT }] }
    const w = answerWidget('wabc1234', 'Title', undefined, a)
    expect(w.kind).toBe('note')
    expect((w.settings.text as string).length).toBeLessThanOrEqual(2000)
    expect(w.settings.text).toContain('Sources: A report')
    expect(answerWidget('wabc1235', 'T', undefined, { ...a, sources: [] }).settings.text).toContain('No source was given')
  })

  it('a comparison pins as a live table', async () => {
    const t = await app()
    const [a] = await t.gatherCodes(['NVDA', 'AMD'])
    t.pinTable(a)
    const [w] = t.lib.getState().widgets.widgets
    expect(problem(w)).toBeNull()
    expect(w).toMatchObject({ kind: 'table', settings: { symbols: ['NVDA', 'AMD'] } })
  })
})

describe('only what is shown is sent', () => {
  it('takes whole attachments while they fit beside the question, and names the rest', async () => {
    const { fitAttached, sentText, MAX_SENT } = await import('./core')
    const one = (label: string) => ({ label, parts: [{ text: 'x'.repeat(9000) }], sources: [] })
    const split = (question: string) => Object.values(fitAttached([one('a'), one('b'), one('c')], question)).map((l) => l.map((a) => a.label))
    expect(split('why?')).toEqual([['a', 'b'], ['c']])
    expect(split('q'.repeat(12_000))).toEqual([[], ['a', 'b', 'c']])
    const q: Question = { id: 'mabc1234', role: 'user', text: 'why?', at: AT, device: 'Mac', attached: [one('a'), one('b'), one('c')] }
    expect(sentText(q).length).toBeLessThanOrEqual(MAX_SENT)
  })

  it('what did not fit is not saved as sent', async () => {
    const t = await app()
    const one = (label: string) => ({ label, parts: [{ tool: 'get_news', text: 'x'.repeat(12_000) }], sources: [] })
    t.quickSend('what now?', [one('a'), one('b')])
    const file = await t.answered(t.getChats().quick!)
    expect((file.messages[0] as Question).attached?.map((a) => a.label)).toEqual(['a'])
  })

  it('three attached things all reach the online AI', async () => {
    const t = await app()
    const one = (n: number) => ({ label: `Thing ${n}`, sources: [], parts: ['get_company_figures', 'get_news', 'get_trades'].map((tool) => ({ tool, text: `fact-${n}-${tool}` })) })
    t.quickSend('what now?', [one(1), one(2), one(3)])
    await t.answered(t.getChats().quick!)
    for (const n of [1, 2, 3]) expect(toModel[0]).toContain(`fact-${n}-get_trades`)
  })
})
