// Our own small text formatter for answers: headings, lists, tables, quotes, code, bold, italic, links.
// It builds React elements and never HTML, so a <script> or any other tag in a message is just text.
// Links open only http(s) addresses. Pictures are never loaded (a hidden picture address could carry
// private text to another site): they show as a link instead.
import { Fragment, memo, type ReactNode } from 'react'

export type Block =
  | { kind: 'p' | 'quote'; text: string }
  | { kind: 'h'; level: number; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'rule' }
  | { kind: 'list'; ordered: boolean; start: number; items: { text: string; sub: Block | null }[] }
  | { kind: 'table'; head: string[]; align: Align[]; rows: string[][] }
type Align = 'left' | 'right' | 'center'

const ITEM = /^( *)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/
const HEADING = /^(#{1,6})[ \t]+(.*)$/
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/
const FENCE = /^ *(```+|~~~+)/
const DASHES = /^:?-+:?$/

/** The cells of a table row; "\|" is a real bar. */
function cells(line: string): string[] {
  const out: string[] = ['']
  const s = line.trim()
  for (let i = s[0] === '|' ? 1 : 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') out[out.length - 1] += s[++i]
    else if (s[i] === '|') {
      if (i < s.length - 1) out.push('')
    } else out[out.length - 1] += s[i]
  }
  return out.map((c) => c.trim())
}
function tableAt(lines: string[], i: number): Align[] | null {
  if (!lines[i].includes('|') || !lines[i + 1]?.includes('-')) return null
  const marks = cells(lines[i + 1])
  if (marks.length !== cells(lines[i]).length || !marks.every((m) => DASHES.test(m))) return null
  return marks.map((m) => (m.endsWith(':') ? (m.startsWith(':') ? 'center' : 'right') : 'left'))
}
const startsBlock = (lines: string[], i: number) =>
  !lines[i].trim() || HEADING.test(lines[i]) || FENCE.test(lines[i]) || RULE.test(lines[i]) || ITEM.test(lines[i]) || lines[i].startsWith('>') || !!tableAt(lines, i)

export function parse(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')
  const out: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) {
      i++
      continue
    }
    const fence = FENCE.exec(line)
    if (fence) {
      const body: string[] = []
      for (i++; i < lines.length && !lines[i].trim().startsWith(fence[1]); i++) body.push(lines[i])
      i++ // the closing fence (or the end, while an answer is still arriving)
      out.push({ kind: 'code', text: body.join('\n') })
      continue
    }
    const h = HEADING.exec(line)
    if (h) {
      out.push({ kind: 'h', level: h[1].length, text: h[2].length < 500 ? h[2].replace(/[ \t]+#+$/, '') : h[2] })
      i++
      continue
    }
    if (RULE.test(line)) {
      out.push({ kind: 'rule' })
      i++
      continue
    }
    if (line.startsWith('>')) {
      const body: string[] = []
      for (; i < lines.length && lines[i].startsWith('>'); i++) body.push(lines[i].replace(/^> ?/, ''))
      out.push({ kind: 'quote', text: body.join('\n') })
      continue
    }
    const align = tableAt(lines, i)
    if (align) {
      const head = cells(line)
      const rows: string[][] = []
      for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes('|'); i++) {
        const row = cells(lines[i])
        rows.push(head.map((_, c) => row[c] ?? ''))
      }
      out.push({ kind: 'table', head, align, rows })
      continue
    }
    if (ITEM.test(line)) {
      const [list, next] = parseList(lines, i)
      out.push(list)
      i = next
      continue
    }
    const body = [line.trim()]
    for (i++; i < lines.length && !startsBlock(lines, i); i++) body.push(lines[i].trim())
    out.push({ kind: 'p', text: body.join('\n') })
  }
  return out
}

/** One list, with one level of lists inside it; anything deeper joins that level. */
function parseList(lines: string[], from: number, inner = false): [Block, number] {
  const first = ITEM.exec(lines[from])!
  const indent = first[1].length
  const ordered = /\d/.test(first[2])
  const items: { text: string; sub: Block | null }[] = []
  let i = from
  while (i < lines.length) {
    const m = ITEM.exec(lines[i])
    if (m && !RULE.test(lines[i])) {
      const deeper = m[1].length > indent + 1
      if (deeper && !inner) {
        const [sub, next] = parseList(lines, i, true)
        const last = items[items.length - 1]
        if (last.sub?.kind === 'list' && sub.kind === 'list') last.sub.items.push(...sub.items)
        else last.sub = sub
        i = next
        continue
      }
      if (!deeper && (m[1].length < indent - 1 || /\d/.test(m[2]) !== ordered)) break
      items.push({ text: m[3], sub: null })
      i++
    } else if (!lines[i].trim()) {
      // a blank line between items is fine; anything else after it ends the list
      const next = lines[i + 1] && ITEM.exec(lines[i + 1])
      if (!next || (inner && next[1].length < indent)) break
      i++
    } else if (/^ {2,}/.test(lines[i]) && !FENCE.test(lines[i])) {
      items[items.length - 1].text += `\n${lines[i].trim()}`
      i++
    } else break
  }
  return [{ kind: 'list', ordered, start: ordered ? parseInt(first[2], 10) : 1, items }, i]
}

/** The address if it is a normal web link, else null (no javascript:, data:, file: or in-app addresses). */
export function safeUrl(raw: string): string | null {
  if (!/^https?:\/\//i.test(raw)) return null
  try {
    const u = new URL(raw)
    // "https://google.com@evil.example" looks like google but goes to evil
    return u.username || u.password ? null : u.href
  } catch {
    return null
  }
}

export function SafeLink({ url, children }: { url: string; children: ReactNode }) {
  const href = safeUrl(url)
  if (!href) return <>{children}</>
  return (
    <a href={href} title={href} target="_blank" rel="noopener noreferrer nofollow" className="text-arc-hot underline decoration-arc/40 underline-offset-2 wrap-anywhere hover:decoration-arc-hot">
      {children}
    </a>
  )
}

const LINK = /^!?\[([^\]\n]{0,500})\]\(<?([^\s()<>]{1,2000}(?:\([^\s()]{0,200}\)[^\s()<>]{0,2000})?)>?(?:[ \t]+"[^"\n]{0,300}")?\)/
const BARE = /^https?:\/\/[^\s<>"'`|]{1,2000}/i

/** Bold, italic, code and links inside one line of text. */
export function inline(text: string, depth = 0): ReactNode[] {
  const out: ReactNode[] = []
  let plain = ''
  const push = (node: ReactNode) => {
    if (plain) out.push(plain)
    plain = ''
    out.push(<Fragment key={out.length}>{node}</Fragment>)
  }
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\\' && /[\\`*_[\]()#|>~!-]/.test(text[i + 1] ?? '')) {
      plain += text[i + 1]
      i += 2
      continue
    }
    if (ch === '\n') {
      push(<br />)
      i++
      continue
    }
    if (ch === '`') {
      const end = text.indexOf('`', i + 1)
      if (end > i + 1) {
        push(<code className="rounded bg-dim-arc px-1 py-px font-mono text-[0.88em] text-ink wrap-anywhere">{text.slice(i + 1, end)}</code>)
        i = end + 1
        continue
      }
    }
    if (ch === '*' && depth < 3) {
      const mark = text[i + 1] === '*' ? '**' : '*'
      const from = i + mark.length
      // "5 * 3" and "2*3" stay as they are: the text must touch the stars, and the first star starts a word
      const opens = /\S/.test(text[from] ?? ' ') && text[from] !== '*' && (mark === '**' || !/[\w)]/.test(text[i - 1] ?? ' '))
      const end = opens ? closing(text, from, mark) : -1
      if (end > from) {
        const body = inline(text.slice(from, end), depth + 1)
        push(mark === '**' ? <strong className="font-semibold text-ice">{body}</strong> : <em>{body}</em>)
        i = end + mark.length
        continue
      }
      // no partner: these stars are text, step over both
      plain += mark
      i += mark.length
      continue
    }
    if (ch === '[' || (ch === '!' && text[i + 1] === '[')) {
      const m = LINK.exec(text.slice(i, i + 3200))
      if (m) {
        const name = m[1].trim() || m[2]
        // an address we won't open is shown, so nothing is hidden behind a friendly name
        push(safeUrl(m[2]) ? <SafeLink url={m[2]}>{name}</SafeLink> : `${name} (${m[2]})`)
        i += m[0].length
        continue
      }
    }
    if ((ch === 'h' || ch === 'H') && !/\w/.test(text[i - 1] ?? ' ')) {
      const m = BARE.exec(text.slice(i, i + 2100))
      if (m) {
        let url = m[0].replace(/[.,;:!?*]+$/, '')
        if (url.endsWith(')') && !url.includes('(')) url = url.slice(0, -1)
        if (safeUrl(url)) {
          push(<SafeLink url={url}>{url}</SafeLink>)
          i += url.length
          continue
        }
      }
    }
    plain += ch
    i++
  }
  if (plain) out.push(plain)
  return out
}

/** Where the closing stars are: they must touch a word, and a single star must not be half of a double one.
 *  Looks 2,000 characters ahead at most, so a message full of stray stars can't freeze the page. */
function closing(all: string, from: number, mark: string): number {
  const text = all.slice(0, from + 2000)
  for (let j = text.indexOf(mark, from); j !== -1; j = text.indexOf(mark, j + 1)) {
    if (!/\S/.test(text[j - 1])) continue
    if (mark === '*' && (text[j + 1] === '*' || text[j - 1] === '*')) continue
    return j
  }
  return -1
}

/** How a table cell may wrap. A price, date or ticker is never split (half a number can be misread); long text
 *  gets a readable width. The table scrolls sideways when that doesn't fit. */
export function cellWrap(raw: string, align: Align): string {
  const text = raw.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*`]/g, '').trim()
  const number = /^[(~≈<>]*[-+−]?\s?(?:[A-Z]{0,3}[$€£¥₹])?\s?[-+−]?\d/.test(text)
  if (text.length <= 24 && (align === 'right' || number || !/\s/.test(text))) return 'whitespace-nowrap'
  return text.length > 40 ? 'min-w-[24ch]' : ''
}

const HEAD = ['text-[19px]', 'text-[17px]', 'text-[15.5px]']

function BlockView({ b }: { b: Block }) {
  switch (b.kind) {
    case 'h': {
      const Tag = (['h3', 'h4', 'h5'] as const)[Math.min(b.level, 3) - 1]
      return <Tag className={`m-0 mt-5 mb-2 leading-snug font-semibold text-ice first:mt-0 ${HEAD[Math.min(b.level, 3) - 1]}`}>{inline(b.text)}</Tag>
    }
    case 'p':
      return <p className="m-0 mb-3 last:mb-0">{inline(b.text)}</p>
    case 'quote':
      return <blockquote className="m-0 mb-3 border-l border-rule-2 pl-3.5 text-mute last:mb-0">{inline(b.text)}</blockquote>
    case 'rule':
      return <hr className="my-4 border-0 border-t border-rule" />
    case 'code':
      return (
        <pre tabIndex={0} className="scroll-quiet m-0 mb-3 overflow-x-auto rounded-[10px] border border-rule bg-slate-2 px-3.5 py-3 font-mono text-[12.5px] leading-relaxed text-ink last:mb-0">
          <code>{b.text}</code>
        </pre>
      )
    case 'list': {
      const Tag = b.ordered ? 'ol' : 'ul'
      return (
        <Tag start={b.ordered && b.start !== 1 ? b.start : undefined} className={`m-0 mb-3 space-y-1 pl-5 marker:text-faint last:mb-0 ${b.ordered ? 'list-decimal' : 'list-disc'}`}>
          {b.items.map((it, i) => (
            <li key={i} className="pl-0.5">
              {inline(it.text)}
              {it.sub && <div className="mt-1"><BlockView b={it.sub} /></div>}
            </li>
          ))}
        </Tag>
      )
    }
    case 'table': {
      const side = { left: 'text-left', right: 'text-right', center: 'text-center' }
      return (
        <div tabIndex={0} role="group" aria-label="Table" className="scroll-quiet mb-3 overflow-x-auto last:mb-0">
          {/* wrap-normal: the answer around it may break inside a word, which would squeeze columns and split numbers */}
          <table className="border-collapse text-[13.5px] tabular-nums wrap-normal [&_a]:wrap-normal [&_code]:wrap-normal">
            <thead>
              <tr>{b.head.map((c, i) => <th key={i} scope="col" className={`border-b border-rule-2 px-3 py-1.5 font-medium whitespace-nowrap text-mute first:pl-0 ${side[b.align[i]]}`}>{inline(c)}</th>)}</tr>
            </thead>
            <tbody>
              {b.rows.map((r, n) => (
                <tr key={n}>{r.map((c, i) => <td key={i} className={`border-b border-rule px-3 py-1.5 align-top first:pl-0 ${side[b.align[i]]} ${cellWrap(c, b.align[i])}`}>{inline(c)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    }
  }
}

/** An answer, formatted. */
export const Formatted = memo(function Formatted({ text }: { text: string }) {
  return <>{parse(text).map((b, i) => <BlockView key={i} b={b} />)}</>
})
