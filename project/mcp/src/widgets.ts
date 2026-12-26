// Pinned widgets (J06): add, change, remove, list and undo, in portfolio/widgets.json. The rules, the history and
// the merge are the app's own (app/src/finance/widgets/core.ts). A widget is settings only; the app draws it from
// live prices. Nothing here reads a price or a holding, so no dollar amount or share count can be in an answer.
import {
  addWidget, changedAgain, changeWidget, EMPTY, fileOk, HOLDINGS, isTicker, KINDS, lastChange, mergeFile, METRICS, PORTFOLIO, problem, removeWidget, resizeWidget, titleOf, undoChange, VALUE_INPUT_IDS,
  type AnyWidget, type Kind, type Metric, type Size, type ValueInput, type Who, type WidgetFile,
} from '../../app/src/finance/widgets/core'
import { asOfLabel } from '../../app/src/lib/market'
import { newId } from '../../app/src/lib/todo'
import type { Finance } from './finance'
import { DataClient, DataError } from './github'
import { validate } from './validate'

const PATH = 'portfolio/widgets.json'

/** null = back to the usual figure */
export interface WidgetInput extends Partial<Record<ValueInput, number | null>> {
  title?: string
  size?: Size
  text?: string
  sources?: { name: string; url: string; accessed: string }[]
  symbols?: string[] | string
  symbol?: string
  range?: string
  show?: string
  metric?: string
  metrics?: string[]
  measure?: string
  rivals?: string[] | null
}
const SETTING_KEYS = ['text', 'sources', 'symbols', 'symbol', 'range', 'show', 'metric', 'metrics', 'measure', 'rivals', ...VALUE_INPUT_IDS] as const
const up = (t: string) => t.trim().toUpperCase()

/** The settings that were given, with tickers in capitals. */
function settingsFrom(i: WidgetInput): Record<string, unknown> {
  const s: Record<string, unknown> = {}
  for (const k of SETTING_KEYS) if (i[k] !== undefined) s[k] = i[k] ?? undefined // null takes the setting away
  if (i.rivals) s.rivals = i.rivals.map(up)
  if (typeof i.symbols === 'string') s.symbols = i.symbols.trim().toLowerCase() === HOLDINGS ? HOLDINGS : i.symbols.split(/[\s,]+/).filter(Boolean).map(up)
  else if (i.symbols) s.symbols = i.symbols.length === 1 && i.symbols[0].trim().toLowerCase() === HOLDINGS ? HOLDINGS : i.symbols.map(up)
  if (i.symbol) s.symbol = up(i.symbol)
  return s
}
const page = (w: AnyWidget) => (w.ticker ? `${w.ticker}'s page` : 'Portfolio page')

export class Widgets {
  constructor(
    private data: DataClient,
    private finance: Finance,
    private now: () => Date = () => new Date(),
  ) {}

  private async read(): Promise<WidgetFile> {
    return this.sound((await this.data.readJson<WidgetFile>(PATH)).data ?? EMPTY)
  }
  private sound(f: unknown): WidgetFile {
    if (!fileOk(f)) throw new DataError(`${PATH} doesn't look right, so it was left alone. Nothing was changed.`)
    return mergeFile(f, null)
  }

  /** One edit on a fresh copy; if another device writes first, it runs again on theirs. */
  private async edit(message: string, fn: (f: WidgetFile, who: Who) => WidgetFile): Promise<WidgetFile> {
    const id = newId('c')
    return this.data.update<WidgetFile>(PATH, EMPTY, (cur) => {
      try {
        const was = this.sound(cur)
        if (was.history.some((c) => c.id === id)) return was // the first try did land, only its answer was lost
        const next = fn(was, { by: 'jarvis', now: this.now().toISOString(), id })
        if (next === was) throw new DataError('It already looks like that, so nothing was changed.')
        return next
      } catch (e) {
        throw e instanceof DataError ? e : new DataError((e as Error).message)
      }
    }, (path, data) => {
      // only what this edit touched: one damaged record from elsewhere must not block every other widget
      const f = data as WidgetFile
      const history = f.history.filter((c) => c.id === id)
      return validate(path, { ...f, history, widgets: f.widgets.filter((w) => history.some((c) => c.widget === w.id && c.part === 'content') || (history.some((c) => c.widget === w.id) && !problem(w))) })
    }, `jarvis: ${message}`)
  }

  private find(f: WidgetFile, ref: string): AnyWidget {
    const live = f.widgets.filter((w) => w.removed !== true)
    const byId = live.find((w) => w.id === ref.trim())
    if (byId) return byId
    const q = ref.trim().toLowerCase()
    const exact = live.filter((w) => titleOf(w).toLowerCase() === q)
    const hits = exact.length ? exact : live.filter((w) => titleOf(w).toLowerCase().includes(q))
    if (hits.length === 1) return hits[0]
    if (!hits.length) throw new DataError(`No widget called "${ref}". list_widgets shows them all.`)
    throw new DataError(`"${ref}" matches ${hits.length} widgets. Use the id:\n${hits.map((w) => `- ${titleOf(w)} (${page(w)}) [${w.id}]`).join('\n')}`)
  }

  /** Every ticker must exist, so a widget is never pinned that can only say NO DATA. Returns notes on figures it can't have. */
  private async check(s: Record<string, unknown>): Promise<string[]> {
    const symbols = [...(Array.isArray(s.symbols) ? (s.symbols as string[]) : []), ...(typeof s.symbol === 'string' ? [s.symbol] : []), ...(Array.isArray(s.rivals) ? (s.rivals as string[]) : [])].filter((x) => x !== PORTFOLIO)
    if (!symbols.length) return []
    const bad = symbols.filter((x) => !isTicker(x))
    if (bad.length) throw new DataError(`Not a ticker: ${bad.join(', ')}. ASX tickers end in .AX (e.g. BHP.AX); indexes start with ^ (e.g. ^AXJO).`)
    const q = await this.finance.quotes(symbols)
    const lost = symbols.filter((x) => !q[x] || q[x].error)
    if (lost.length) throw new DataError(`Couldn't find ${lost.join(', ')} on Yahoo Finance (${q[lost[0]]?.error ?? 'no answer'}), so nothing was pinned. ASX tickers end in .AX.`)
    const us = [...(Array.isArray(s.metrics) ? (s.metrics as Metric[]) : []), ...(typeof s.metric === 'string' ? [s.metric as Metric] : [])].filter((m) => 'us' in (METRICS[m] ?? {}))
    const other = symbols.filter((x) => /\.[A-Z]{1,3}$/.test(x) || x.startsWith('^') || x.includes('='))
    return us.length && other.length ? [`${us.map((m) => METRICS[m].label).join(', ')} will say [NO DATA] for ${other.join(', ')}: free for US companies only.`] : []
  }

  async add(i: WidgetInput & { kind: string; title: string; ticker?: string }): Promise<string> {
    if (!KINDS.includes(i.kind as Kind)) throw new DataError(`There is no "${i.kind}" widget. Kinds: ${KINDS.join(', ')}. A new kind has to be built into the app first.`)
    const ticker = i.ticker ? up(i.ticker) : null
    const settings = settingsFrom(i)
    if (ticker && i.kind === 'figure') settings.symbol ??= ticker
    if (ticker && (i.kind === 'value' || i.kind === 'business' || i.kind === 'trend')) settings.symbol ??= ticker
    if (i.kind === 'risk') settings.symbol ??= ticker ?? PORTFOLIO
    if (i.kind === 'line') Object.assign(settings, { symbols: settings.symbols ?? (ticker ? [ticker] : undefined), range: settings.range ?? '1Y' }, settings.show ? {} : { show: 'percent' })
    const notes = await this.check({ ...settings, ...(ticker && !settings.symbol ? { symbol: ticker } : {}) })
    const size = i.size ?? (i.kind === 'figure' ? 's' : i.measure === 'together' || i.measure === 'statements' || i.measure === 'rivals' ? 'l' : 'm')
    const id = newId('w')
    const file = await this.edit(`add widget ${i.title.slice(0, 60)}`, (f, who) => addWidget(f, { id, ticker, kind: i.kind, title: i.title, settings, size }, who))
    const w = file.widgets.find((x) => x.id === id)!
    return [`Pinned "${titleOf(w)}" on the ${page(w)} [${id}]. It stays until Sahaj removes it.`, ...notes].join('\n')
  }

  async update(i: WidgetInput & { widget: string }): Promise<string> {
    const settings = settingsFrom(i)
    const content = i.title !== undefined || Object.keys(settings).length > 0
    if (!content && !i.size) throw new DataError('Say what to change: a title, a size or one of its settings.')
    const w = this.find(await this.read(), i.widget)
    const notes = await this.check(settings)
    const file = await this.edit(`change widget ${titleOf(w).slice(0, 60)}`, (f, who) => {
      const { id } = this.find(f, w.id)
      const sized = i.size ? resizeWidget(f, id, i.size, content ? { ...who, id: newId('c') } : who) : f
      return content ? changeWidget(sized, id, { title: i.title, ...(Object.keys(settings).length ? { settings } : {}) }, who) : sized
    })
    const now = file.widgets.find((x) => x.id === w.id)!
    return [`Changed "${titleOf(now)}" on the ${page(now)} [${w.id}]. undo_widget_change puts it back${content && i.size ? ' (the size is a separate change)' : ''}.`, ...notes].join('\n')
  }

  async remove(i: { widget: string }): Promise<string> {
    const w = this.find(await this.read(), i.widget)
    await this.edit(`remove widget ${titleOf(w).slice(0, 60)}`, (f, who) => removeWidget(f, this.find(f, w.id).id, who))
    return `Removed "${titleOf(w)}" from the ${page(w)} [${w.id}]. undo_widget_change brings it back.`
  }

  async undo(i: { change?: string; widget?: string }): Promise<string> {
    let title = ''
    await this.edit('undo a widget change', (f, who) => {
      const target = i.widget && (f.widgets.find((w) => w.id === i.widget!.trim()) ?? f.widgets.find((w) => titleOf(w).toLowerCase() === i.widget!.trim().toLowerCase()) ?? this.find(f, i.widget))
      const c = i.change ? f.history.find((x) => x.id === i.change) : lastChange(f, target ? target.id : undefined)
      if (!c) throw new DataError(i.change ? 'That change is not in the history.' : 'There is no widget change left to undo.')
      const later = changedAgain(f, c.id)
      if (later) throw new DataError(`The same thing was changed again after that (${later.action}, ${asOfLabel(later.at, this.now())}). Undo that one first: change ${later.id}.`)
      title = `${c.action} of "${titleOf(f.widgets.find((w) => w.id === c.widget) ?? { id: c.widget })}" (${c.by === 'app' ? 'by Sahaj' : 'by Jarvis'}, ${asOfLabel(c.at, this.now())})`
      return undoChange(f, c.id, who)
    })
    return `Undone: ${title}.`
  }

  async list(i: { ticker?: string } = {}): Promise<string> {
    const f = await this.read()
    const t = i.ticker ? up(i.ticker) : null
    const mine = f.widgets.filter((w) => !t || w.ticker === t)
    const live = mine.filter((w) => w.removed !== true)
    const row = (w: AnyWidget) => {
      const bad = problem(w)
      return `- ${titleOf(w)} [${w.id}] · ${page(w)} · ${String(w.kind)}, size ${String(w.size)}${bad ? ` · CAN'T BE DRAWN: ${bad}` : ` · ${JSON.stringify(w.settings)}`}`
    }
    const recent = f.history.filter((c) => mine.some((w) => w.id === c.widget)).slice(-10).reverse()
    const gone = mine.filter((w) => w.removed === true).slice(-10)
    return [
      live.length ? `${live.length} pinned widget${live.length > 1 ? 's' : ''}${t ? ` on ${t}'s page` : ''} (settings only; the app fills in live figures):` : `No widgets pinned${t ? ` on ${t}'s page` : ''}.`,
      ...live.map(row),
      ...(gone.length ? [`Removed (undo_widget_change can bring one back): ${gone.map((w) => `${titleOf(w)} [${w.id}]`).join(', ')}`] : []),
      ...(recent.length ? ['Recent changes:', ...recent.map((c) => `- ${asOfLabel(c.at, this.now())} · ${c.by === 'app' ? 'Sahaj' : 'Jarvis'}: ${c.action} · ${titleOf(f.widgets.find((w) => w.id === c.widget)!)} [${c.id}]`)] : []),
    ].join('\n')
  }
}
