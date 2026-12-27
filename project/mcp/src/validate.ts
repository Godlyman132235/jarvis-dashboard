// Every write is checked against the same JSON Schemas the repo tests use (schemas/).
import Ajv from 'ajv'
import addFormats from 'ajv-formats'
import habits from '../../schemas/habits.habits.schema.json'
import log from '../../schemas/habits.log.schema.json'
import requests from '../../schemas/requests.request.schema.json'
import items from '../../schemas/todos.items.schema.json'
import settings from '../../schemas/todos.settings.schema.json'
import blocks from '../../schemas/schedule.blocks.schema.json'
import schedCats from '../../schemas/schedule.categories.schema.json'
import lots from '../../schemas/holdings.lots.schema.json'
import watchlist from '../../schemas/watchlist.schema.json'
import outlets from '../../schemas/news.outlets.schema.json'
import stories from '../../schemas/news.stories.schema.json'
import newsMeta from '../../schemas/news.meta.schema.json'
import summary from '../../schemas/news.summary.schema.json'
import summaryDay from '../../schemas/news.summaries.day.schema.json'
import scoresDay from '../../schemas/news.scores.day.schema.json'
import newsText from '../../schemas/news.text.schema.json'
import mapLayer from '../../schemas/map.layer.schema.json'
import mapMeta from '../../schemas/map.meta.schema.json'
import widget from '../../schemas/widget.schema.json'
import quotes from '../../schemas/market.quotes.schema.json'
import fx from '../../schemas/market.fx.schema.json'
import history from '../../schemas/market.history.schema.json'
import top20 from '../../schemas/market.top20.schema.json'
import alertSettings from '../../schemas/alerts.settings.schema.json'
import alertState from '../../schemas/alerts.state.schema.json'
import alertBreaking from '../../schemas/alerts.breaking.schema.json'
import morningBrief from '../../schemas/morning.brief.schema.json'
import morningLatest from '../../schemas/morning.latest.schema.json'
import terms from '../../schemas/schedule.terms.schema.json'
import remindersQueue from '../../schemas/reminders.queue.schema.json'
import research from '../../schemas/research.stocks.schema.json'
import alertCalendar from '../../schemas/alerts.calendar.schema.json'
import insidersCompanies from '../../schemas/market.insiders.companies.schema.json'
import insidersPoliticians from '../../schemas/market.insiders.politicians.schema.json'
import insidersState from '../../schemas/market.insiders.state.schema.json'
import portfolioWidgets from '../../schemas/portfolio.widgets.schema.json'
import portfolioLimits from '../../schemas/portfolio.limits.schema.json'
import researchInvestors from '../../schemas/research.investors.schema.json'
import alertDigest from '../../schemas/alerts.digest.schema.json'
import newsReasons from '../../schemas/news.reasons.schema.json'
import type { Validator } from './github'

const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true })
addFormats(ajv)
for (const s of [items, settings, habits, log, requests, blocks, schedCats, lots, watchlist, outlets, stories, newsMeta, summary, summaryDay, scoresDay, newsText, mapLayer, mapMeta, widget, quotes, fx, history, top20, alertSettings, alertState, alertBreaking, morningBrief, morningLatest, terms, remindersQueue, research, insidersCompanies, insidersPoliticians, insidersState, portfolioWidgets, portfolioLimits, researchInvestors, alertCalendar, alertDigest, newsReasons]) ajv.addSchema(s)

const BY_PATH: Record<string, string> = {
  'todos/items.json': 'todos.items',
  'todos/settings.json': 'todos.settings',
  'habits/habits.json': 'habits.habits',
  'habits/log.json': 'habits.log',
  'schedule/blocks.json': 'schedule.blocks',
  'holdings/lots.json': 'holdings.lots',
  'portfolio/widgets.json': 'portfolio.widgets',
  'portfolio/limits.json': 'portfolio.limits',
  'watchlist.json': 'watchlist',
  'news/outlets.json': 'news.outlets',
  'news/stories.json': 'news.stories',
  'news/meta.json': 'news.meta',
  'news/text.json': 'news.text',
  'map/meta.json': 'map.meta',
  'widget.json': 'widget',
  'market/quotes.json': 'market.quotes',
  'market/fx.json': 'market.fx',
  'market/top20.json': 'market.top20',
  'alerts/settings.json': 'alerts.settings',
  'alerts/state.json': 'alerts.state',
  'alerts/breaking.json': 'alerts.breaking',
  'alerts/calendar.json': 'alerts.calendar',
  'alerts/digest.json': 'alerts.digest',
  'news/reasons.json': 'news.reasons',
  'friend/alerts-state.json': 'alerts.state',
  'friend/breaking.json': 'alerts.breaking',
  'morning/brief.json': 'morning.brief',
  'morning/latest.json': 'morning.latest',
  'schedule/terms.json': 'schedule.terms',
  'reminders/queue.json': 'reminders.queue',
  'research/stocks.json': 'research.stocks',
  'research/investors.json': 'research.investors',
  'market/insiders/companies.json': 'market.insiders.companies',
  'market/insiders/politicians.json': 'market.insiders.politicians',
  'market/insiders/state.json': 'market.insiders.state',
}

export const validate: Validator = (path, data) => {
  const id = BY_PATH[path] ?? (path.startsWith('requests/') ? 'requests.request' : path.startsWith('news/summaries/') ? 'news.summaries.day' : path.startsWith('news/scores/') ? 'news.scores.day' : /^map\/layers\/[a-z]+\.geojson$/.test(path) ? 'map.layer' : path.startsWith('market/history/') ? 'market.history' : null)
  if (!id) return null
  const v = ajv.getSchema(id)!
  return v(data) ? null : `${path} would break its format (${ajv.errorsText(v.errors, { separator: '; ' })}).`
}
