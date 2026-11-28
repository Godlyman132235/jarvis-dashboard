// The Mac app's bundled page asks its local helper; the website keeps same-address /api calls.
import { describe, expect, it } from 'vitest'
import { apiBase, apiUrl, LOCAL_API } from './api'

describe('apiUrl', () => {
  it('stays a same-address path on the website and in the dev server', () => {
    expect(apiUrl('/api/quotes?s=AAPL', { protocol: 'https:' })).toBe('/api/quotes?s=AAPL')
    expect(apiUrl('/api/fx?base=USD', { protocol: 'http:' })).toBe('/api/fx?base=USD')
  })
  it('goes to the local helper inside the Mac app', () => {
    expect(apiUrl('/api/chart?s=BHP.AX&range=1d', { protocol: 'tauri:' })).toBe('http://127.0.0.1:47321/api/chart?s=BHP.AX&range=1d')
    expect(LOCAL_API).toBe('http://127.0.0.1:47321')
  })
  it('has no base when there is no page (tests, jobs)', () => {
    expect(apiBase(undefined)).toBe('')
  })
})
