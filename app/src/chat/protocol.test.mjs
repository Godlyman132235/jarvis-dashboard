// The AI Assistant's side is built from docs/chat-protocol.md alone, so its table of limits must say exactly what
// Jarvis enforces: every field, whether it may be left out, its lengths, its choices, and a working example.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FIELDS, readLine } from './protocol'

const page = readFileSync(new URL('../../../docs/chat-protocol.md', import.meta.url), 'utf8')
const rows = [...page.matchAll(/^\| `([a-z ]+)\.([A-Za-z]+\??)` \| (.+) \| `(.+)` \|$/gm)].map(([, group, field, limit, example]) => ({ group, field, limit, example: JSON.parse(example) }))
const number = (s) => Number(s.replaceAll(',', ''))

it('lists every field Jarvis checks, and no others', () => {
  const checked = Object.entries(FIELDS).flatMap(([g, fields]) => Object.keys(fields).map((f) => `${g}.${f}`))
  expect(rows.map((r) => `${r.group}.${r.field}`).sort()).toEqual(checked.sort())
})

describe.each(rows)('$group.$field', ({ group, field, limit, example }) => {
  const ok = FIELDS[group][field]
  it('has the limit the page gives', () => {
    expect(ok(example)).toBe(true)
    expect(ok('')).toBe(false)
    expect(ok(null)).toBe(`${group}.${field}` === 'watchlist.ticker')
    const text = /^text, ([\d,]+) to ([\d,]+)/.exec(limit)
    const list = /^list, up to ([\d,]+)/.exec(limit)
    const choice = /^one of [`"\d]/.test(limit)
    if (text) {
      const [min, max] = [number(text[1]), number(text[2])]
      expect([min - 1, min, max, max + 1].map((l) => ok('x'.repeat(l)))).toEqual([false, true, true, false])
    } else if (list) {
      const max = number(list[1])
      expect([max, max + 1].map((l) => ok(Array(l).fill(example[0])))).toEqual([true, false])
      const each = /text of ([\d,]+) to ([\d,]+)/.exec(limit)
      if (each) expect([number(each[2]), number(each[2]) + 1].map((l) => ok(['x'.repeat(l)]))).toEqual([true, false])
    } else if (choice) {
      const all = [...limit.split(' (')[0].matchAll(/`([^`]+)`/g)].map((m) => JSON.parse(m[1]))
      expect(all.every(ok)).toBe(true)
      expect(ok('something-else')).toBe(false)
    } else {
      const max = /up to ([\d,]+)/.exec(limit) ?? /, as above/.exec(limit)
      if (max) {
        const l = max[1] ? number(max[1]) : 2000
        const fill = String(example).startsWith('http') ? (k) => `https://${'x'.repeat(k - 8)}` : (k) => (group === 'watchlist' ? 'X' : 'x').repeat(k)
        expect([l, l + 1].map((k) => ok(fill(k)))).toEqual([true, false])
      }
    }
  })
})

it('every example line on the page is one Jarvis takes', () => {
  const part = page.slice(page.indexOf('## From the assistant'), page.indexOf('## Every field'))
  const lines = [...part.matchAll(/`(\{"v":1.+\})` \|$/gm)].map((m) => m[1]).filter((l) => !l.includes('{…}')).map((l) => l.replace('https://…', 'https://example.com'))
  expect(lines).toHaveLength(6)
  for (const l of lines) expect(readLine(l), l).toBeTruthy()
})

it('a source or block time needs what the page says', () => {
  expect(FIELDS.source.at('2026-12-25T01:00Z')).toBe(false) // no seconds
  expect(FIELDS.source.at('2026-12-25T01:00:00')).toBe(false) // no zone
  expect(FIELDS.block.start('2026-12-25T01:00:00')).toBe(false)
  expect(FIELDS.todo['due?']('2026-02-30')).toBe(false)
})
