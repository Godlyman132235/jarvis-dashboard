// Pinned widgets on two devices, against a pretend GitHub. Each device is a fresh copy of the app.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

declare const Buffer: { from(s: string, enc?: string): { toString(enc: string): string } }
const PATH = 'portfolio/widgets.json'
const repo = new Map<string, { text: string; sha: string }>()
let shas = 0
let puts = 0
let beforePut: (() => void) | null = null
const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status })
const put = (path: string, data: unknown) => void repo.set(path, { text: typeof data === 'string' ? data : JSON.stringify(data), sha: `s${++shas}` })
async function github(url: string, init: RequestInit = {}): Promise<Response> {
  const path = url.split('/contents/')[1]
  if (init.method === 'PUT') {
    if (path === PATH) {
      beforePut?.()
      beforePut = null
      puts++
    }
    const f = repo.get(path)
    const b = JSON.parse(String(init.body)) as { content: string; sha?: string }
    if (f && b.sha !== f.sha) return reply(409)
    put(path, Buffer.from(b.content, 'base64').toString('utf8'))
    return reply(200)
  }
  const f = repo.get(path)
  return f ? reply(200, { content: Buffer.from(f.text).toString('base64'), sha: f.sha, size: f.text.length }) : reply(404)
}
const stored = () => JSON.parse(repo.get(PATH)!.text)

async function device(storage: Record<string, string> = { 'jarvis.githubToken': 'test', 'jarvis.dataRepo': 'someone/test-data' }) {
  const use = () => vi.stubGlobal('localStorage', { getItem: (k: string) => storage[k] ?? null, setItem: (k: string, v: string) => void (storage[k] = v), removeItem: (k: string) => void delete storage[k] })
  use()
  vi.resetModules()
  const { syncNow } = await import('../../lib/sync')
  const { getState } = await import('../../lib/store')
  const { editWidgets } = await import('./store')
  const core = await import('./core')
  return { storage, core, edit: editWidgets, sync: async () => { use(); await syncNow() }, get file() { return getState().widgets }, ids: (t: string | null = null) => core.widgetsOn(getState().widgets, t).map((w) => w.id), state: getState }
}
type Device = Awaited<ReturnType<typeof device>>
const pin = (d: Device, id: string) => d.edit((f, who) => d.core.addWidget(f, { id, ticker: null, kind: 'note', title: id, settings: { text: 'x' }, size: 'm' }, who))

beforeEach(() => {
  repo.clear()
  puts = 0
  beforePut = null
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'Macintosh' })
  vi.stubGlobal('window', new EventTarget())
  vi.stubGlobal('fetch', vi.fn(github))
})
afterEach(() => vi.unstubAllGlobals())

describe('two devices', () => {
  it('keep each other’s adds, moves and removals', async () => {
    const mac = await device()
    pin(mac, 'w-one')
    pin(mac, 'w-two')
    await mac.sync()
    const phone = await device()
    await phone.sync()
    expect(phone.ids()).toEqual(['w-one', 'w-two'])
    // both change things before either syncs
    phone.edit((f, who) => phone.core.removeWidget(f, 'w-one', who))
    pin(phone, 'w-phone')
    mac.edit((f, who) => mac.core.changeWidget(f, 'w-one', { title: 'Changed on the Mac' }, who))
    mac.edit((f, who) => mac.core.moveWidget(f, 'w-two', 0, who))
    await phone.sync()
    await mac.sync()
    await phone.sync()
    for (const d of [mac, phone]) expect(d.ids()).toEqual(['w-two', 'w-phone'])
    expect(mac.file).toEqual(phone.file)
    expect(stored()).toEqual(mac.file)
    // the removal can be undone from the other device, and keeps the change made on the Mac
    const gone = mac.file.history.find((c) => c.action === 'remove')!
    mac.edit((f, who) => mac.core.undoChange(f, gone.id, who))
    expect(mac.file.widgets.find((w) => w.id === 'w-one')).toMatchObject({ title: 'Changed on the Mac', removed: false })
  })
  it('a write that lands in between is joined, not written over', async () => {
    const mac = await device()
    pin(mac, 'w-mac')
    const { addWidget, EMPTY } = mac.core
    beforePut = () => put(PATH, addWidget(EMPTY, { id: 'w-other', ticker: null, kind: 'note', title: 'Other', settings: { text: 'x' }, size: 'm' }, { by: 'jarvis', now: new Date().toISOString(), id: 'c-other' }))
    await mac.sync()
    expect(mac.ids().sort()).toEqual(['w-mac', 'w-other'])
    expect(stored().widgets).toHaveLength(2)
  })
  it('do not write in turns when nothing changed, and make no file before the first widget', async () => {
    const mac = await device()
    await mac.sync()
    expect(repo.has(PATH)).toBe(false)
    pin(mac, 'w-one')
    await mac.sync()
    const phone = await device()
    for (const d of [phone, mac, phone, mac]) await d.sync()
    expect(puts).toBe(1)
  })
  it('a file of the wrong shape is left alone, and the rest still syncs', async () => {
    put(PATH, { v: 9, widgets: 'x' })
    put('watchlist.json', [])
    const mac = await device()
    pin(mac, 'w-one')
    await mac.sync()
    expect(stored()).toEqual({ v: 9, widgets: 'x' })
    expect(mac.ids()).toEqual(['w-one'])
    expect(mac.state().lastSync).not.toBeNull()
  })
})
