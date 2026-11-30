// Jarvis iPhone widget (Scriptable). Phase 8, see docs/widget-setup.md.
// Reads widget.json from jarvis-data with a READ-ONLY token kept in this iPhone's Keychain.
// Research only, not financial advice. Widget parameter "private" hides amounts.
//
// The top half is plain logic (tested on the Mac by tests/widget-script.test.mjs); the bottom
// half draws it with Scriptable. Nothing here writes anywhere.

const REPO = 'Godlyman132235/jarvis-data'
const SITE = 'https://jarvis-dashboard-1389.vercel.app/' // live Vercel address (confirmed 29 Nov 2026)
const KEY_TOKEN = 'jarvis-widget-token'
const KEY_EXPIRY = 'jarvis-widget-token-expiry'

const C = {
  bg: '#0B0B10',
  ink: '#ECECF1',
  mute: '#A3A4B3',
  faint: '#6E6F80',
  accent: '#F26B2B',
  up: '#2BB673',
  down: '#E5484D',
  amber: '#FF8A3D',
}
const AMBER_MIN = 90
const RED_MIN = 6 * 60
const PERTH = 8 * 3600 * 1000

const PARTS = [
  ['news', 'News'], ['map', 'Map'], ['prices', 'Prices'], ['alerts', 'Alerts'],
  ['reminders', 'Remind'], ['summaries', 'Summary'], ['jarvis', 'Jarvis'], ['requests', 'Asks'],
]
const GLYPH = { ok: ['●', C.up], warn: ['◐', C.amber], bad: ['✕', C.down], off: ['○', C.faint] }

function oneLine(s, max) {
  const t = String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t
}

function money(n, prefix) {
  if (typeof n !== 'number' || !isFinite(n)) return null
  return `${n < 0 ? '-' : ''}${prefix}${Math.round(Math.abs(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`
}

function pct(p) {
  if (typeof p !== 'number' || !isFinite(p)) return null
  const arrow = p > 0 ? '▲' : p < 0 ? '▼' : ''
  return `${arrow}${Math.abs(p).toFixed(1)}%`
}

function hm12(ms) {
  const d = new Date(ms + PERTH)
  const h = d.getUTCHours()
  const m = d.getUTCMinutes()
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`
}

const perthDay = (ms) => Math.floor((ms + PERTH) / 86400000)

/** "prices 3:05pm" (today) or "prices Fri 4pm": every number comes with its time. */
function pricesAt(iso, now) {
  const t = Date.parse(iso || '')
  if (!isFinite(t)) return null
  const day = perthDay(t) === perthDay(now) ? '' : `${['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed'][((perthDay(t) % 7) + 7) % 7]} `
  return `prices ${day}${hm12(t)}`
}

/** How old the file is: fresh, amber (> 90 min) or red (> 6 h). No time → red. */
function ageTone(written, now) {
  const t = Date.parse(written ?? '')
  if (!isFinite(t)) return 'red'
  const min = (now - t) / 60000
  return min > RED_MIN ? 'red' : min > AMBER_MIN ? 'amber' : 'fresh'
}

/** Now and Next from the blocks at this moment (the file's own now/next were right only when written). */
function nowNext(blocks, now) {
  const bs = (Array.isArray(blocks) ? blocks : [])
    .map((b) => ({ ...b, s: Date.parse(b.start), e: Date.parse(b.end) }))
    .filter((b) => isFinite(b.s) && isFinite(b.e))
  const cur = bs.filter((b) => b.s <= now && now < b.e).sort((a, b) => a.e - b.e)[0]
  const nxt = bs.filter((b) => b.s > now && !(b.routine && b.category === 'Rest')).sort((a, b) => a.s - b.s)[0]
  return {
    now: cur ? { title: oneLine(cur.title, 40), until: hm12(cur.e) } : null,
    next: nxt ? { title: oneLine(nxt.title, 40), at: `${perthDay(nxt.s) === perthDay(now) ? '' : 'tmrw '}${hm12(nxt.s)}` } : null,
  }
}

/** How many to-do rows fit: by widget size, minus rows already used. Large uses the screen height. */
function todoRows(family, screenHeight) {
  if (family === 'large') return screenHeight && screenHeight < 700 ? 4 : 5
  if (family === 'medium') return 2
  return 0
}

/**
 * Everything the widget will show, as plain data. `opts`: family, private, now (ms),
 * screenHeight, expiry (YYYY-MM-DD or null).
 */
function plan(w, opts) {
  const now = opts.now
  const fam = opts.family || 'large'
  const tone = ageTone(w && w.written, now)
  const p = w && w.portfolio
  const out = { family: fam, tone, updated: null, portfolio: null, now: null, next: null, todos: [], headline: null, dots: [], notes: [] }

  const writtenMs = Date.parse((w && w.written) || '')
  out.updated = isFinite(writtenMs) ? `updated ${hm12(writtenMs)}` : 'not updated yet'

  if (p && typeof p.aud === 'number') {
    const old = p.stale || tone === 'red'
    out.portfolio = {
      aud: opts.private ? 'A$•••' : money(p.aud, 'A$'),
      usd: opts.private ? null : p.usd == null ? '[NO DATA: no USD rate]' : money(p.usd, 'US$'),
      pct: pct(p.pctToday),
      pctTone: typeof p.pctToday === 'number' ? (p.pctToday > 0 ? 'up' : p.pctToday < 0 ? 'down' : 'mute') : 'mute',
      asOf: pricesAt(p.asOf, now),
      old,
    }
  }
  const nn = nowNext(w && w.blocks, now)
  out.now = nn.now
  out.next = nn.next

  const rows = todoRows(fam, opts.screenHeight)
  const todos = Array.isArray(w && w.todos) ? w.todos : []
  out.todos = todos.slice(0, rows).map((t) => oneLine(t.title, 44))
  out.moreTodos = Math.max(0, todos.length - out.todos.length)

  if (fam === 'large' && w && w.headline && typeof w.headline === 'object') {
    out.headline = { title: oneLine(w.headline.title, 120), outlet: oneLine(w.headline.outlet, 30) }
  }
  if (fam === 'large' && w && w.health) {
    out.dots = PARTS.map(([k, name]) => {
      const st = (w.health[k] && w.health[k].status) || 'off'
      return { name, status: GLYPH[st] ? st : 'off' }
    })
  }
  if (opts.expiry) {
    const days = Math.ceil((Date.parse(`${opts.expiry}T00:00:00+08:00`) - now) / 86400000)
    if (isFinite(days) && days <= 14) out.notes.push(days <= 0 ? 'Widget token expired: make a new one' : `Widget token ends in ${days} d`)
  }
  return out
}

/** The one line for the Lock Screen (accessoryRectangular). */
function lockLine(pl) {
  if (pl.portfolio && pl.portfolio.aud) return `${pl.portfolio.aud}${pl.portfolio.pct ? ` ${pl.portfolio.pct}` : ''}${pl.portfolio.old ? ' old' : ''}`
  if (pl.now) return `Now: ${pl.now.title}`
  if (pl.next) return `Next: ${pl.next.title} ${pl.next.at}`
  return 'Jarvis'
}

// ---------------------------------------------------------------- Scriptable from here down

function color(name) {
  return new Color(C[name] || name)
}

function text(stack, s, size, col, opts = {}) {
  const t = stack.addText(s)
  t.font = opts.mono ? Font.regularMonospacedSystemFont(size) : opts.bold ? Font.semiboldSystemFont(size) : Font.systemFont(size)
  t.textColor = color(col)
  t.lineLimit = opts.lines || 1
  if (opts.min) t.minimumScaleFactor = opts.min
  return t
}

function message(title, body) {
  const w = new ListWidget()
  w.backgroundColor = color('bg')
  w.url = SITE
  text(w, title, 14, 'ink', { bold: true })
  w.addSpacer(4)
  text(w, body, 12, 'mute', { lines: 4 })
  return w
}

function draw(pl) {
  const w = new ListWidget()
  w.backgroundColor = color('bg')
  w.url = SITE
  w.refreshAfterDate = new Date(Date.now() + 15 * 60000)
  const toneCol = pl.tone === 'red' ? 'down' : pl.tone === 'amber' ? 'amber' : 'faint'

  if (pl.family === 'accessoryRectangular' || pl.family === 'accessoryInline') {
    text(w, lockLine(pl), 13, 'ink', { min: 0.7 })
    return w
  }

  const head = w.addStack()
  head.centerAlignContent()
  text(head, 'Jarvis', 12, 'accent', { bold: true })
  head.addSpacer()
  text(head, pl.updated, 10, toneCol)
  w.addSpacer(6)

  if (pl.portfolio) {
    const row = w.addStack()
    row.bottomAlignContent()
    text(row, pl.portfolio.aud || '[NO DATA]', pl.family === 'small' ? 20 : 24, pl.portfolio.old ? 'mute' : 'ink', { mono: true, min: 0.6 })
    row.addSpacer(6)
    if (pl.portfolio.pct) text(row, pl.portfolio.pct, 12, pl.portfolio.pctTone, { mono: true })
    const sub = [pl.portfolio.usd, pl.portfolio.asOf, pl.portfolio.old ? 'old' : null].filter(Boolean).join('  ')
    if (sub) text(w, sub, 10, pl.portfolio.old ? 'amber' : 'faint', { mono: true })
  } else {
    text(w, 'Portfolio: no prices yet', 12, 'faint')
  }
  w.addSpacer(6)

  text(w, pl.now ? `Now  ${pl.now.title} · until ${pl.now.until}` : 'Now  free', 12, 'ink')
  if (pl.family !== 'small') text(w, pl.next ? `Next  ${pl.next.title} · ${pl.next.at}` : 'Next  nothing planned', 12, 'mute')

  if (pl.todos.length) {
    w.addSpacer(6)
    for (const t of pl.todos) text(w, `◻ ${t}`, 12, 'ink')
    if (pl.moreTodos) text(w, `+${pl.moreTodos} more`, 10, 'faint')
  }
  if (pl.headline) {
    w.addSpacer(6)
    text(w, pl.headline.title, 11, 'mute', { lines: 2 })
    text(w, pl.headline.outlet, 9, 'faint')
  }
  if (pl.dots.length) {
    w.addSpacer()
    const dots = w.addStack()
    for (const d of pl.dots) {
      text(dots, GLYPH[d.status][0], 9, GLYPH[d.status][1])
      dots.addSpacer(2)
      text(dots, d.name, 8, 'faint')
      dots.addSpacer(5)
    }
  }
  for (const n of pl.notes) text(w, n, 10, 'amber')
  return w
}

async function setup() {
  const a = new Alert()
  a.title = 'Jarvis widget token'
  a.message = 'Paste the READ-ONLY GitHub token for jarvis-data (see docs/widget-setup.md). It stays in this iPhone\'s Keychain.'
  a.addSecureTextField('github_pat_…', '')
  a.addTextField('Expiry date YYYY-MM-DD (optional)', '')
  a.addAction('Save')
  if (Keychain.contains(KEY_TOKEN)) a.addDestructiveAction('Remove saved token')
  a.addCancelAction('Cancel')
  const i = await a.presentAlert()
  if (i === 0) {
    const t = a.textFieldValue(0).trim()
    const exp = a.textFieldValue(1).trim()
    if (t) Keychain.set(KEY_TOKEN, t)
    if (/^\d{4}-\d{2}-\d{2}$/.test(exp)) Keychain.set(KEY_EXPIRY, exp)
  } else if (i === 1 && Keychain.contains(KEY_TOKEN)) {
    Keychain.remove(KEY_TOKEN)
    if (Keychain.contains(KEY_EXPIRY)) Keychain.remove(KEY_EXPIRY)
  }
}

async function load(token) {
  const r = new Request(`https://api.github.com/repos/${REPO}/contents/widget.json`)
  r.headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github.raw+json', 'X-GitHub-Api-Version': '2022-11-28' }
  r.timeoutInterval = 20
  const body = await r.loadString()
  const code = r.response && r.response.statusCode
  if (code === 401) throw new Error('Token rejected: make a new read-only token')
  if (code === 404) throw new Error('widget.json not found yet (or the token cannot see jarvis-data)')
  if (code && code >= 400) throw new Error(`GitHub error ${code}`)
  return JSON.parse(body)
}

async function main() {
  if (!config.runsInWidget) await setup()
  if (!Keychain.contains(KEY_TOKEN)) {
    Script.setWidget(message('Jarvis', 'Open Scriptable and run "jarvis" once to paste the read-only token.'))
    return Script.complete()
  }
  const family = config.widgetFamily || 'large'
  let widget
  try {
    const data = await load(Keychain.get(KEY_TOKEN))
    const pl = plan(data, {
      family,
      private: String(args.widgetParameter || '').trim().toLowerCase() === 'private',
      now: Date.now(),
      screenHeight: Device.screenSize().height,
      expiry: Keychain.contains(KEY_EXPIRY) ? Keychain.get(KEY_EXPIRY) : null,
    })
    widget = draw(pl)
  } catch (e) {
    widget = message("Can't reach Jarvis", String((e && e.message) || e).slice(0, 120))
  }
  if (config.runsInWidget) Script.setWidget(widget)
  else await widget.presentLarge()
  Script.complete()
}

// test hook (the Mac test reads the logic above; Scriptable never has `module`)
if (typeof module !== 'undefined') module.exports = { plan, lockLine, nowNext, ageTone, money, pct, hm12, oneLine, todoRows, pricesAt }
// RUN
if (typeof Script !== 'undefined') await main()
