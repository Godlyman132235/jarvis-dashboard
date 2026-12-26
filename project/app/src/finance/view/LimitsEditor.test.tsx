// Settings → Holdings → Your limits: empty until he fills them in, and says what counts.
import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { NO_LIMITS } from '../limits'

const h = vi.hoisted(() => ({ limits: null as unknown }))
vi.mock('../../lib/store', () => ({ useStore: <T,>(f: (s: unknown) => T) => f({ limits: h.limits }), setLimits: () => {} }))
const { LimitsEditor } = await import('./LimitsEditor')

it('starts empty, then shows what he saved', () => {
  h.limits = NO_LIMITS
  const empty = renderToStaticMarkup(<LimitsEditor />)
  expect(empty.match(/value=""/g)).toHaveLength(2)
  expect(empty).toContain('ETFs, mutual funds and crypto are not counted as US shares')
  h.limits = { ...NO_LIMITS, company: 15, us: 32.5 }
  const html = renderToStaticMarkup(<LimitsEditor />)
  expect(html).toContain('value="15"')
  expect(html).toContain('value="32.5"')
})
