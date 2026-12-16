// All "today" maths uses the Perth calendar date (00-core B1.5), whatever the device clock zone.
export const TZ = 'Australia/Perth'

const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })

export function todayPerth(now: Date = new Date()): string {
  return ymd.format(now)
}

/** Minutes since midnight, Perth. */
export function minutesNowPerth(now: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(now)
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? 0)
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? 0)
  return h * 60 + m
}

function toUTC(d: string): Date {
  const [y, m, day] = d.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day))
}

function fromUTC(d: Date): string {
  return d.toISOString().slice(0, 10)
}

export function addDays(d: string, n: number): string {
  const x = toUTC(d)
  x.setUTCDate(x.getUTCDate() + n)
  return fromUTC(x)
}

export function addMonths(d: string, n: number): string {
  const x = toUTC(d)
  const day = x.getUTCDate()
  x.setUTCDate(1)
  x.setUTCMonth(x.getUTCMonth() + n)
  const last = new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate()
  x.setUTCDate(Math.min(day, last))
  return fromUTC(x)
}

export function diffDays(a: string, b: string): number {
  return Math.round((toUTC(a).getTime() - toUTC(b).getTime()) / 86400000)
}

/** 0 = Sunday … 6 = Saturday (same as JS and habits.days). */
export function weekday(d: string): number {
  return toUTC(d).getUTCDay()
}

export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const DAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function shortDate(d: string): string {
  const x = toUTC(d)
  return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`
}

export function monthIndex(name: string): number {
  return MONTHS.findIndex((m) => name.toLowerCase().startsWith(m.toLowerCase()))
}

/** "17:30" -> "5:30pm", "09:00" -> "9am", "24:00" (end of day) -> "12am". */
export function prettyTime(t: string): string {
  const [hRaw, m] = t.split(':').map(Number)
  const h = hRaw % 24
  const suffix = h >= 12 ? 'pm' : 'am'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return m === 0 ? `${h12}${suffix}` : `${h12}:${String(m).padStart(2, '0')}${suffix}`
}

/** "09:00", "10:30" -> "9am–10:30am" (schedule blocks; stored times stay 24-hour) */
export const timeRange = (a: string, b: string) => `${prettyTime(a)}–${prettyTime(b)}`

/** Every 15 minutes of the day as stored "HH:MM" values, for 12-hour pickers */
export const QUARTER_HOURS: string[] = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`)

export function longDatePerth(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-AU', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(now)
}

export function clockPerth(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)
}

/** Perth time now as a 12-hour clock, minutes always shown ("5:30pm", "5:00pm", "12:05am") */
export function clock12Perth(now: Date = new Date()): string {
  const [h, m] = clockPerth(now).split(':').map(Number)
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')}${h >= 12 ? 'pm' : 'am'}`
}
