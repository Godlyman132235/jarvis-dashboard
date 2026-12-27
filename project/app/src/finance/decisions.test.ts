import { describe, expect, it } from 'vitest'
import { decisionsOk, mergeDecisions, moveSince, type Decision } from './decisions'

const d: Decision = { id: 'd1', ticker: 'NVDA', action: 'buy', day: '2026-12-01', reason: 'Made up', price: { value: 100, currency: 'USD', at: '2026-12-01T00:00:00Z' }, later: '', created: '2026-12-01T00:00:00Z', updated: '2026-12-01T00:00:00Z' }

describe('the decision journal', () => {
  it('keeps both devices’ records, and the newer copy of one', () => {
    const newer = { ...d, later: 'Held up', updated: '2026-12-02T00:00:00Z' }
    const other = { ...d, id: 'd2', created: '2026-12-03T00:00:00Z' }
    expect(mergeDecisions([d], [newer, other])).toEqual([newer, other])
    expect(mergeDecisions([newer, other], [d])).toEqual([newer, other])
    expect(decisionsOk([newer, other])).toBe(true)
  })
  it('refuses a damaged file', () => {
    expect(decisionsOk([{ ...d, reason: '' }])).toBe(false)
    expect(decisionsOk([{ ...d, action: 'short' }])).toBe(false)
    expect(decisionsOk({})).toBe(false)
  })
  it('compares only prices in the same money', () => {
    expect(moveSince(d, { price: 110, currency: 'USD' })).toBeCloseTo(10)
    expect(moveSince(d, { price: 110, currency: 'AUD' })).toBeNull()
    expect(moveSince({ ...d, price: null }, { price: 110, currency: 'USD' })).toBeNull()
    expect(moveSince(d, null)).toBeNull()
  })
})
