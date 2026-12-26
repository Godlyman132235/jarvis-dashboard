// Settings → Holdings → Your limits: empty until he fills them in, and says what counts.
import { expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { NO_LIMITS } from '../limits'

const h = vi.hoisted(() => ({ limits: null as unknown }))
vi.mock('../../lib/store', () => ({ useStore: <T,>(f: (s: unknown) => T) => f({ limits: h.limits }), setLimits: () => {} }))
const { LimitsEditor } = await import('./LimitsEditor')

const Group = ({ title, note, children }: { title: string; note?: string; children: ReactNode }) => <section><h3>{title}</h3><p>{note}</p>{children}</section>

it('starts empty, then shows what he saved', () => {
  h.limits = NO_LIMITS
  const empty = renderToStaticMarkup(<LimitsEditor Group={Group} />)
  expect(empty).toContain('<h3>Your limits</h3><p>Checked before the view')
  expect(empty.match(/value=""/g)).toHaveLength(2)
  expect(empty).toContain('ETFs, mutual funds and crypto are not counted as US shares')
  h.limits = { ...NO_LIMITS, company: 15, us: 32.5 }
  const html = renderToStaticMarkup(<LimitsEditor Group={Group} />)
  expect(html).toContain('value="15"')
  expect(html).toContain('value="32.5"')
})
