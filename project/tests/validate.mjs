// Validates every file in the jarvis-data repo against its JSON Schema.
// Used by tests/schemas.test.mjs and runnable on its own: npm run validate-data
import Ajv from 'ajv'
import addFormats from 'ajv-formats'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
export const SCHEMA_DIR = join(here, '..', 'schemas')
export const DATA_DIR =
  process.env.JARVIS_DATA ?? join(here, '..', '..', 'jarvis-data')

// One entry per file in 00-core.md B3. `dir` entries cover every .json in a folder
// (`nested`: in each folder inside it).
export const MAP = [
  { file: 'todos/items.json',         schema: 'todos.items' },
  { file: 'todos/settings.json',      schema: 'todos.settings', optional: true }, // app creates it on first sync
  { file: 'habits/habits.json',       schema: 'habits.habits' },
  { file: 'habits/log.json',          schema: 'habits.log' },
  { file: 'schedule/blocks.json',     schema: 'schedule.blocks' },
  { file: 'schedule/template.json',   schema: 'schedule.template' },
  { file: 'schedule/categories.json', schema: 'schedule.categories' },
  { file: 'schedule/pins.json',       schema: 'schedule.pins', optional: true },  // app creates on first sync
  { file: 'schedule/marks.json',      schema: 'schedule.marks', optional: true },
  { file: 'holdings/lots.json',       schema: 'holdings.lots' },
  { file: 'portfolio/widgets.json',   schema: 'portfolio.widgets', optional: true }, // pinned widgets: made by the first one
  { file: 'portfolio/limits.json',    schema: 'portfolio.limits', optional: true }, // his own limits, once he sets them
  { file: 'portfolio/decisions.json', schema: 'portfolio.decisions', optional: true }, // the decision journal, once he writes one
  { file: 'research/investors.json',  schema: 'research.investors', optional: true }, // written by jobs/investors.ts
  { file: 'watchlist.json',           schema: 'watchlist' },
  { file: 'market/quotes.json',       schema: 'market.quotes' },
  { file: 'market/top20.json',        schema: 'market.top20', optional: true },    // researched every 3 months (Phase 7)
  { file: 'alerts/settings.json',     schema: 'alerts.settings', optional: true }, // app creates on first sync
  { file: 'alerts/state.json',        schema: 'alerts.state', optional: true },    // written by the alerts job
  { file: 'alerts/breaking.json',     schema: 'alerts.breaking', optional: true }, // written by the news job (breaking-news pings)
  { file: 'alerts/calendar.json',     schema: 'alerts.calendar', optional: true }, // written by the alerts job (coming-date pings)
  { file: 'alerts/digest.json',       schema: 'alerts.digest', optional: true },   // written by the news job (Sunday digest)
  { file: 'news/reasons.json',        schema: 'news.reasons', optional: true },    // his Claude's Sunday check of his reasons
  { file: 'friend/alerts-state.json', schema: 'alerts.state', optional: true },    // the friend's price alerts sent (jobs/friend.ts)
  { file: 'friend/breaking.json',     schema: 'alerts.breaking', optional: true }, // the friend's breaking news sent (jobs/friend.ts)
  { file: 'morning/brief.json',       schema: 'morning.brief', optional: true },   // his day and the news, for the morning message (jobs/morning-write.ts)
  { file: 'morning/latest.json',      schema: 'morning.latest', optional: true },  // emails and school site, saved by his Claude's morning routine
  { file: 'schedule/terms.json',      schema: 'schedule.terms', optional: true },  // Sahaj enters his term dates
  { file: 'reminders/queue.json',     schema: 'reminders.queue', optional: true }, // built by the app, Jarvis and the news job
  { file: 'market/fx.json',           schema: 'market.fx' },
  { file: 'news/outlets.json',        schema: 'news.outlets' },
  { file: 'news/stories.json',        schema: 'news.stories' },
  { file: 'news/meta.json',           schema: 'news.meta', optional: true },
  { file: 'widget.json',              schema: 'widget' },
  { dir:  'market/history',           schema: 'market.history' },
  { dir:  'news/summaries',           schema: 'news.summaries.day' },
  { file: 'news/text.json',           schema: 'news.text', optional: true }, // the article text for Claude's scoring run (jobs/article-text.ts)
  { dir:  'news/scores',              schema: 'news.scores.day', optional: true }, // Claude's read of each article (jobs/scores.mjs)
  { dir:  'map/layers',               schema: 'map.layer', optional: true },
  { file: 'map/meta.json',            schema: 'map.meta', optional: true },
  { file: 'research/stocks.json',     schema: 'research.stocks', optional: true }, // daily research job (Step 6)
  { file: 'market/insiders/companies.json',   schema: 'market.insiders.companies', optional: true },   // insiders job: company insiders (SEC Form 4)
  { file: 'market/insiders/politicians.json', schema: 'market.insiders.politicians', optional: true }, // insiders job: US House members' trades
  { file: 'market/insiders/state.json',       schema: 'market.insiders.state', optional: true },       // insiders job: reports already opened
  { dir:  'requests',                 schema: 'requests.request' },
  { file: 'chats/projects.json',      schema: 'chats.projects', optional: true },  // app creates it on first sync
  { dir:  'chats', nested: true,      schema: 'chats.chat', optional: true },      // chats/<folder>/<chat>.json
]

export function buildAjv() {
  const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true })
  addFormats(ajv)
  for (const f of readdirSync(SCHEMA_DIR).filter((n) => n.endsWith('.schema.json'))) {
    ajv.addSchema(JSON.parse(readFileSync(join(SCHEMA_DIR, f), 'utf8')))
  }
  return ajv
}

export function schemaIds() {
  return readdirSync(SCHEMA_DIR)
    .filter((n) => n.endsWith('.schema.json'))
    .map((n) => JSON.parse(readFileSync(join(SCHEMA_DIR, n), 'utf8')).$id)
}

/** @returns {{file:string, schema:string, ok:boolean, errors:string|null}[]} */
export function validateDataDir(dataDir = DATA_DIR) {
  const ajv = buildAjv()
  const results = []

  const check = (rel, schemaId, optional = false) => {
    const abs = join(dataDir, rel)
    if (!existsSync(abs)) {
      if (optional) return
      results.push({ file: rel, schema: schemaId, ok: false, errors: 'missing file' })
      return
    }
    let data
    try {
      data = JSON.parse(readFileSync(abs, 'utf8'))
    } catch (e) {
      results.push({ file: rel, schema: schemaId, ok: false, errors: `not valid JSON: ${e.message}` })
      return
    }
    const validate = ajv.getSchema(schemaId)
    const ok = validate(data)
    results.push({
      file: rel,
      schema: schemaId,
      ok,
      errors: ok ? null : ajv.errorsText(validate.errors, { separator: '\n  ' }),
    })
  }

  for (const entry of MAP) {
    if (entry.file) check(entry.file, entry.schema, entry.optional)
    else {
      const abs = join(dataDir, entry.dir)
      if (!existsSync(abs)) {
        if (!entry.optional) results.push({ file: entry.dir, schema: entry.schema, ok: false, errors: 'missing folder' })
        continue
      }
      const dirs = entry.nested
        ? readdirSync(abs, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => join(entry.dir, d.name))
        : [entry.dir]
      for (const dir of dirs) {
        for (const n of readdirSync(join(dataDir, dir)).filter((n) => n.endsWith('.json') || n.endsWith('.geojson'))) {
          check(join(dir, n), entry.schema)
        }
      }
    }
  }
  return results
}

// CLI
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const results = validateDataDir()
  let bad = 0
  for (const r of results) {
    if (r.ok) console.log(`ok    ${r.file}  (${r.schema})`)
    else {
      bad++
      console.error(`FAIL  ${r.file}  (${r.schema})\n  ${r.errors}`)
    }
  }
  console.log(`\n${results.length - bad}/${results.length} files valid in ${DATA_DIR}`)
  process.exit(bad ? 1 : 0)
}
