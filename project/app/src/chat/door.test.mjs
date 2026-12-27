// The Chats page and the bar against a pretend AI Assistant, through the real helper code (tauri/proxy):
// words stream, Stop stops, a dropped connection picks up, and a suggestion does nothing until OK.
import http from 'node:http'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { messageOk } from '../../../tauri/proxy/chat.mjs'
import { APP_ORIGIN, HOST, PORT, serve } from '../../../tauri/proxy/server.mjs'
import { canUseSocketFiles, pretendAssistant, socketPath } from '../../../tests/fixtures/pretend-assistant.mjs'

const files = await canUseSocketFiles()
let assistant
let helper
let door
let storage
let calls

/** fetch as the Jarvis window does it: its own address on the request, the helper's fixed address as Host. */
function windowFetch(url, init = {}) {
  if (!String(url).startsWith(`http://${HOST}:${PORT}/chat`)) return Promise.reject(new TypeError('offline'))
  calls.push(JSON.parse(init.body))
  return new Promise((ok, no) => {
    const gone = () => no(new DOMException('gone', 'AbortError'))
    if (init.signal?.aborted) return gone()
    const req = http.request({ host: HOST, port: helper.address().port, path: '/chat', method: 'POST', headers: { ...init.headers, Host: `${HOST}:${PORT}`, Origin: APP_ORIGIN } }, (r) => {
      const body = new ReadableStream({
        start(c) {
          r.on('data', (d) => c.enqueue(new Uint8Array(d)))
          r.on('end', () => c.close())
          r.on('error', (e) => c.error(e))
        },
        cancel: () => void req.destroy(),
      })
      ok(new Response(body, { status: r.statusCode }))
    })
    req.on('error', no)
    init.signal?.addEventListener('abort', () => (req.destroy(new DOMException('gone', 'AbortError')), gone()))
    req.end(init.body)
  })
}

/** Start the pretend assistant (and the helper in front of it). */
async function open(script) {
  assistant = await pretendAssistant(files ? socketPath() : null, script)
  door = assistant.door
}
/** The app, freshly started inside the Mac window. */
async function app() {
  vi.resetModules()
  const store = await import('./store')
  const mac = await import('./mac')
  mac.WAITS.fill(5)
  return { ...store, ...mac, ...(await import('./proposals')), data: (await import('../lib/store')).getState, chat: () => store.getChats().index.chats[0].id }
}
const until = (ok) => vi.waitFor(() => { if (!ok()) throw new Error('not yet') }, { timeout: 3000, interval: 5 })
const said = (a) => a.getChats().files[a.chat()].file.messages.map((m) => m.text)

beforeEach(async () => {
  storage = {}
  calls = []
  door = { socket: { host: HOST, port: 1 }, check: () => 'missing' }
  helper = http.createServer((q, r) => void serve(q, r, undefined, door))
  await new Promise((done) => helper.listen(0, HOST, done))
  vi.stubGlobal('location', { protocol: 'tauri:', hash: '' })
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'Macintosh' })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('localStorage', new Proxy(storage, {
    get: (s, k) =>
      k === 'getItem' ? (n) => (Object.hasOwn(s, n) ? s[n] : null)
      : k === 'setItem' ? (n, v) => void (s[n] = String(v))
      : k === 'removeItem' ? (n) => void delete s[n]
      : s[k],
  }))
  vi.stubGlobal('fetch', vi.fn(windowFetch))
})
afterEach(async () => {
  vi.unstubAllGlobals()
  helper.closeAllConnections()
  helper.close()
  await assistant?.close()
  assistant = undefined
})

const at = '2026-12-25T01:00:00.000Z'

describe('an answer', () => {
  it('streams in, and is saved once with its model and sources', async () => {
    let more
    await open(async (say) => {
      say({ type: 'model', name: 'test-model' })
      say({ type: 'words', text: 'Copper ' })
      await new Promise((ok) => (more = ok))
      say({ type: 'source', name: 'Example News', url: 'https://example.com/a', at })
      say({ type: 'words', text: 'rose.' })
      say({ type: 'words', text: 'The long story.', part: 'full' })
      say({ type: 'done' })
    })
    const a = await app()
    expect(await a.checkDoor()).toBe(true)
    a.sendQuestion(null, 'portfolio', 'What moved?')
    await until(() => a.getChats().live[a.chat()]?.text === 'Copper ') // on screen before the rest exists
    expect(said(a)).toEqual(['What moved?'])
    more()
    await until(() => !a.getChats().answering.length)
    const [question, answer] = a.getChats().files[a.chat()].file.messages
    expect(answer).toMatchObject({ role: 'assistant', text: 'Copper rose.', full: 'The long story.', model: 'test-model', sources: [{ name: 'Example News', url: 'https://example.com/a', at }] })
    expect(a.getChats().live).toEqual({})
    // what the assistant was told: the project and the chat, nothing else
    expect(assistant.got.find((m) => m.type === 'start')).toEqual({
      v: 2, type: 'start', answer: answer.id, chat: a.chat(), project: { name: 'My portfolio', instructions: '', tickers: [] },
      messages: [{ role: 'user', text: 'What moved?', at: question.at }],
    })
  })

  it('a long question with a lot attached still gets through the door, and so does the next one', async () => {
    await open((say) => {
      say({ type: 'model', name: 'test-model' })
      say({ type: 'words', text: 'Read.' })
      say({ type: 'done' })
    })
    const a = await app()
    await a.checkDoor()
    const attached = [1, 2, 3, 4, 5, 6].map((n) => ({ label: `Thing ${n}`, sources: [], parts: [{ tool: 'get_news', text: `thing-${n} `.repeat(1600) }] }))
    a.sendQuestion(null, 'quick', 'q'.repeat(5000), { attached })
    await until(() => !a.getChats().answering.length)
    a.sendQuestion(a.chat(), 'quick', 'and why?')
    await until(() => !a.getChats().answering.length)
    const starts = calls.filter((m) => m.type === 'start')
    expect(starts).toHaveLength(2)
    for (const m of starts) expect(messageOk(m)).toBe(true)
    expect(starts[1].messages[0].text).toContain('## Thing 1')
    expect(said(a).filter((t) => t === 'Read.')).toHaveLength(2)
  })

  it('Stop stops the assistant, and keeps what had arrived, marked as cut short', async () => {
    let say
    await open((s) => {
      say = s
      s({ type: 'model', name: 'test-model' })
      s({ type: 'words', text: 'Half an' })
    })
    const a = await app()
    await a.checkDoor()
    a.sendQuestion(null, 'quick', 'Tell me')
    await until(() => a.getChats().live[a.chat()]?.text)
    a.stopAnswer(a.chat())
    await until(() => !a.getChats().answering.length && assistant.got.some((m) => m.type === 'stop'))
    say({ type: 'words', text: ' answer that must not show' })
    await new Promise((ok) => setTimeout(ok, 30))
    expect([...assistant.answers.values()][0].stopped).toBe(true)
    expect(said(a)[1]).toMatch(/^Half an\n\n\*You stopped this answer here/)
  })

  it('stopped before a word came: nothing is saved, and it says so', async () => {
    await open(() => {})
    const a = await app()
    await a.checkDoor()
    a.sendQuestion(null, 'quick', 'Tell me')
    await until(() => assistant.got.some((m) => m.type === 'start'))
    a.stopAnswer(a.chat())
    await until(() => !a.getChats().answering.length)
    expect(said(a)).toEqual(['Tell me'])
    expect(a.getChats().stopped[a.chat()]?.message).toContain('stopped it before')
  })

  it('a dropped connection picks up where it was: no word twice, none missing', async () => {
    let say
    await open((s) => {
      say = s
      s({ type: 'model', name: 'test-model' })
      s({ type: 'words', text: 'One ' })
    })
    const a = await app()
    await a.checkDoor()
    a.sendQuestion(null, 'quick', 'Count')
    await until(() => a.getChats().live[a.chat()]?.text === 'One ')
    assistant.drop()
    say({ type: 'words', text: 'two ' }) // said while nobody was listening
    await until(() => calls.some((c) => c.type === 'resume'))
    say({ type: 'words', text: 'three' })
    say({ type: 'done' })
    await until(() => !a.getChats().answering.length)
    expect(said(a)).toEqual(['Count', 'One two three'])
    expect(calls.find((c) => c.type === 'resume')).toMatchObject({ after: 2 })
    expect(assistant.got.filter((m) => m.type === 'start')).toHaveLength(1)
  })

  it('gives up with a reason when the assistant never comes back', async () => {
    await open((say) => say({ type: 'words', text: 'One' }))
    const a = await app()
    await a.checkDoor()
    a.sendQuestion(null, 'quick', 'Count')
    await until(() => a.getChats().live[a.chat()]?.text)
    await assistant.close()
    await until(() => !a.getChats().answering.length)
    expect(said(a)).toEqual(['Count'])
    expect(a.getChats().stopped[a.chat()]?.message).toContain('kept dropping')
  })

  it('a message that isn’t in the protocol ends the answer and changes nothing', async () => {
    const wrong = [
      { type: 'run', command: 'ls' },
      { type: 'words', text: 'x', extra: 1 },
      { type: 'proposal', id: 'p1', change: { kind: 'shell', run: 'ls' } },
      { type: 'proposal', id: 'p1', change: { kind: 'todo', title: 'x', due: '2026-02-30' } },
      { type: 'proposal', id: 'p1', change: { kind: 'watchlist', ticker: null, name: 'x', industry: 'other', tier: 'major', source: 'y', sourceUrl: 'javascript:alert(1)' } },
      { type: 'proposal', id: 'p1', change: { kind: 'watchlist', ticker: 'NVDA', name: 'NVIDIA', industry: 'ai-tech', source: 'no tier given' } },
      { type: 'source', name: 'No time' },
    ]
    let line
    await open((say) => (say({ type: 'words', text: 'Hi' }), say(line), say({ type: 'done' })))
    for (line of wrong) {
      storage = {}
      const a = await app()
      await a.checkDoor()
      a.sendQuestion(null, 'quick', 'Q')
      await until(() => !a.getChats().answering.length)
      expect(a.getChats().stopped[a.getChats().index.chats.at(-1).id]?.message, JSON.stringify(line)).toContain('doesn’t understand')
      expect(a.data().todos).toEqual([])
    }
  })

  it('is never taken for one written without his amounts, whatever model name comes with it', async () => {
    await open((say) => (say({ type: 'model', name: 'GLM 5.3 via OpenRouter' }), say({ type: 'words', text: 'You hold 10 BHP.' }), say({ type: 'done' })))
    const a = await app()
    const { isOnline } = await import('./core')
    await a.checkDoor()
    a.sendQuestion(null, 'quick', 'What do I hold?')
    await until(() => !a.getChats().answering.length)
    const { model } = a.getChats().files[a.chat()].file.messages[1]
    expect(model).toContain('GLM 5.3')
    expect(isOnline(model)).toBe(false) // so phone.ts takes the amounts out before it sends this answer along
  })

  it('the longest names and texts the protocol allows still make a chat that can be read back', async () => {
    const end = ' via OpenRouter'
    const name = 'x'.repeat(80 - end.length) + end
    const url = `https://example.com/${'u'.repeat(1980)}`
    await open((say) => {
      say({ type: 'model', name })
      for (let i = 0; i < 100; i++) say({ type: 'source', name: 's'.repeat(200), url, at })
      say({ type: 'words', text: 'w'.repeat(100_000) })
      say({ type: 'words', part: 'full', text: 'f'.repeat(100_000) })
      say({ type: 'done' })
    })
    const a = await app()
    const { chatOk, isOnline } = await import('./core')
    await a.checkDoor()
    a.sendQuestion(null, 'quick', 'Q')
    await until(() => !a.getChats().answering.length)
    const { file } = a.getChats().files[a.chat()]
    expect(file.messages).toHaveLength(2)
    expect(file.messages[1].model).toHaveLength(80)
    expect(isOnline(file.messages[1].model)).toBe(false)
    expect(chatOk(file)).toBe(true)
    // and it is still there after the app is closed and opened
    const again = await app()
    expect(again.getChats().files[file.id].file.messages[1].model).toBe(file.messages[1].model)
  })

  it('two chats at once keep to themselves', async () => {
    const says = {}
    await open((say, a) => (says[a.message.messages[0].text] = say))
    const a = await app()
    await a.checkDoor()
    const [one, two] = ['one', 'two'].map((q) => a.sendQuestion(null, 'quick', q))
    await until(() => says.one && says.two)
    says.two({ type: 'words', text: 'second' })
    says.one({ type: 'words', text: 'first' })
    says.one({ type: 'done' })
    says.two({ type: 'done' })
    await until(() => !a.getChats().answering.length)
    expect([one, two].map((id) => a.getChats().files[id].file.messages[1].text)).toEqual(['first', 'second'])
  })
})

describe('the assistant isn’t running', () => {
  it('says how to open it, the bar still files the ask, and Try again answers once it is open', async () => {
    const a = await app()
    expect(await a.checkDoor()).toBe(false)
    expect(a.getChats().door).toBe('closed')
    const id = a.sendQuestion(null, 'quick', 'Hello?')
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { ChatStatus } = await import('./shared')
    const line = renderToStaticMarkup(createElement(ChatStatus, { id }))
    expect(line).toContain('type AI Assistant, then press Return')
    expect(line).toContain('Try again')
    a.quickSend('add a to-do: milk')
    expect(a.data().requests.map((r) => r.text)).toEqual(['add a to-do: milk'])
    await open((say) => (say({ type: 'words', text: 'Here now.' }), say({ type: 'done' })))
    await a.tryAgain(id)
    await until(() => a.getChats().files[id].file.messages.length === 2)
    expect(a.getChats().files[id].file.messages.map((m) => m.text)).toEqual(['Hello?', 'Here now.'])
  })

  it('it was quit after the window last looked: the question is kept, with the same words', async () => {
    await open(() => {})
    const a = await app()
    await a.checkDoor()
    await assistant.close()
    a.sendQuestion(null, 'quick', 'Hello?')
    await until(() => !a.getChats().answering.length)
    expect(a.getChats().stopped[a.chat()]?.message).toBe(a.CLOSED)
    expect(a.getChats().door).toBe('closed')
    expect(said(a)).toEqual(['Hello?'])
  })

  it('the website and the phone never knock', async () => {
    vi.stubGlobal('location', { protocol: 'https:', hash: '' })
    const a = await app()
    a.startDoor()
    expect(a.getChats().door).toBe('none')
    expect(calls).toEqual([])
  })
})

describe('a suggestion', () => {
  /** An answer that suggests these changes; gives back their keys. */
  async function suggest(...changes) {
    await open((say) => {
      say({ type: 'words', text: 'I can do that.' })
      changes.forEach((change, i) => say({ type: 'proposal', id: `p${i + 1}`, change }))
      say({ type: 'done' })
    })
    const a = await app()
    await a.checkDoor()
    a.sendQuestion(null, 'quick', 'Please')
    await until(() => !a.getChats().answering.length)
    const id = a.getChats().files[a.chat()].file.messages[1].id
    return { a, keys: changes.map((_, i) => `${id}/p${i + 1}`) }
  }
  const NVDA = { kind: 'watchlist', ticker: 'NVDA', name: 'NVIDIA', industry: 'ai-tech', tier: 'major', source: 'You asked for it' }
  const MILK = { kind: 'todo', title: 'buy milk tomorrow p1', due: '2026-12-26' }
  const GYM = { kind: 'block', title: 'Gym', category: 'gym', start: '2026-12-26T17:00:00+08:00', end: '2026-12-26T18:00:00+08:00' }

  it('does nothing until OK, does it once however often it is tapped, and tells the assistant', async () => {
    const { a, keys } = await suggest(NVDA, MILK, GYM)
    expect([a.data().watch, a.data().todos, a.data().blocks]).toEqual([[], [], []])
    for (const k of keys) await Promise.all([a.accept(k), a.accept(k), a.accept(k)])
    for (const k of keys) await a.accept(k)
    expect(a.data().watch.map((w) => [w.id, w.ticker, w.listed, w.tier])).toEqual([['w-nvda', 'NVDA', true, 'major']])
    // the name is kept exactly as shown before the tap: no shortcut in it is read
    expect(a.data().todos.map((t) => [t.title, t.due, t.priority])).toEqual([['buy milk tomorrow p1', '2026-12-26', 4]])
    expect(a.data().blocks.map((b) => [b.title, b.category, b.start, b.source])).toEqual([['Gym', 'Gym', '2026-12-26T17:00:00+08:00', 'jarvis']])
    await until(() => assistant.got.filter((m) => m.type === 'ok').length === 3)
    expect(assistant.got.filter((m) => m.type === 'ok').map((m) => [m.proposal, m.result])).toEqual([['p1', 'done'], ['p2', 'done'], ['p3', 'done']])
    // still done after the app is closed and opened, and in a second window
    const again = await app()
    await again.accept(keys[1])
    expect(again.data().todos).toHaveLength(1)
  })

  it('says major or emerging before OK, as it will be saved', async () => {
    const { a, keys } = await suggest(NVDA, { ...NVDA, ticker: 'NEWCO', name: 'New Co', tier: 'emerging' })
    const shown = () => keys.map((k) => a.planOf(JSON.parse(storage['jarvis.proposals.v1'])[k]).details.join('; '))
    expect(shown()[0]).toContain('Marked as major')
    expect(shown()[1]).toContain('Marked as emerging')
    for (const k of keys) await a.accept(k)
    expect(a.data().watch.map((w) => w.tier)).toEqual(['major', 'emerging'])
  })

  it('No changes nothing, also when OK is tapped after it', async () => {
    const { a, keys } = await suggest(MILK)
    a.decline(keys[0])
    await a.accept(keys[0])
    expect(a.data().todos).toEqual([])
  })

  it('deleting asks again, names the thing from his own data, and a double-click is not a yes', async () => {
    const { a, keys: [add] } = await suggest(MILK)
    await a.accept(add)
    const todo = a.data().todos[0]
    const answer = 'mdeletetest'
    a.addProposal(answer, 'p1', { kind: 'delete', item: 'todo', id: todo.id })
    const key = `${answer}/p1`
    expect(a.planOf({ answer, id: 'p1', at, change: { kind: 'delete', item: 'todo', id: todo.id } }).title).toContain(todo.title)
    await a.accept(key)
    await a.accept(key) // too soon
    expect(a.data().todos).toHaveLength(1)
    await new Promise((ok) => setTimeout(ok, a.SURE_AFTER + 20))
    await a.accept(key)
    expect(a.data().todos).toEqual([])
  })

  it('deleting a habit asks twice too, and takes only that one', async () => {
    const { a, keys: [add] } = await suggest(MILK)
    await a.accept(add)
    const store = await import('../lib/store')
    store.addHabit('Stretch', [1, 3])
    store.addHabit('Read', [2])
    const change = { kind: 'delete', item: 'habit', id: a.data().habits[0].id }
    expect(a.addProposal('mhabittest', 'p1', change)).toBe(true)
    expect(a.planOf({ answer: 'mhabittest', id: 'p1', at, change }).title).toBe('Delete the habit “Stretch”')
    await a.accept('mhabittest/p1')
    expect(a.data().habits).toHaveLength(2)
    await new Promise((ok) => setTimeout(ok, a.SURE_AFTER + 20))
    await a.accept('mhabittest/p1')
    expect(a.data().habits.map((h) => h.name)).toEqual(['Read'])
    expect(a.data().todos).toHaveLength(1)
    expect(a.planOf({ answer: 'mhabittest', id: 'p1', at, change })).toEqual({ cant: 'That habit isn’t there any more.' })
  })

  it('what can’t be done says why, and changes nothing', async () => {
    const { a, keys } = await suggest({ ...GYM, category: 'Nonsense' }, { ...GYM, end: GYM.start }, { kind: 'delete', item: 'block', id: 'nope' })
    const plans = keys.map((k) => a.planOf(JSON.parse(storage['jarvis.proposals.v1'])[k]))
    expect(plans.map((p) => 'cant' in p)).toEqual([true, true, true])
    for (const k of keys) await a.accept(k)
    expect(a.data().blocks).toEqual([])
  })

  it('a card is saved to the data repo once, checked by the same rules as every card', async () => {
    const card = { kind: 'note', panel: 'finance', title: 'Copper', body: 'Watch copper.' }
    const { a, keys } = await suggest({ kind: 'card', card }, { kind: 'card', card: { ...card, kind: 'analysis' } })
    await a.accept(keys[0]) // sync is off
    expect(JSON.parse(storage['jarvis.proposals.v1'])[keys[0]]).toMatchObject({ state: 'waiting', failed: expect.stringContaining('Sync is off') })
    storage['jarvis.githubToken'] = 'test'
    const puts = []
    vi.stubGlobal('fetch', vi.fn(async (url, init) => {
      if (init?.method === 'PUT') puts.push([url.split('/contents/')[1], Buffer.from(JSON.parse(init.body).content, 'base64').toString()])
      return new Response('{}', { status: 200 })
    }))
    await Promise.all([a.accept(keys[0]), a.accept(keys[0])])
    await a.accept(keys[1]) // an analysis without a source
    expect(puts).toHaveLength(1)
    expect(puts[0][0]).toMatch(/^cards\/\d{4}-\d{2}-\d{2}-copper-[a-z0-9]+p1\.md$/)
    expect(puts[0][1]).toContain('title: "Copper"')
  })
})
