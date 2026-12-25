// Chats on two devices, against a pretend GitHub. Each device is a fresh copy of the app with its own storage.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appNameOf, featuresOf } from '../editionCore'

declare const Buffer: { from(s: string, enc?: string): { toString(enc: string): string } } // Node's own; the app has no Node types
/** The data repo: path → text, with the sha rules GitHub uses (a write needs the current sha). */
const repo = new Map<string, { text: string; sha: string }>()
let calls: { method: string; path: string }[] = []
let shas = 0
const reply = (status: number, body: unknown = {}) => new Response(status === 304 ? null : JSON.stringify(body), { status })
async function github(url: string, init: RequestInit = {}): Promise<Response> {
  const path = url.split('/contents/')[1]
  const method = init.method ?? 'GET'
  calls.push({ method, path })
  const f = repo.get(path)
  if (method === 'PUT') {
    const b = JSON.parse(String(init.body)) as { content: string; sha?: string }
    if (f && b.sha !== f.sha) return reply(b.sha ? 409 : 422)
    repo.set(path, { text: Buffer.from(b.content, 'base64').toString('utf8'), sha: `s${++shas}` })
    return reply(200)
  }
  if (method !== 'GET') return reply(500)
  if (f) return reply(200, { content: Buffer.from(f.text).toString('base64'), sha: f.sha, size: f.text.length })
  const names = [...repo.keys()].filter((k) => k.startsWith(`${path}/`)).map((k) => k.slice(path.length + 1))
  return names.length ? reply(200, names.map((name) => ({ name, type: 'file' }))) : reply(404)
}
const stored = (path: string) => JSON.parse(repo.get(path)!.text)
const puts = (path: string) => calls.filter((c) => c.method === 'PUT' && c.path === path).length
const gets = (path: string) => calls.filter((c) => c.method === 'GET' && c.path === path).length

let online = true
type Storage = Record<string, string>
function use(storage: Storage) {
  vi.stubGlobal('localStorage', new Proxy(storage, {
    get: (s, k: string) =>
      k === 'getItem' ? (n: string) => (Object.hasOwn(s, n) ? s[n] : null)
      : k === 'setItem' ? (n: string, v: string) => void (s[n] = String(v))
      : k === 'removeItem' ? (n: string) => void delete s[n]
      : s[k],
  }))
}
/** Start (or restart) the app on a device. */
async function device(storage: Storage) {
  use(storage)
  storage['jarvis.githubToken'] ??= 'github_pat_test'
  storage['jarvis.dataRepo'] ??= 'someone/test-data'
  vi.resetModules()
  const sync = await import('../lib/sync')
  const store = await import('./store')
  const core = await import('./core')
  return {
    ...store,
    ...core,
    storage,
    syncChat: sync.syncChat,
    sync: async () => {
      use(storage)
      await sync.syncNow()
    },
    texts: (id: string) => store.getChats().files[id]?.file.messages.map((m) => m.text),
  }
}

beforeEach(() => {
  repo.clear()
  calls = []
  online = true
  vi.stubGlobal('navigator', { get onLine() { return online }, userAgent: 'Macintosh' })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('fetch', vi.fn(github))
})
afterEach(() => {
  vi.doUnmock('../edition')
  vi.unstubAllGlobals()
})

describe('two devices', () => {
  it('editing different chats lose nothing', async () => {
    const mac = await device({})
    const a = mac.startChat('portfolio', 'What moved today?')!
    await mac.sync()
    const phone = await device({})
    const b = phone.startChat('stock-ideas', 'Copper miners')!
    phone.addProject('School')
    await phone.sync()
    use(mac.storage)
    mac.ask(a, 'And yesterday?')
    mac.updateChat(a, { title: 'Daily moves' })
    await mac.sync()
    await phone.sync()
    for (const d of [mac, phone]) {
      expect(d.getChats().index.chats.map((c) => c.title).sort()).toEqual(['Copper miners', 'Daily moves'])
      expect(d.getChats().index.projects.map((p) => p.name)).toContain('School')
    }
    expect(stored(`chats/portfolio/${a}.json`).messages.map((m: { text: string }) => m.text)).toEqual(['What moved today?', 'And yesterday?'])
    expect(stored(`chats/stock-ideas/${b}.json`).messages).toHaveLength(1)
  })

  it('writing in the same chat at the same time keep both messages', async () => {
    const mac = await device({})
    const id = mac.startChat(mac.QUICK, 'First')!
    await mac.sync()
    const phone = await device({})
    await phone.sync()
    phone.viewChat(id)
    await phone.syncChat(id)
    phone.ask(id, 'From the phone')
    use(mac.storage)
    mac.ask(id, 'From the Mac')
    await mac.sync()
    await phone.sync()
    use(mac.storage)
    mac.viewChat(id)
    await mac.sync()
    expect(mac.texts(id)!.sort()).toEqual(['First', 'From the Mac', 'From the phone'])
    expect(phone.texts(id)!.sort()).toEqual(['First', 'From the Mac', 'From the phone'])
  })

  it('offline then online keeps both, also after the app was closed offline', async () => {
    const mac = await device({})
    const id = mac.startChat('portfolio', 'Before')!
    await mac.sync()
    online = false
    mac.ask(id, 'Written offline')
    const offlineChat = mac.startChat(mac.QUICK, 'New offline chat')!
    await mac.sync()
    expect(stored(`chats/portfolio/${id}.json`).messages).toHaveLength(1)
    const again = await device(mac.storage) // closed and opened again
    expect(again.texts(id)).toEqual(['Before', 'Written offline'])
    expect(again.unsavedChats().sort()).toEqual([id, offlineChat].sort())
    online = true
    const phone = await device({})
    await phone.sync()
    phone.viewChat(id)
    await phone.syncChat(id)
    phone.ask(id, 'From the phone')
    await phone.sync()
    await again.sync()
    expect(stored(`chats/portfolio/${id}.json`).messages.map((m: { text: string }) => m.text).sort()).toEqual(['Before', 'From the phone', 'Written offline'])
    expect(repo.has(`chats/quick/${offlineChat}.json`)).toBe(true)
    expect(again.unsavedChats()).toEqual([])
  })

  it('moving a chat keeps its messages while another device still writes in it', async () => {
    const mac = await device({})
    const id = mac.startChat(mac.QUICK, 'Quick one')!
    await mac.sync()
    const phone = await device({})
    await phone.sync()
    phone.viewChat(id)
    await phone.syncChat(id)
    use(mac.storage)
    mac.updateChat(id, { project: 'portfolio' })
    await mac.sync()
    use(phone.storage)
    phone.ask(id, 'Still here')
    await phone.sync()
    expect(phone.chatsIn(phone.getChats().index, 'portfolio').map((c) => c.id)).toEqual([id])
    expect(stored(`chats/quick/${id}.json`).messages).toHaveLength(2)
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  })
})

describe('few reads and writes', () => {
  it('reads a chat file only once it is opened', async () => {
    const mac = await device({})
    const ids = ['One', 'Two', 'Three'].map((t) => mac.startChat(mac.QUICK, t)!)
    await mac.sync()
    const phone = await device({})
    calls = []
    await phone.sync()
    expect(phone.getChats().index.chats).toHaveLength(3)
    expect(calls.filter((c) => c.path.startsWith('chats/quick/'))).toEqual([])
    phone.viewChat(ids[1])
    await phone.syncChat(ids[1])
    expect(calls.filter((c) => c.path.startsWith('chats/quick/')).map((c) => c.path)).toEqual([`chats/quick/${ids[1]}.json`])
    expect(phone.texts(ids[1])).toEqual(['Two'])
  })

  it('a question and its finished answer are one save, and nothing more is written after that', async () => {
    const mac = await device({})
    const id = mac.startChat('portfolio', 'Hello')!
    await mac.sync()
    const path = `chats/portfolio/${id}.json`
    calls = []
    const question = mac.ask(id, 'What moved?', { hold: true })!
    await mac.sync() // the 45 s round while the answer is still being written
    expect(puts(path)).toBe(0)
    mac.finishAnswer(id, question, { text: 'Made-up answer', full: 'Made-up long explanation', model: 'test-model', sources: [{ name: 'Example', at: '2026-12-25T01:00:00Z' }] })
    await mac.sync()
    expect(puts(path)).toBe(1)
    await mac.sync()
    await mac.sync()
    expect(puts(path)).toBe(1)
    expect(gets(path)).toBeLessThanOrEqual(2)
    expect(stored(path).messages.at(-1)).toMatchObject({ role: 'assistant', text: 'Made-up answer', full: 'Made-up long explanation', model: 'test-model', sources: [{ name: 'Example' }] })
    expect(mac.chatOk(stored(path)) && mac.indexOk(stored('chats/projects.json'))).toBe(true)
  })
})

describe('trouble', () => {
  it('a broken file is reported and never written over, and other chats still sync', async () => {
    const mac = await device({})
    const bad = mac.startChat(mac.QUICK, 'Mine')!
    const good = mac.startChat(mac.QUICK, 'Good')!
    repo.set(`chats/quick/${bad}.json`, { text: '{"messages":"?"}', sha: 'x' })
    await mac.sync()
    expect(repo.get(`chats/quick/${bad}.json`)!.text).toBe('{"messages":"?"}')
    expect(repo.has(`chats/quick/${good}.json`)).toBe(true)
    expect(mac.texts(bad)).toEqual(['Mine'])
    await expect(mac.syncChat(bad)).rejects.toThrow('left alone')
  })
  it('a chat known by name whose messages have not arrived says so', async () => {
    const mac = await device({})
    const id = mac.startChat(mac.QUICK, 'Mine')!
    await mac.sync()
    repo.delete(`chats/quick/${id}.json`)
    const phone = await device({})
    await phone.sync()
    expect(await phone.syncChat(id)).toBe('missing')
  })
  it('full storage drops only chats that are safely in the data repo', async () => {
    const mac = await device({})
    const safe = mac.startChat(mac.QUICK, 'x'.repeat(5000))!
    await mac.sync()
    const kept = mac.startChat(mac.QUICK, 'y'.repeat(5000))!
    const s = mac.storage
    const limit = JSON.stringify(s).length + 500
    vi.stubGlobal('localStorage', new Proxy(s, {
      get: (_, k: string) =>
        k === 'getItem' ? (n: string) => (Object.hasOwn(s, n) ? s[n] : null)
        : k === 'removeItem' ? (n: string) => void delete s[n]
        : k === 'setItem' ? (n: string, v: string) => { if (JSON.stringify({ ...s, [n]: v }).length > limit) throw new Error('QuotaExceededError'); s[n] = v }
        : s[k],
    }))
    const newest = mac.startChat(mac.QUICK, 'z'.repeat(4000))!
    expect(Object.keys(s).filter((k) => k.startsWith('jarvis.chat.')).sort()).toEqual([kept, newest].map((id) => `jarvis.chat.${id}`).sort())
    expect(mac.texts(safe)).toHaveLength(1) // still on screen until the app closes
  })
})

it('archiving a project hides its chats; restoring one chat brings the project back', async () => {
  const mac = await device({})
  const id = mac.startChat('portfolio', 'Hello')!
  mac.updateProject('portfolio', { archived: true })
  expect(mac.archivedChats(mac.getChats().index).map((c) => c.id)).toEqual([id])
  mac.restoreChat(id)
  expect(mac.chatsIn(mac.getChats().index, 'portfolio').map((c) => c.id)).toEqual([id])
})

it('an empty or too long question is not saved', async () => {
  const mac = await device({})
  expect(mac.startChat(mac.QUICK, '  ')).toBeNull()
  expect(mac.startChat(mac.QUICK, 'x'.repeat(mac.MAX_QUESTION + 1))).toBeNull()
  expect(mac.getChats().index.chats).toEqual([])
})

describe('the friend’s Dashboard', () => {
  const asDashboard = () => vi.doMock('../edition', () => ({ EDITION: 'dashboard', IS_JARVIS: false, APP_NAME: appNameOf('dashboard'), FEATURES: featuresOf('dashboard') }))
  it('never reads or writes chats, and its address opens nothing', async () => {
    asDashboard()
    const his = await device({})
    await his.sync()
    expect(calls.length).toBeGreaterThan(0) // the rest of his data does sync
    expect(calls.filter((c) => c.path.startsWith('chats'))).toEqual([])
    expect(his.chatsBackup()).toEqual({})
    const nav = await import('../ui/nav')
    expect(nav.fromHash('#/chats')).toBeNull()
    expect(nav.fromHash('#/todo')).toBe('todo')
  })
  it('while Jarvis has the page', async () => {
    vi.resetModules()
    const nav = await import('../ui/nav')
    expect(nav.fromHash('#/chats')).toBe('chats')
  })
})

describe('the quick chat above the Ask bar', () => {
  /** An app that has not synced anything, with the requests list beside the chats. */
  async function bar(storage: Storage = {}) {
    const d = await device(storage)
    return { ...d, asks: (await import('../lib/store')).getState }
  }
  const answer = { text: 'Nothing big moved.', model: 'test-model', sources: [] }
  /** A pretend brain that answers only when told to. */
  function slowBrain() {
    let done!: (a: typeof answer) => void
    let fail!: (e: Error) => void
    const brain = vi.fn(() => new Promise<typeof answer>((ok, no) => ([done, fail] = [ok, no])))
    return { brain, done: (a = answer) => done(a), fail: () => fail(new Error('down')) }
  }
  const settled = () => new Promise((r) => setTimeout(r, 0))

  it('open, reply, close, reopen: one chat, kept', async () => {
    const d = await bar()
    expect(d.quickSend('What moved today?')).toBe(true)
    const id = d.getChats().quick!
    expect(d.getChats().index.chats).toMatchObject([{ id, project: d.QUICK }])
    expect(d.quickSend('And yesterday?')).toBe(true)
    expect(d.getChats().quick).toBe(id)
    d.setQuick(null) // Esc, X or a click outside
    expect(d.texts(id)).toEqual(['What moved today?', 'And yesterday?'])
    const again = await bar(d.storage) // even after the app is closed
    expect(again.recentChats(again.getChats().index, 4).map((c) => c.id)).toEqual([id])
    again.setQuick(id)
    again.quickSend('One more')
    expect(again.texts(id)).toEqual(['What moved today?', 'And yesterday?', 'One more'])
    again.setQuick(null)
    again.quickSend('Something else') // typing after closing starts a new one
    expect(again.getChats().quick).not.toBe(id)
    expect(again.getChats().index.chats).toHaveLength(2)
  })

  it('typing with the list open starts a new chat; an archived chat is not written into', async () => {
    const d = await bar()
    d.quickSend('First')
    const first = d.getChats().quick!
    d.setQuick(d.LIST)
    d.quickSend('Second')
    const second = d.getChats().quick!
    expect(second).not.toBe(first)
    d.updateChat(second, { archived: true })
    d.quickSend('Third')
    expect(d.texts(second)).toEqual(['Second'])
    expect(d.recentChats(d.getChats().index, 4).map((c) => c.title).sort()).toEqual(['First', 'Third'])
  })

  it('moves into a project, and stays in the panel', async () => {
    const d = await bar()
    d.quickSend('Copper miners')
    const id = d.getChats().quick!
    d.updateChat(id, { project: 'stock-ideas' })
    expect(d.getChats().quick).toBe(id)
    d.quickSend('And lithium')
    await d.sync()
    expect(stored('chats/projects.json').chats[0].project).toBe('stock-ideas')
    expect(stored(`chats/quick/${id}.json`).messages).toHaveLength(2)
  })

  it('until a brain is connected, what is typed is still an ask for Jarvis', async () => {
    const d = await bar()
    d.quickSend('add a to-do: buy milk')
    d.quickSend('and bread')
    expect(d.asks().requests.map((r) => [r.text, r.status])).toEqual([['add a to-do: buy milk', 'pending'], ['and bread', 'pending']])
    d.connectBrain(slowBrain().brain)
    d.quickSend('What moved?')
    expect(d.asks().requests).toHaveLength(2)
  })

  it('still says it is on the requests list after a reload, and on another device', async () => {
    /** The line under the unanswered question, as the app just started shows it. */
    const line = async (id: string) => {
      const { createElement } = await import('react')
      const { renderToStaticMarkup } = await import('react-dom/server')
      const { ChatStatus } = await import('./shared')
      return renderToStaticMarkup(createElement(ChatStatus, { id }))
    }
    const d = await bar()
    d.quickSend('add a to-do: buy milk')
    const id = d.getChats().quick!
    await bar(d.storage) // closed and opened again
    expect(await line(id)).toContain('went on your requests list')
    expect(await line(id)).not.toContain('use the Ask Jarvis bar')
    const mac = await bar(d.storage)
    await mac.sync()
    const phone = await bar()
    await phone.sync()
    await phone.syncChat(id)
    expect(await line(id)).toContain('went on your requests list')
    // a question typed on the Chats page was never filed, and must not say it was
    phone.sendQuestion(id, phone.QUICK, 'and bread')
    expect(await line(id)).toContain('use the Ask Jarvis bar')
    expect(phone.asks().requests.map((r) => r.text)).toEqual(['add a to-do: buy milk'])
  })

  it('opens on the same chat in the tab, taking the half-typed reply along', async () => {
    const d = await bar()
    d.quickSend('Copper miners')
    const id = d.getChats().quick!
    d.updateChat(id, { project: 'stock-ideas' })
    expect(d.openInTab('which are ')).toBe(true)
    expect(d.getChats().view).toEqual({ place: 'stock-ideas', chat: id })
    expect(d.getChats().quick).toBeNull()
    expect(d.drafts.get(id)).toBe('which are ')
    expect(d.openInTab('left in the bar')).toBe(false) // no quick chat showing
  })

  it('nothing is lost when the tab opens mid-answer', async () => {
    const d = await bar()
    const slow = slowBrain()
    d.connectBrain(slow.brain)
    d.quickSend('What moved today?')
    const id = d.getChats().quick!
    await settled()
    expect(d.getChats().answering).toEqual([id])
    expect(d.quickSend('too soon')).toBe(false) // one answer at a time: the bar keeps the words
    d.openInTab('')
    await d.sync() // the tab fetches the chat while the answer is on its way
    await d.syncChat(id)
    expect(d.texts(id)).toEqual(['What moved today?'])
    slow.done()
    await settled()
    expect(d.getChats().view.chat).toBe(id)
    expect(d.getChats().answering).toEqual([])
    expect(d.texts(id)).toEqual(['What moved today?', 'Nothing big moved.'])
    await d.sync()
    expect(stored(`chats/quick/${id}.json`).messages).toHaveLength(2)
    expect(d.unsavedChats()).toEqual([])
  })

  it('no answer, or an empty one, keeps and saves the question', async () => {
    const d = await bar()
    const slow = slowBrain()
    d.connectBrain(slow.brain)
    d.quickSend('One')
    const id = d.getChats().quick!
    await settled()
    slow.fail()
    await settled()
    d.quickSend('Two')
    await settled()
    slow.done({ ...answer, text: '  ' })
    await settled()
    expect(d.getChats().answering).toEqual([])
    expect(d.texts(id)).toEqual(['One', 'Two'])
    await d.sync()
    expect(stored(`chats/quick/${id}.json`).messages).toHaveLength(2)
  })
})
