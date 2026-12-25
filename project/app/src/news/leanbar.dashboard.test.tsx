// The far-left ↔ far-right bar in the friend's Dashboard copy (VITE_EDITION=dashboard). Nothing Claude
// writes is shared with it, so there are no reads: every dot is the outlet's own rating, drawn solid
// (faded would say "not read yet", which means nothing there), and the caption names the rater.
import { describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { LeanBar } from './ui'
import type { Article, Outlet, Read } from './core'

vi.mock('../edition', async () => {
  const c = await import('../editionCore')
  return { EDITION: 'dashboard', IS_JARVIS: false, APP_NAME: c.appNameOf('dashboard'), HEADER_NAME: 'Dashboard', DATA_REPO_WORD: 'your data repo', FEATURES: c.featuresOf('dashboard') }
})
// useSyncExternalStore has no server snapshot, so stand the hooks in with empty state (the Dashboard has no reads).
const noReads = vi.hoisted(() => ({ map: new Map<string, Read>() }))
vi.mock('./data', async (orig) => ({ ...(await orig<typeof import('./data')>()), useNewsMeta: () => null, useClaudeByUrl: () => new Map(), useReads: () => noReads.map }))

const o = (id: string, name: string, lean: number | null, p: Partial<Outlet> = {}): Outlet => ({
  id, name, url: `https://${id}.example`, feed: `https://${id}.example/rss`, via: 'rss', country: 'US', region: 'US', desk: 'general',
  lean, rater: 'Media Bias/Fact Check', raterLabel: 'Test rating', raterUrl: null, raterUpdated: null, factual: 'High', questionable: false, checked: '2026-12-01', ...p,
})
const OUTLETS = new Map([o('left', 'Left Daily', -0.6), o('centre', 'Centre Wire', 0), o('right', 'Right Post', 0.6), o('blog', 'Unrated Blog', null, { raterLabel: 'Not rated' })].map((x) => [x.id, x]))
const art = (outlet: string, n: number): Article => ({ outlet, url: `https://${outlet}.example/${n}`, time: '2026-12-16T01:00:00Z', headline: `Headline ${n}` })

const decode = (s: string) => s.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
const text = (html: string) => decode(html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')).trim()
const buttons = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>/g)].map((m) => ({
    label: /\saria-label="([^"]*)"/.exec(m[1])?.[1] ?? '',
    cls: (/\sclass="([^"]*)"/.exec(m[1])?.[1] ?? '').split(/\s+/),
  }))

describe('LeanBar in the Dashboard edition', () => {
  const html = renderToStaticMarkup(<LeanBar story={{ articles: [art('left', 1), art('centre', 2), art('right', 3), art('blog', 4)] }} outlets={OUTLETS} />)
  const dots = buttons(html)

  it('draws one dot per rated outlet, none of them faded and none cyan', () => {
    expect(dots).toHaveLength(3)
    for (const d of dots) {
      expect(d.cls).not.toContain('opacity-45')
      expect(d.cls).not.toContain('bg-arc-hot')
    }
  })
  it('captions the bar with the rater: "Rated by … · tap a dot for its rating"', () => {
    expect(text(html)).toContain('Rated by Media Bias/Fact Check · tap a dot for its rating')
    expect(text(html)).not.toMatch(/Not read yet|Cyan|faded|Claude/)
  })
  it('labels each dot with the outlet’s rating only, never "not read yet"', () => {
    for (const d of dots) {
      expect(decode(d.label)).toContain('Media Bias/Fact Check')
      expect(decode(d.label)).not.toMatch(/not read yet|usual position|Claude/)
    }
  })
  it('keeps the "Not rated" chip for an unrated outlet', () => {
    expect(text(html)).toContain('Not rated 1')
  })
  it('says "no rater" when nobody is rated', () => {
    expect(text(renderToStaticMarkup(<LeanBar story={{ articles: [art('blog', 4)] }} outlets={OUTLETS} />))).toContain('Rated by no rater · tap a dot for its rating')
  })
})
