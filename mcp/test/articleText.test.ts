// Collecting article text for the scoring run: which articles, what counts as the text, and that a bad site never breaks the job.
import { describe, expect, it } from 'vitest'
import { articleText, collectText, MAX_ARTICLES, MAX_ASKED, MIN_TEXT, PER_STORY, textDue, toOpen, trimText } from '../../jobs/article-text'
import { validate } from '../src/validate'

const story = (...urls: string[]) => ({ articles: urls.map((url) => ({ outlet: 'o', url, time: '2026-12-25T00:00:00Z', headline: 'h' })) })
const para = (n: number) => `Sentence number ${n} of this article says something plain about the vote in parliament today.`
const page = (n = 12, extra = '') => `<html><body><nav><p>${para(99)}</p></nav><article>${extra}${Array.from({ length: n }, (_, i) => `<p>${para(i)}</p>`).join('')}</article></body></html>`
const html = (body: string, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html' } })

describe('which articles are opened', () => {
  it('only in the Perth hours of the four runs before the routine', () => {
    expect(textDue(new Date('2026-12-24T22:50:00Z'))).toBe(true) // 06:50
    expect(textDue(new Date('2026-12-25T05:20:00Z'))).toBe(true) // 13:20
    expect(textDue(new Date('2026-12-25T09:00:00Z'))).toBe(true) // 17:00
    expect(textDue(new Date('2026-12-25T13:00:00Z'))).toBe(true) // 21:00
    expect(textDue(new Date('2026-12-25T07:00:00Z'))).toBe(false) // 15:00
    expect(textDue(new Date('2026-12-25T11:00:00Z'))).toBe(false) // 19:00
  })
  it('skips Google News links, paid sites, plain http and what is already scored; best story first', () => {
    const s = [story('https://a.test/1', 'https://news.google.com/rss/articles/x', 'https://www.nytimes.com/x', 'http://a.test/2'), story('https://b.test/1', 'https://b.test/2')]
    expect(toOpen(s, new Set(['https://b.test/1']))).toEqual(['https://a.test/1', 'https://b.test/2'])
  })
  it(`at most ${PER_STORY} from one story and ${MAX_ASKED} asked for in all`, () => {
    expect(toOpen([story(...Array.from({ length: 20 }, (_, i) => `https://a.test/${i}`))], new Set())).toHaveLength(PER_STORY)
    expect(toOpen(Array.from({ length: 200 }, (_, i) => story(`https://a.test/${i}`)), new Set())).toHaveLength(MAX_ASKED)
  })
  it('stops at 100 kept, the most the file may hold', async () => {
    const t = await collectText(Array.from({ length: 170 }, (_, i) => story(`https://a${i}.test/1`)), new Set(), { fetch: (async () => html(page())) as unknown as typeof fetch })
    expect(Object.keys(t.items)).toHaveLength(MAX_ARTICLES)
    expect(validate('news/text.json', t)).toBeNull()
  })
})

describe('the text of a page', () => {
  it('takes the article’s paragraphs, not the menu, scripts or the "sign up" line', () => {
    const t = articleText(page(8, '<p>Sign up to our newsletter for the best stories every single morning.</p><script><p>var x</p></script>'))
    expect(t).toContain(para(0))
    expect(t).not.toMatch(/number 99|newsletter|var x/)
  })
  it('prefers the site’s own structured copy, and survives a broken one', () => {
    const body = Array.from({ length: 6 }, (_, i) => para(i)).join(' ')
    expect(articleText(`<script type="application/ld+json">{"articleBody":"${body} It\\u2019s &quot;final&quot;."}</script>`)).toBe(`${body} It’s "final".`)
    expect(articleText(`<script type="application/ld+json">{"articleBody":"short"}</script>${page(8)}`)).toContain(para(3))
  })
  it('drops hidden and direction-changing characters', () => {
    expect(articleText(page(1).replace('plain', 'pl\u202eain\u200b'))).not.toMatch(/[\u200b\u202e]/)
  })
  it('keeps the opening and the ending of a long article, within the file’s limit', () => {
    const long = Array.from({ length: 80 }, (_, i) => para(i)).join(' ')
    const t = trimText(long)
    expect(t.startsWith(para(0))).toBe(true)
    expect(t.endsWith(para(79))).toBe(true)
    expect(t).toContain(' […] ')
    expect(t.length).toBeLessThanOrEqual(2300)
    expect(trimText('Short.')).toBe('Short.')
  })
})

describe('collectText', () => {
  it('saves what opened, skips the rest, and does not ask a site again after it refused', async () => {
    const asked: string[] = []
    const get = (async (u: string) => {
      asked.push(u)
      if (u.includes('no.test')) return html('denied', 403)
      if (u.includes('thin.test')) return html('<p>Cookies.</p>')
      if (u.includes('down.test')) throw new Error('offline')
      return html(page())
    }) as unknown as typeof fetch
    const stories = [story('https://ok.test/1', 'https://no.test/1', 'https://thin.test/1', 'https://down.test/1'), ...Array.from({ length: 12 }, (_, i) => story(`https://ok.test/a${i}`)), story('https://no.test/2')]
    const notes: string[] = []
    const t = await collectText(stories, new Set(), { fetch: get, now: new Date('2026-12-25T05:20:00Z'), log: (s) => notes.push(s) })
    expect(Object.keys(t.items)).toHaveLength(13)
    expect(Object.keys(t.items)[0]).toBe('https://ok.test/1')
    expect(asked.filter((u) => u.includes('no.test'))).toHaveLength(1)
    expect(notes[0]).toMatch(/13 of 16 articles read \(would not open: no\.test\)/)
    for (const x of Object.values(t.items)) expect(x.text.length).toBeGreaterThanOrEqual(MIN_TEXT)
    expect(validate('news/text.json', t)).toBeNull()
  })
  it('a page that ends up on a paid site is not kept', async () => {
    const get = (async () => { const r = html(page()); Object.defineProperty(r, 'url', { value: 'https://www.wsj.com/x' }); return r }) as unknown as typeof fetch
    expect((await collectText([story('https://ok.test/1')], new Set(), { fetch: get })).items).toEqual({})
  })
})
