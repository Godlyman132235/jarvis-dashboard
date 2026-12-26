// Saves tests/fixtures/value.json: Yahoo's own answers for BHP and Apple, and what the assistant's calculator (Roamies) makes
// of them. The tests hold the app to those answers. Run it again only when the calculator's settings change:
//   node tests/fixtures/value-make.mjs ~/Developer/roamies-jarvis/showcase/tauri/sidecar/sahaj-finance-accounts.mjs
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
const { financeJob } = await import(pathToFileURL(process.argv[2]))

/** The calculator's own fetch, with every answer kept: once saved, every sum runs on the same price, rate and accounts. */
const saved = new Map()
const fetchImpl = async (url, o) => {
  if (!saved.has(url)) {
    const r = await fetch(url, o)
    saved.set(url, { ok: r.ok, status: r.status, body: await r.json() })
  }
  const { ok, status, body } = saved.get(url)
  return { ok, status, json: async () => structuredClone(body) }
}
const now = Date.now()
const run = (input) => financeJob(input, { fetchImpl, now: () => now })
const SETTINGS = { usual: {}, changed: { discount: 11, terminal: 3, growth: 6 } }

const out = { about: 'Real Yahoo accounts and what the assistant\'s calculator makes of them. Made by value-make.mjs; do not edit.', saved: new Date(now).toISOString(), shares: {} }
for (const symbol of ['BHP.AX', 'AAPL']) {
  const answers = {}
  for (const [name, settings] of Object.entries(SETTINGS)) {
    const v = await run({ do: 'value', symbol, ...settings })
    answers[name] = { settings, low: v.low, middle: v.middle, high: v.high, priceAssumes: v.priceAssumes.growthPercent, pastSalesGrowthPercent: v.pastSalesGrowthPercent, inputs: v.inputs, price: v.price, currency: v.currency }
  }
  // the grid comes from its `dcf` job, on round figures in the share price's currency
  const round = { fcf: 15000, netDebt: 12000, shares: 5000, growth: Array(5).fill(4), discount: 9, terminal: 2.5 }
  const d = await run({ do: 'dcf', ...round, price: answers.usual.price })
  const url = [...saved.keys()].find((u) => u.includes(`/timeseries/${symbol}?`))
  const fxUrl = [...saved.keys()].find((u) => u.includes('%3DX') && symbol === 'BHP.AX')
  const raw = structuredClone(saved.get(url).body)
  for (const row of raw.timeseries.result) delete row.timestamp
  out.shares[symbol] = { price: answers.usual.price, currency: answers.usual.currency, fx: fxUrl ? saved.get(fxUrl).body.chart.result[0].meta.regularMarketPrice : null, answers, grid: { ...round, answer: d.grid }, raw }
}
writeFileSync(new URL('./value.json', import.meta.url), `${JSON.stringify(out)}\n`)
