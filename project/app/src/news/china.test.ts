import { describe, expect, it } from 'vitest'
import { chinaTopic, mixChina } from './china'
import type { Article, Story } from './core'

const art = (headline: string): Article => ({ outlet: 'x', headline, time: '2026-12-18T01:00:00Z', url: `https://x.example/${encodeURIComponent(headline)}` })
const story = (title: string, id = title): Story => ({ id, title, articles: [art(title)] }) as unknown as Story

describe('chinaTopic', () => {
  it('picks the topic of the first matching rule (Taiwan is checked first)', () => {
    expect(chinaTopic(story('Chinese warships near Taiwan'))).toBe('taiwan')
  })

  it.each([
    ['PLA navy holds drills', 'military'],
    ["China's exports fall as tariffs bite", 'economy'],
    ['Huawei unveils new chip', 'tech'],
    ['Hong Kong court sentences Jimmy Lai', 'hongkong'],
    ['Xi purges top officials', 'politics'],
    ['China and Australia hold talks', 'ties'],
    ['Pandas return to the zoo after a long break', 'society'],
  ])('"%s" is %s', (headline, topic) => {
    expect(chinaTopic(story(headline))).toBe(topic)
  })

  it('also reads the headlines of the articles, not only the title', () => {
    const s = { title: 'A quiet week', articles: [art('Huawei unveils new chip')] }
    expect(chinaTopic(s)).toBe('tech')
  })
})

describe('mixChina', () => {
  it('takes the best story of each topic in turn: taiwan, economy, military first; all kept, no duplicates', () => {
    const taiwan = Array.from({ length: 6 }, (_, i) => story(`Taiwan story ${i + 1}`))
    const economy = story("China's exports fall as tariffs bite")
    const military = story('PLA navy holds drills')
    const input = [...taiwan, economy, military]
    const out = mixChina(input)
    expect(out.slice(0, 3).map((s) => s.title)).toEqual(['Taiwan story 1', "China's exports fall as tariffs bite", 'PLA navy holds drills'])
    expect(out).toHaveLength(8)
    expect(new Set(out)).toHaveLength(8)
    expect(new Set(out.map((s) => s.title)).size).toBe(8)
    expect(out.every((s) => input.includes(s))).toBe(true)
  })

  it('keeps each topic in its own order', () => {
    const taiwan = [story('Taiwan first'), story('Taiwan second'), story('Taiwan third')]
    const economy = [story("China's exports fall"), story('Factory output slows')]
    const out = mixChina([...taiwan, ...economy])
    expect(out.filter((s) => chinaTopic(s) === 'taiwan').map((s) => s.title)).toEqual(['Taiwan first', 'Taiwan second', 'Taiwan third'])
    expect(out.filter((s) => chinaTopic(s) === 'economy').map((s) => s.title)).toEqual(["China's exports fall", 'Factory output slows'])
  })

  it('an empty list stays empty', () => {
    expect(mixChina([])).toEqual([])
  })
})
