// Settings → Holdings → Your limits: empty until he fills them in, and says what counts.
import { expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { NO_LIMITS } from '../limits'

const h = vi.hoisted(() => ({ limits: null as unknown, spread: { positions: [] as unknown[], looks: {} } }))
vi.mock('./useSpread', () => ({ useSpread: () => ({ ...h.spread, limits: h.limits }) }))
vi.mock('../../lib/store', () => ({ useStore: <T,>(f: (s: unknown) => T) => f({ limits: h.limits }), setLimits: () => {}, setCountry: () => {} }))
const { LimitsEditor } = await import('./LimitsEditor')

const Group = ({ title, note, children }: { title: string; note?: string; children: ReactNode }) => <section><h3>{title}</h3><p>{note}</p>{children}</section>

it('starts empty, then shows what he saved', () => {
  h.limits = NO_LIMITS
  const empty = renderToStaticMarkup(<LimitsEditor Group={Group} />)
  expect(empty).toContain('<h3>Your limits</h3><p>Shown on your Portfolio page and checked before the view')
  expect(empty.match(/value=""/g)).toHaveLength(6)
  expect(empty).toContain('ETFs that invest in the US, wherever they are listed')
  expect(empty).not.toContain('Where each one invests')
  h.limits = { ...NO_LIMITS, company: 15, us: 32.5 }
  const html = renderToStaticMarkup(<LimitsEditor Group={Group} />)
  expect(html).toContain('value="15"')
  expect(html).toContain('value="32.5"')
})

it('lists where each holding counts, and asks only about what no source knows', () => {
  const pos = (ticker: string, type: string) => ({ ticker, name: ticker, type, currency: 'AUD', valueAud: 10 })
  h.limits = { ...NO_LIMITS, us: 33, usAim: 37, funds: 55, etfs: 60 }
  h.spread = { positions: [pos('IVV.AX', 'ETF'), pos('X.AX', 'ETF'), pos('BHP.AX', 'EQUITY'), pos('M', 'MUTUALFUND')], looks: { 'IVV.AX': { split: { countries: [{ code: 'US', pct: 99.8 }], rest: 0.2, date: '2026-12-24', source: 'Fund company', url: '' } }, 'X.AX': { why: 'no figures' } } }
  const html = renderToStaticMarkup(<LimitsEditor Group={Group} />)
  expect(html).toMatch(/United States 99\.8%.*Fund company, 24 Dec 2026/)
  expect(html).not.toContain('Country IVV.AX invests in')
  expect(html).toContain('country not known')
  expect(html).toContain('Country X.AX invests in')
  expect(html).toContain('Where it is listed: Australia')
  expect(html).not.toContain('Country M invests in')
  expect(html).toContain('add up to 115%')
  expect(html).toContain('Your US aim is above the most')
})
