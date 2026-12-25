import { describe, expect, it } from 'vitest'
import samples from '../../../tests/fixtures/chats.json'
import {
  archivedChats, chatOk, chatPath, chatsIn, indexOk, mergeChat, mergeIndex, QUICK, searchChats, stampAfter, STARTERS, titleFrom, whenPerth,
  type ChatFile, type ChatIndex, type ChatMeta, type Message,
} from './core'

const at = (min: number) => new Date(Date.UTC(2026, 11, 25, 1, min)).toISOString()
const meta = (id: string, p: Partial<ChatMeta> = {}): ChatMeta => ({ id, title: id, project: QUICK, folder: QUICK, archived: false, created: at(0), updated: at(0), last: at(0), ...p })
const ix = (chats: ChatMeta[], projects = STARTERS): ChatIndex => ({ projects, chats })
const q = (id: string, min: number, text = id): Message => ({ id, role: 'user', text, at: at(min), device: 'Mac' })
const file = (messages: Message[]): ChatFile => ({ id: 'cmabc123', created: at(0), messages })

describe('checks agree with the schemas', () => {
  it('accepts every good sample and refuses every bad one', () => {
    for (const g of samples['chats.projects'].good) expect(indexOk(g)).toBe(true)
    for (const b of samples['chats.projects'].bad) expect(indexOk(b), JSON.stringify(b).slice(0, 200)).toBe(false)
    for (const g of samples['chats.chat'].good) expect(chatOk(g)).toBe(true)
    for (const b of samples['chats.chat'].bad) expect(chatOk(b), JSON.stringify(b).slice(0, 200)).toBe(false)
  })
  it('starts with the four projects, in order', () => {
    expect(STARTERS.map((p) => p.name)).toEqual(['My portfolio', 'Stock ideas', 'News and economy', 'Learn investing'])
    expect(indexOk(ix([]))).toBe(true)
  })
})

describe('merging', () => {
  it('keeps a rename from one device and a new message from the other', () => {
    const phone = ix([meta('cmabc123', { title: 'Renamed', updated: at(5) })])
    const mac = ix([meta('cmabc123', { last: at(9) })])
    for (const m of [mergeIndex(phone, mac), mergeIndex(mac, phone)]) expect(m.chats[0]).toMatchObject({ title: 'Renamed', last: at(9) })
  })
  it('gives the same file whichever device joins them, so they never overwrite each other in turns', () => {
    const a = ix([meta('cb00000'), meta('ca00000', { title: 'A' })])
    const b = ix([meta('ca00000', { title: 'B' }), meta('cc00000')], [...STARTERS].reverse())
    expect(JSON.stringify(mergeIndex(a, b))).toBe(JSON.stringify(mergeIndex(b, a)))
    const x = file([q('mx00000', 2), q('mz00000', 1)])
    const y = file([q('my00000', 2), q('mz00000', 1)])
    expect(mergeChat(x, y)).toEqual(mergeChat(y, x))
    expect(mergeChat(x, y).messages.map((m) => m.id)).toEqual(['mz00000', 'mx00000', 'my00000'])
  })
  it('a renamed starter project beats the starter on a new device', () => {
    const renamed = ix([], STARTERS.map((p, i) => (i ? p : { ...p, name: 'Shares', updated: at(1) })))
    expect(mergeIndex(ix([]), renamed).projects[0].name).toBe('Shares')
    expect(mergeIndex(ix([]), renamed).projects).toHaveLength(4)
  })
  it('an edit is always newer than what it replaces, even with a slow clock', () => {
    expect(stampAfter(at(5), at(1)) > at(5)).toBe(true)
    expect(stampAfter(at(1), at(5))).toBe(at(5))
  })
})

describe('lists and search', () => {
  const projects = STARTERS.map((p) => (p.id === 'stock-ideas' ? { ...p, archived: true } : p))
  const index = ix([
    meta('cquick00', { title: 'Rate cut', last: at(1) }),
    meta('cport000', { title: 'Copper miners', project: 'portfolio', last: at(3) }),
    meta('cidea000', { title: 'Idea', project: 'stock-ideas' }),
    meta('cgone000', { title: 'Old', archived: true }),
    meta('clost000', { title: 'From a project not here yet', project: 'gother12', last: at(2) }),
  ], projects)
  it('shows a chat in one place, newest first, and nothing gets lost', () => {
    expect(chatsIn(index, QUICK).map((c) => c.id)).toEqual(['clost000', 'cquick00'])
    expect(chatsIn(index, 'portfolio').map((c) => c.id)).toEqual(['cport000'])
    expect(archivedChats(index).map((c) => c.id).sort()).toEqual(['cgone000', 'cidea000'])
  })
  it('finds names everywhere and words inside chats on this device', () => {
    const files = { cquick00: { file: file([q('ma00000', 1, 'What did the Reserve Bank say about inflation?')]) } }
    expect(searchChats(index, files, 'COPPER')[0].chat.id).toBe('cport000')
    const [hit] = searchChats(index, files, 'bank inflation')
    expect(hit.chat.id).toBe('cquick00')
    expect(hit.snippet).toContain('Reserve Bank')
    const long: Message = { id: 'mb00000', role: 'assistant', text: 'Short', full: 'Because lithium stockpiles grew', at: at(2), model: 'test-model', sources: [] }
    expect(searchChats(index, { cport000: { file: file([long]) } }, 'lithium short')[0]).toMatchObject({ chat: { id: 'cport000' }, snippet: expect.stringContaining('lithium') })
    expect(searchChats(index, files, 'nothing like this')).toEqual([])
    expect(searchChats(index, files, '  ')).toEqual([])
  })
  it('names a chat after its first question', () => {
    expect(titleFrom('  What moved\n my portfolio?  ')).toBe('What moved my portfolio?')
    const long = titleFrom('Why did the price of copper go up so much this week when demand from China is still falling')
    expect(long.length).toBeLessThanOrEqual(60)
    expect(long).toMatch(/\w…$/)
  })
  it('writes times in Perth time', () => {
    const now = new Date('2026-12-25T10:00:00Z')
    expect(whenPerth('2026-12-24T16:30:00Z', false, now)).toMatch(/^12:30\s?am$/i) // already the 25th in Perth
    expect(whenPerth('2026-12-24T15:30:00Z', true, now)).toMatch(/^24 Dec, 11:30\s?pm$/i)
    expect(whenPerth('2025-12-24T15:30:00Z', false, now)).toBe('24 Dec 2025')
  })
  it('a moved chat keeps its file', () => {
    expect(chatPath(meta('cmabc123', { project: 'portfolio' }))).toBe('chats/quick/cmabc123.json')
  })
})
