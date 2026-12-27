// "Export to spreadsheet": a widget's figures as a .csv file that Excel and Numbers open. No package, and nothing is
// sent anywhere: the file is made on this device. Dates are written day/month/year. Text that a spreadsheet would run
// as a formula (a name starting with =, +, - or @) gets a ' in front, so it stays text.
import { createContext, useContext } from 'react'
import { parse } from '../../chat/format'
import { todayPerth } from '../../lib/dates'
import { toast } from '../../ui/Toast'

export type Cell = string | number | null | undefined

const FORMULA = /^\s*[=+\-@＝＋－＠]|^[\t\r]/
/** "-3.5%" or "+1,200": a number, not a formula. */
const NUMBER = /^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?%?$/

function written(c: Cell): string {
  if (c === null || c === undefined) return ''
  if (typeof c === 'number') return Number.isFinite(c) ? String(Number(c.toFixed(6))) : ''
  // every date in the figures is year-month-day; web addresses keep theirs
  let t = /^https?:\/\//.test(c) ? c : c.replace(/\b(\d{4})-(\d\d)-(\d\d)\b/g, '$3/$2/$1')
  if (FORMULA.test(t) && !NUMBER.test(t)) t = `'${t}`
  return /[",\r\n]|^\s|\s$/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}

/** The byte-order mark makes Excel read it as UTF-8. */
export const csv = (rows: Cell[][]): string => `\uFEFF${rows.map((r) => r.map(written).join(',')).join('\r\n')}\r\n`

export const fileText = (title: string, rows: Cell[][], about: (string | false | null | undefined)[], today: string): string =>
  csv([[title], [], ...rows, [], ...about.filter((a): a is string => !!a).map((a) => [a]), ['Exported', today], ['Research only. Not financial advice.']])

export function fileName(title: string, today: string): string {
  const safe = title.replace(/[\u0000-\u001f\u007f/\\:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').replace(/^[.\s]+/, '').trim().slice(0, 60)
  return `${safe || 'Widget'} ${today.split('-').reverse().join('-')}.csv`
}

const plain = (t: string) => t.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|__|`/g, '')

/** The tables written in a note or a research widget, a blank row between two. */
export function textTables(text: string): Cell[][] {
  const tables = parse(text).flatMap((b) => (b.kind === 'table' ? [[b.head, ...b.rows].map((r) => r.map(plain))] : []))
  return tables.flatMap((t, i) => (i ? [[], ...t] : t))
}

/** The widget's title, for the file's name and first line. */
export const ExportTitle = createContext('Widget')

export function ExportButton({ rows, about = [] }: { rows: () => Cell[][]; about?: (string | false | null | undefined)[] }) {
  const title = useContext(ExportTitle)
  const save = () => {
    const today = todayPerth()
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([fileText(title, rows(), about, today)], { type: 'text/csv;charset=utf-8' }))
    a.download = fileName(title, today)
    a.click()
    // not at once: the Mac app's window reads the file after the click returns
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
    toast(`Exported “${a.download}”`)
  }
  return <button type="button" onClick={save} className="block text-[11.5px] text-arc-hot hover:underline pointer-coarse:min-h-10">Export to spreadsheet</button>
}
