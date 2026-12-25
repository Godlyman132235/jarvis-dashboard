// Card validator and writer. Rules: docs/spec/cards.md (copied from vault note 01).

export const KINDS = ['analysis', 'chart', 'list', 'event', 'image', 'note', 'request', 'brief'] as const
export const PANELS = ['todo', 'schedule', 'finance', 'news', 'map'] as const
export const AUTHORS = ['claude-chat', 'claude-code', 'roamies', 'sahaj'] as const
export const CHART_TYPES = ['line', 'bar', 'area', 'candle', 'pie', 'table'] as const

export interface Source {
  name: string
  url: string
  accessed: string
}

export interface Card {
  kind: string
  panel: string
  title: string
  author: string
  body: string
  ticker?: string
  sources?: Source[]
  confidence?: string
  chart?: { type: string; x: (string | number)[]; series: { name: string; values: number[] }[] }
  image?: string
  start?: string
  end?: string
  layer?: string
}

const NEEDS_SOURCES = new Set(['analysis', 'chart', 'brief'])
const DATE = /^\d{4}-\d{2}-\d{2}$/
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/

/** Every problem with a card, in plain words. Empty list = good. */
export function checkCard(c: Card): string[] {
  const p: string[] = []
  if (!(KINDS as readonly string[]).includes(c.kind)) p.push(`kind "${c.kind}" isn't one of: ${KINDS.join(', ')}`)
  if (!(PANELS as readonly string[]).includes(c.panel)) p.push(`panel "${c.panel}" isn't one of: ${PANELS.join(', ')}`)
  if (!(AUTHORS as readonly string[]).includes(c.author)) p.push(`author "${c.author}" isn't one of: ${AUTHORS.join(', ')}`)
  if (!c.title?.trim()) p.push('title is missing')
  if (!c.body?.trim()) p.push('body is missing')
  if (c.confidence && !['high', 'medium', 'low'].includes(c.confidence)) p.push('confidence must be high, medium or low')

  if (NEEDS_SOURCES.has(c.kind)) {
    if (!c.sources?.length) p.push(`a ${c.kind} card needs at least one source (name, url, accessed)`)
  }
  for (const [i, s] of (c.sources ?? []).entries()) {
    if (!s.name?.trim()) p.push(`source ${i + 1} has no name`)
    if (!/^https?:\/\//.test(s.url ?? '')) p.push(`source ${i + 1} needs a web address starting with http`)
    if (!DATE.test(s.accessed ?? '')) p.push(`source ${i + 1} needs an accessed date like 2026-11-25`)
  }

  if (c.kind === 'chart') {
    const ch = c.chart
    if (!ch) p.push('a chart card needs chart data (type, x, series)')
    else {
      if (!(CHART_TYPES as readonly string[]).includes(ch.type)) p.push(`chart type must be one of: ${CHART_TYPES.join(', ')}`)
      if (!ch.x?.length) p.push('chart x values are missing')
      if (!ch.series?.length) p.push('chart needs at least one series')
      for (const s of ch.series ?? []) {
        if (s.values?.length !== ch.x?.length) p.push(`series "${s.name}" has ${s.values?.length ?? 0} values but x has ${ch.x?.length ?? 0}`)
        if (s.values?.some((v) => typeof v !== 'number' || !Number.isFinite(v))) p.push(`series "${s.name}" must be numbers only`)
      }
    }
  } else if (c.chart) p.push('only chart cards carry chart data')

  if (c.kind === 'event') {
    if (!ISO.test(c.start ?? '')) p.push('an event card needs start as a date-time, e.g. 2026-11-25T18:00:00+08:00')
    if (!ISO.test(c.end ?? '')) p.push('an event card needs end as a date-time')
    if (!c.layer?.trim()) p.push('an event card needs a map layer')
  }
  if (c.kind !== 'event' && (c.start || c.end || c.layer)) p.push('only event cards carry start, end and layer')
  if (c.kind === 'image' && !c.image?.trim()) p.push('an image card needs the image path')

  if (c.panel === 'finance' && (c.kind === 'analysis' || c.kind === 'brief') && !/not financial advice/i.test(c.body ?? ''))
    p.push('finance analysis and brief cards must end with "Not financial advice."')
  if (/<script|<iframe|javascript:/i.test(c.body ?? '')) p.push('cards are data: no scripts, iframes or javascript: links')
  return p
}

export function cardId(created: Date, title: string, tz = 'Australia/Perth'): string {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(created)
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
  return `${day}-${slug || 'card'}`
}

const q = (s: string) => JSON.stringify(s) // YAML accepts JSON strings

/** Markdown file with a YAML header, exactly the shape in docs/spec/cards.md. */
export function renderCard(c: Card, id: string, created: string): string {
  const lines = ['---', `id: ${id}`, `kind: ${c.kind}`, `panel: ${c.panel}`]
  if (c.ticker) lines.push(`ticker: ${q(c.ticker)}`)
  lines.push(`title: ${q(c.title.trim())}`, `created: ${created}`, `author: ${c.author}`)
  if (c.sources?.length) {
    lines.push('sources:')
    for (const s of c.sources) lines.push(`  - name: ${q(s.name)}`, `    url: ${q(s.url)}`, `    accessed: ${s.accessed}`)
  }
  if (c.confidence) lines.push(`confidence: ${c.confidence}`)
  if (c.chart) {
    lines.push('chart:', `  type: ${c.chart.type}`, `  x: ${JSON.stringify(c.chart.x)}`, '  series:')
    for (const s of c.chart.series) lines.push(`    - name: ${q(s.name)}`, `      values: ${JSON.stringify(s.values)}`)
  }
  if (c.image) lines.push(`image: ${q(c.image)}`)
  if (c.start) lines.push(`start: ${q(c.start)}`)
  if (c.end) lines.push(`end: ${q(c.end)}`)
  if (c.layer) lines.push(`layer: ${q(c.layer)}`)
  lines.push('---', c.body.trim(), '')
  return lines.join('\n')
}
