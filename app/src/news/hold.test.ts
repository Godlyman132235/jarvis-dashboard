import { beforeEach, describe, expect, it, vi } from 'vitest'
import { countFresh, freshWaiting, offerNews, setReading } from './hold'

const st = (...urls: string[]) => ({ articles: urls.map((url) => ({ url })) })

describe('fresh news waits while someone is reading', () => {
  beforeEach(() => setReading(false))

  it('goes straight in at the top of the page', () => {
    const apply = vi.fn()
    offerNews(apply, 3)
    expect(apply).toHaveBeenCalledOnce()
    expect(freshWaiting()).toBe(0)
  })

  it('waits while scrolled down, then goes in once back at the top', () => {
    const apply = vi.fn()
    setReading(true)
    offerNews(apply, 3)
    expect(apply).not.toHaveBeenCalled()
    expect(freshWaiting()).toBe(3)
    setReading(false)
    expect(apply).toHaveBeenCalledOnce()
    expect(freshWaiting()).toBe(0)
  })

  it('a later refresh replaces the one that was waiting', () => {
    const first = vi.fn(), second = vi.fn()
    setReading(true)
    offerNews(first, 3)
    offerNews(second, 5)
    setReading(false)
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledOnce()
  })

  it('counts stories by link, so a regrouped story is not new', () => {
    expect(countFresh([st('a', 'b'), st('c')], [st('b', 'x'), st('c'), st('d')])).toBe(1)
  })
})
