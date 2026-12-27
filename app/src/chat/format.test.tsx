import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Answer, Message } from './core'
import { cellWrap, Formatted, parse, safeUrl } from './format'
import { AnswerView, MessageView } from './MessageView'

const html = (text: string) => renderToStaticMarkup(<Formatted text={text} />)
/** The tags in some HTML. */
const tags = (h: string) => [...new Set([...h.matchAll(/<([a-z0-9]+)/g)].map((m) => m[1]))]
const answer = (text: string): Message => ({ id: 'mmabc124', role: 'assistant', text, at: '2026-12-25T01:00:00Z', model: 'test-model', sources: [] })
const question = (text: string): Message => ({ id: 'mmabc123', role: 'user', text, at: '2026-12-25T01:00:00Z', device: 'Mac' })

describe('nothing in a message can run or load', () => {
  const nasty = [
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '# <script>alert(1)</script>',
    '- <iframe src="https://evil.example"></iframe>',
    '| <script>x</script> | b |\n|---|---|\n| <svg onload=alert(1)> | c |',
    '**<script>alert(1)</script>**',
    '```\n<script>alert(1)</script>\n```',
    '`<script>`',
    '> <style>*{display:none}</style>',
  ]
  it('a script or any other tag is shown as text, in questions and answers', () => {
    for (const text of nasty)
      for (const m of [question(text), answer(text)]) {
        const out = renderToStaticMarkup(<MessageView m={m} />)
        for (const t of ['script', 'img', 'iframe', 'svg', 'style']) expect(tags(out), text).not.toContain(t)
      }
    expect(renderToStaticMarkup(<MessageView m={answer(nasty[0])} />)).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(renderToStaticMarkup(<MessageView m={question(nasty[0])} />)).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })
  it('only web links open, and always in a new tab', () => {
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,x', 'file:///etc/passwd', '//evil.example', '/settings', 'tauri://localhost', 'https://google.com@evil.example/', 'https://']) {
      expect(safeUrl(bad), bad).toBeNull()
      expect(html(`[click](${bad})`), bad).not.toContain('<a')
    }
    const ok = html('See [the ASX](https://www.asx.com.au/a_(b)?x=1&y=2).')
    expect(ok).toContain('href="https://www.asx.com.au/a_(b)?x=1&amp;y=2"')
    expect(ok).toContain('target="_blank" rel="noopener noreferrer nofollow"')
    expect(html('Go to https://example.com/a.')).toContain('href="https://example.com/a"')
  })
  it('a picture is a link, so opening a chat never calls another site', () => {
    const out = html('![chart](https://evil.example/p.png?secret=1)')
    expect(tags(out)).toEqual(['p', 'a'])
  })
  it('a source with a bad address is plain text', () => {
    const m = { ...answer('x'), sources: [{ name: 'Trick', url: 'javascript:alert(1)', at: '2026-12-25T01:00:00Z' }] } as Message
    expect(renderToStaticMarkup(<MessageView m={m} />)).not.toContain('<a')
  })
})

describe('what it formats', () => {
  it('headings, bold, italic, code', () => {
    expect(tags(html('# One\n### Three\ntext **bold** and *soft* and `code`'))).toEqual(['h3', 'h5', 'p', 'strong', 'em', 'code'])
  })
  it('lists, with one inside another', () => {
    const [list] = parse('1. First\n   more\n   - inner\n   - inner two\n2. Second')
    expect(list).toMatchObject({ kind: 'list', ordered: true, items: [{ text: 'First\nmore', sub: { kind: 'list', ordered: false, items: [{ text: 'inner' }, { text: 'inner two' }] } }, { text: 'Second' }] })
    expect(html('3. a\n4. b')).toContain('start="3"')
  })
  it('tables with sides, missing cells and a bar inside a cell', () => {
    const [t] = parse('| Name | Move |\n|:--|--:|\n| A \\| B | 1.2% |\n| C |\n\nafter')
    expect(t).toEqual({ kind: 'table', head: ['Name', 'Move'], align: ['left', 'right'], rows: [['A | B', '1.2%'], ['C', '']] })
  })
  it('never splits a number, date or ticker in a table, whichever side it is on', () => {
    for (const s of ['1,234.56', '-1.1%', 'A$1,234.56', '**+2.4 %**', '$ 987.65', '-$5.20', '2026-12-25', '25 Dec 2026', 'BRK-B', '[EXMPL](https://example.com/a-long-address/of-a-page)', '(1,200)', '₹1.2 lakh'])
      expect(cellWrap(s, 'left'), s).toBe('whitespace-nowrap')
    expect(cellWrap('up 3 today', 'right')).toBe('whitespace-nowrap')
    expect(cellWrap('Copper price rose', 'left')).toBe('')
    expect(cellWrap('A long reason in words that needs a few lines to read', 'left')).toBe('min-w-[24ch]')
    // the answer around the table may break inside a word; the table must not inherit that
    expect(html('| a | b |\n|---|---|\n| EXMPL | 1,234.56 |')).toMatch(/<table class="[^"]*\bwrap-normal\b/)
  })
  it('code keeps its spaces, also while the answer is still arriving', () => {
    expect(parse('```py\n  a = 1\n\n  b\n```\nend')).toEqual([{ kind: 'code', text: '  a = 1\n\n  b' }, { kind: 'p', text: 'end' }])
    expect(parse('```\nhalf')).toEqual([{ kind: 'code', text: 'half' }])
  })
  it('leaves sums, tickers and stray marks alone', () => {
    for (const s of ['5 * 3 * 2', '2*3*4', 'BRK_B and A_B_C', 'a ** b', '[not a link]', '**half', 'x | y']) expect(html(s)).toBe(`<p class="m-0 mb-3 last:mb-0">${s}</p>`)
  })
  it('an odd or huge message is quick and never sticks', () => {
    const start = performance.now()
    for (const s of ['*a '.repeat(30_000), '['.repeat(100_000), '`'.repeat(99_999), '# ' + ' '.repeat(99_000) + 'x', '- '.repeat(40_000), '|'.repeat(50_000) + '\n' + '|-'.repeat(20_000), '  - a\n- b\n   1. c\n'.repeat(4000), '> '.repeat(30_000), 'https://'.repeat(12_000)]) html(s)
    expect(performance.now() - start).toBeLessThan(5000)
  })
})

describe('answers are short, with the full explanation behind More', () => {
  const m = { ...answer('Short part.'), full: '## Why\nThe **long** part <script>alert(1)</script> <img src=x onerror=alert(1)> [x](javascript:alert(1))', sources: [{ name: 'Example prices', at: '2026-12-25T01:00:00Z' }] } as Answer
  it('shows only the short part, its sources and More at first', () => {
    const out = renderToStaticMarkup(<MessageView m={m} />)
    expect(out).toContain('Short part.')
    expect(out).toContain('Example prices')
    expect(out).toMatch(/<button[^>]*aria-expanded="false"[^>]*>More<\/button>/)
    expect(out).not.toContain('long')
  })
  it('a tap on the button asks for the other state, and the full part is safe text', () => {
    let taps = 0
    const view = (open: boolean) => AnswerView({ m, open, onToggle: () => void taps++ })
    const button = (node: unknown): { props: { onClick: () => void } } | undefined => {
      const n = node as { type?: unknown; props?: { children?: unknown; onClick: () => void } } | null
      if (Array.isArray(node)) return node.map(button).find(Boolean)
      if (!n?.props) return undefined
      return n.type === 'button' ? { props: n.props } : button(n.props.children)
    }
    button(view(false))!.props.onClick()
    expect(taps).toBe(1)
    const out = renderToStaticMarkup(view(true))
    expect(out).toMatch(/aria-expanded="true"[^>]*>Less<\/button>/)
    expect(out).toContain('<strong')
    expect(out).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    for (const t of ['script', 'img', 'a']) expect(tags(out)).not.toContain(t)
  })
  it('no button when the short answer says it all', () => {
    expect(renderToStaticMarkup(<MessageView m={answer('All of it.')} />)).not.toMatch(/>(More|Less)<\/button>/) // "Pin as widget" is there either way
  })
})

it('an answer shows its model, its time and each source with its time', () => {
  const m = { ...answer('NVDA rose.'), sources: [{ name: 'Example prices', url: 'https://example.com/nvda', at: '2025-12-24T21:00:00Z' }] } as Message
  const out = renderToStaticMarkup(<MessageView m={m} />)
  expect(out).toContain('test-model')
  expect(out).toContain('href="https://example.com/nvda"')
  expect(out).toContain('25 Dec 2025, 5:00')
})
