// Builds both copies of the app for real and searches every file: the view is in Sahaj's and nowhere in the friend's.
// @vitest-environment node
import { build, type Rollup } from 'vite'
import { afterAll, expect, it, vi } from 'vitest'

const VIEW_TEXT = ['Leans positive', 'Leans negative', 'No clear lean either way', 'What would change its mind', 'What big investors think', 'Your limits, checked first', 'The most in one company', 'research/investors.json']

async function filesOf(edition: string): Promise<string> {
  vi.stubEnv('VITE_EDITION', edition)
  const root = new URL('../../../', import.meta.url).pathname
  const out = (await build({ root, configFile: `${root}vite.config.ts`, mode: 'production', logLevel: 'silent', build: { write: false } })) as Rollup.RollupOutput | Rollup.RollupOutput[]
  return [out].flat().flatMap((o) => o.output).map((f) => (f.type === 'chunk' ? f.code : typeof f.source === 'string' ? f.source : '')).join('\n')
}
afterAll(() => void vi.unstubAllEnvs())

it('the friend’s build has no view text; Sahaj’s has all of it', async () => {
  const mine = await filesOf('jarvis')
  const friend = await filesOf('dashboard')
  expect(VIEW_TEXT.filter((t) => !mine.includes(t))).toEqual([])
  expect(VIEW_TEXT.filter((t) => friend.includes(t))).toEqual([])
  expect(friend).toContain('Bull case vs bear case') // the friend still gets both cases
}, 120_000)
