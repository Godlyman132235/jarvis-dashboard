// The phone chat's server side (api/_lib/chat.js) against a pretend OpenRouter. All data is made up.
import { beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { clearChatMemory, freeModels, handleChat, PAID_MOST, paidOffer, safeDetail } from '../api/_lib/chat.js'
import { cleanTool, GENERAL_TOOLS, HIDDEN, hideAmounts, isGeneral } from '../api/_lib/chatPrivacy.js'
import { COOKIE, makeToken } from '../api/_lib/lock.js'
import middleware from '../middleware.js'

const KEY = 'sk-or-not-a-secret-made-up'
const env = { SITE_PASSWORD: 'pw', SESSION_KEY: 'k'.repeat(64), OPENROUTER_API_KEY: KEY }
const model = (id, more = {}) => ({ id, name: `Maker: ${id.split('/')[1].replace(':free', '')} (free)`, context_length: 200_000, created: 1, pricing: { prompt: '0', completion: '0' }, supported_parameters: ['tools', 'max_tokens', 'reasoning'], ...more })
const [GLM, GEMMA] = ['z-ai/glm-5.3:free', 'google/gemma-4-31b-it:free']
const HAIKU = model('anthropic/claude-haiku-5.5', { name: 'Anthropic: Claude Haiku 5.5', pricing: { prompt: '0.0000001', completion: '0.0000005', web_search: '0.01' } })
const LIST = [HAIKU, model(GEMMA), model(GLM)]

const delta = (d, finish = null) => ({ choices: [{ index: 0, delta: d, finish_reason: finish }] })
const sse = (...chunks) => new Response([': OPENROUTER PROCESSING\n\n', ...chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`), 'data: [DONE]\n\n'].join(''), { headers: { 'Content-Type': 'text/event-stream' } })
const says = (...words) => sse(...words.map((content) => delta({ content })), delta({}, 'stop'))
const error = (status, message, headers = {}) => new Response(JSON.stringify({ error: { code: status, message } }), { status, headers })
const nobody = () => error(404, 'No endpoints found matching your data policy')
const dayLimit = () => error(429, 'Rate limit exceeded: free-models-per-day', { 'X-RateLimit-Limit': '1000', 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(Date.parse('2026-12-27T00:00:00Z')) })

/** A pretend OpenRouter: `answer(body, n)` replies to the n-th chat request. */
function openRouter(answer, models = LIST) {
  const asked = []
  const raw = []
  const fetchImpl = async (url, init = {}) => {
    if (url.endsWith('/models')) {
      assert.equal(init.headers, undefined, 'the key is not needed for the list')
      return Response.json({ data: models })
    }
    assert.equal(url, 'https://openrouter.ai/api/v1/chat/completions')
    assert.equal(init.headers.Authorization, `Bearer ${KEY}`)
    raw.push(init.body)
    asked.push(JSON.parse(init.body))
    return answer(asked.at(-1), asked.length)
  }
  return { fetchImpl, asked, raw }
}
async function post(body, { headers = {}, cookie = true, over = env, method = 'POST', fetchImpl } = {}) {
  const h = new Headers({ 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-origin', ...headers })
  if (cookie) h.set('Cookie', `${COOKIE}=${await makeToken(env, Math.floor(Date.now() / 1000))}`)
  const res = await handleChat(new Request('https://x.test/api/chat', { method, headers: h, body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined }), over, fetchImpl ?? (() => assert.fail('OpenRouter must not be called')))
  const text = await res.text()
  assert.ok(!text.includes(KEY), 'the key never reaches the browser')
  return { res, text, events: res.ok ? text.trim().split('\n').map((l) => JSON.parse(l)) : [] }
}
const ask = (text, more = {}) => ({ messages: [{ role: 'user', text }], steps: [], ...more })
const GENERAL = 'What is inflation?'
const PRIVATE = 'How is my portfolio doing?'

beforeEach(clearChatMemory)

test('streams word by word from the first private free model, and names it', async () => {
  let more
  const part = (c) => new TextEncoder().encode(`data: ${JSON.stringify(c)}\n\n`)
  const { fetchImpl, asked } = openRouter(() => new Response(new ReadableStream({
    async start(out) {
      out.enqueue(part(delta({ content: 'Hel' })))
      await new Promise((r) => (more = r))
      out.enqueue(part(delta({ content: 'lo' })))
      out.enqueue(part(delta({}, 'stop')))
      out.close()
    },
  })))
  const h = { 'Content-Type': 'application/json', Cookie: `${COOKIE}=${await makeToken(env, Math.floor(Date.now() / 1000))}` }
  const res = await handleChat(new Request('https://x.test/api/chat', { method: 'POST', headers: h, body: JSON.stringify(ask(PRIVATE)) }), env, fetchImpl)
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader()
  let seen = ''
  while (!seen.includes('Hel')) seen += (await reader.read()).value
  assert.ok(!seen.includes('"lo"'), 'the first words arrive before the answer is finished')
  more()
  for (let r; !(r = await reader.read()).done; ) seen += r.value
  assert.deepEqual(seen.trim().split('\n').map((l) => JSON.parse(l)), [
    { t: 'model', id: GLM, label: 'glm-5.3, free, via OpenRouter' },
    { t: 'words', text: 'Hel' }, { t: 'words', text: 'lo' }, { t: 'done' },
  ])
  assert.equal(asked[0].model, GLM)
  assert.deepEqual(asked[0].provider, { data_collection: 'deny', max_price: { prompt: 0, completion: 0 } })
})

test('asks for a tool, then answers with what was looked up', async () => {
  const call = (index, d) => delta({ tool_calls: [{ index, ...d }] })
  const { fetchImpl, asked } = openRouter((b, n) => (n === 1 ? sse(call(0, { id: 'c1', function: { name: 'get_portfolio', arguments: '{' } }), call(0, { function: { arguments: '}' } }), delta({}, 'tool_calls')) : says('Up 2%.')))
  const first = await post(ask(PRIVATE), { fetchImpl })
  assert.deepEqual(first.events, [{ t: 'calls', calls: [{ id: 'c1', name: 'get_portfolio', args: '{}' }], general: false, lead: GLM }])
  const second = await post(ask(PRIVATE, { steps: [{ calls: first.events[0].calls, results: ['Portfolio today: +2%'] }], lead: GLM }), { fetchImpl })
  assert.equal(second.events.at(-1).t, 'done')
  assert.deepEqual(asked[1].messages.slice(-2), [
    { role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'get_portfolio', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: 'c1', content: 'Portfolio today: +2%' },
  ])
})

test('after four rounds of looking things up it must answer', async () => {
  const { fetchImpl, asked } = openRouter(() => says('ok'))
  const step = { calls: [{ id: 'a', name: 'get_news', args: '{}' }], results: ['news'] }
  await post(ask(PRIVATE, { steps: [step, step, step, step] }), { fetchImpl })
  assert.equal(asked[0].tool_choice, 'none')
  assert.equal((await post(ask(PRIVATE, { steps: Array(5).fill(step) }))).res.status, 400)
})

test('moves to the backup: busy, half an answer, an empty one, a stream that just stops', async () => {
  const half = () => sse(delta({ content: 'Half' }), { error: { code: 502, message: 'gone' }, choices: [{ delta: { content: '' }, finish_reason: 'error' }] })
  const cut = () => new Response(`data: ${JSON.stringify(delta({ content: 'Cut' }))}\n\n`)
  for (const [bad, said] of [[() => error(503, 'busy'), false], [() => error(429, 'upstream is busy'), false], [half, true], [() => sse(delta({}, 'stop')), false], [cut, true], [() => Promise.reject(new Error('network')), false]]) {
    clearChatMemory()
    const { fetchImpl, asked } = openRouter((b, n) => (n === 1 ? bad() : says('Whole')))
    const { events } = await post(ask(PRIVATE), { fetchImpl })
    assert.deepEqual(asked.map((a) => a.model), [GLM, GEMMA])
    assert.equal(events.some((e) => e.t === 'again'), said)
    assert.deepEqual(events.slice(-3), [{ t: 'model', id: GEMMA, label: 'gemma-4-31b-it, free, via OpenRouter' }, { t: 'words', text: 'Whole' }, { t: 'done' }])
  }
})

test('the daily limit: clear words with the time, no other free model tried, one paid answer offered', async () => {
  const { fetchImpl, asked } = openRouter(dayLimit)
  const { events } = await post(ask(PRIVATE), { fetchImpl })
  assert.equal(asked.length, 1)
  assert.equal(events[0].why, 'day')
  assert.match(events[0].message, /^Free models are used up for today\. They come back .*8:00.*am Perth time\.$/)
  assert.deepEqual(events[0].offer, { model: HAIKU.id, name: 'Claude Haiku 5.5', most: 0.0044 })
})

test('the limit per minute says to wait, and offers nothing paid', async () => {
  const { fetchImpl } = openRouter(() => error(429, 'Rate limit exceeded: free-models-per-min', { 'X-RateLimit-Limit': '20' }))
  const { events } = await post(ask(PRIVATE), { fetchImpl })
  assert.equal(events[0].why, 'minute')
  assert.equal(events[0].offer, undefined)
})

test('refuses without the password, the key, from another site, or with a broken request', async () => {
  assert.equal((await post(ask(GENERAL), { cookie: false })).res.status, 401)
  assert.equal((await middleware(new Request('https://x.test/api/chat', { method: 'POST' }))).status, 503) // no password set: shut
  assert.equal((await post(ask(GENERAL), { over: { ...env, SITE_PASSWORD: undefined } })).res.status, 503)
  const noKey = await post(ask(GENERAL), { over: { ...env, OPENROUTER_API_KEY: undefined } })
  assert.equal(noKey.res.status, 503)
  assert.match(noKey.text, /OPENROUTER_API_KEY is missing/)
  assert.equal((await post(ask(GENERAL), { over: { ...env, VITE_EDITION: 'dashboard' } })).res.status, 404) // the friend's site
  assert.equal((await post(null, { method: 'GET' })).res.status, 405)
  assert.equal((await post(ask(GENERAL), { headers: { 'Sec-Fetch-Site': 'cross-site' } })).res.status, 403)
  assert.equal((await post(ask(GENERAL), { headers: { 'Content-Type': 'text/plain' } })).res.status, 403)
  for (const bad of ['{', 'null', '{}', { messages: [], steps: [] }, { messages: [{ role: 'system', text: 'x' }], steps: [] }, { ...ask(GENERAL), steps: [{ calls: [], results: ['x'] }] }, ask('x'.repeat(500_000))]) assert.equal((await post(bad)).res.status, 400)
  const { fetchImpl, asked } = openRouter(() => error(401, 'bad key'))
  assert.match((await post(ask(GENERAL), { fetchImpl })).events[0].message, /refused the key/)
  assert.equal(asked.length, 1)
})

test('says why the models refused, without a key or an address in it', async () => {
  const { fetchImpl } = openRouter(() => error(404, `No endpoints found for ${KEY} matching your data policy. See https://openrouter.ai/settings/privacy`))
  const { events, text } = await post(ask(PRIVATE), { fetchImpl })
  assert.match(events.at(-1).message, /Reason given: .+: 404 No endpoints found for … matching your data policy\. See$/)
  assert.ok(!text.includes(KEY) && !events.at(-1).message.includes('http'))
  assert.equal(safeDetail(500, 'x'.repeat(900)).length, 144)
  assert.equal(safeDetail(undefined, { odd: true }), '')
})

test('nothing is ever logged', async (t) => {
  const spies = ['log', 'error', 'warn', 'info', 'debug'].map((k) => t.mock.method(console, k, () => {}))
  const { fetchImpl } = openRouter(() => error(500, KEY))
  await post(ask(GENERAL), { fetchImpl })
  for (const s of spies) assert.equal(s.mock.callCount(), 0)
})

test('all free models failing sends no paid request; one tap then sends exactly one, even if it fails or repeats', async () => {
  for (const paidWorks of [true, false]) {
    clearChatMemory()
    const { fetchImpl, asked } = openRouter((b) => (b.model.endsWith(':free') || !paidWorks ? error(503, 'busy') : says('Paid words')))
    const paidAsked = () => asked.filter((a) => !a.model.endsWith(':free'))
    const { events } = await post(ask(PRIVATE), { fetchImpl })
    assert.match(events.at(-1).message, /^No free private model could answer right now\..* Reason given: .*503 busy$/)
    assert.equal(paidAsked().length, 0)
    assert.ok(asked.every((a) => a.provider.max_price.prompt === 0 && a.provider.max_price.completion === 0))
    const { offer } = events.at(-1)
    const tap = { tap: 't1', model: offer.model, most: offer.most }
    const data = { calls: [{ id: 'a', name: 'get_portfolio', args: '{}' }], results: ['Portfolio today: +2%'] }
    const before = asked.length
    const paid = await post(ask(PRIVATE, { steps: [data], paid: tap }), { fetchImpl })
    assert.equal(asked.length - before, 1)
    const [sent] = paidAsked()
    assert.equal(sent.model, HAIKU.id)
    assert.deepEqual(sent.provider, { data_collection: 'deny', max_price: { prompt: 0.1, completion: 0.5 } })
    assert.equal(sent.max_tokens, 4000)
    assert.equal(sent.tools, undefined)
    assert.match(sent.messages.at(-1).content, /Portfolio today: \+2%/)
    assert.equal(paid.events.at(-1).t, paidWorks ? 'done' : 'stop')
    if (paidWorks) assert.equal(paid.events[0].label, 'Claude Haiku 5.5, paid, via OpenRouter')
    await post(ask(PRIVATE, { steps: [data], paid: tap }), { fetchImpl })
    assert.equal(paidAsked().length, 1, 'the same tap never pays twice')
  }
})

test('a paid answer has a ceiling: dearer than shown, over the limit, or another model is refused before anything is sent', async () => {
  const { fetchImpl, asked } = openRouter(() => says('x'))
  for (const paid of [{ tap: 'a', model: HAIKU.id, most: 0.001 }, { tap: 'b', model: 'openai/expensive', most: 1 }]) {
    const { events } = await post(ask(PRIVATE, { paid }), { fetchImpl })
    assert.match(events[0].message, /Nothing was spent/)
  }
  assert.equal(asked.length, 0)
  assert.equal(paidOffer([{ ...HAIKU, pricing: { prompt: '0.00001', completion: '0.00005' } }]), null)
  assert.ok(paidOffer(LIST).most <= PAID_MOST)
})

test('the longest paid request stays within the estimate', async () => {
  const { fetchImpl, asked } = openRouter(() => says('x'))
  const messages = Array.from({ length: 15 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: 'word '.repeat(3900), online: true }))
  const step = { calls: [{ id: 'a', name: 'get_news', args: '{}' }], results: ['n'.repeat(20_000)] }
  await post({ messages, steps: [step, step, step], paid: { tap: 'c', model: HAIKU.id, most: 1 } }, { fetchImpl })
  assert.equal(asked.length, 1)
  assert.ok(asked[0].messages.reduce((n, m) => n + m.content.length, 0) <= 60_000)
})

test('only models listed as free with every price zero, able to use tools and write', () => {
  const ids = freeModels([
    model('a/cheap', { pricing: { prompt: '0', completion: '0' } }), // zero price but not a :free ID
    model('a/trick:free', { pricing: { prompt: '0', completion: '0.000001' } }),
    model('a/request-fee:free', { pricing: { prompt: '0', completion: '0', request: '0.01' } }),
    model('a/no-tools:free', { supported_parameters: ['max_tokens'] }),
    model('a/tools-only:free', { supported_parameters: ['tools'] }),
    model('~a/alias:free'), model('b/new:free', { created: 9 }), model('b/old:free'), model(GEMMA), model(GLM),
  ]).map((m) => m.id)
  assert.deepEqual(ids, [GLM, GEMMA, 'b/new:free', 'b/old:free'])
})

test('a model that may learn from chats: general questions only, labelled, without the tools that show his shares', async () => {
  const onlyOpen = (b) => (b.provider.data_collection === 'deny' ? nobody() : says('Prices rising.'))
  const g = openRouter(onlyOpen)
  const general = await post(ask(GENERAL), { fetchImpl: g.fetchImpl })
  assert.equal(general.events[0].label, 'glm-5.3, free, may learn from chats, via OpenRouter')
  assert.deepEqual(g.asked.map((a) => a.provider.data_collection), ['deny', 'deny', 'allow'], 'private ones first')
  for (const a of g.asked) assert.deepEqual(a.tools.map((t) => t.function.name), GENERAL_TOOLS)

  const step = (name) => ({ steps: [{ calls: [{ id: 'a', name, args: '{}' }], results: ['x'] }] })
  const about = [
    ask(PRIVATE), ask('What is on today?'), ask('How is Apple doing?'), ask('AAPL news'), ask('what reminders are due'),
    ask(GENERAL, step('get_portfolio')), ask(GENERAL, step('get_research')), ask(GENERAL, { private: true }), ask(GENERAL, { about: 'long-term investor' }),
    { messages: [{ role: 'user', text: PRIVATE }, { role: 'assistant', text: 'ok', online: true }, { role: 'user', text: GENERAL }], steps: [] },
    { messages: [{ role: 'user', text: GENERAL }, { role: 'assistant', text: 'from the Mac' }, { role: 'user', text: GENERAL }], steps: [] },
  ]
  for (const body of about) {
    clearChatMemory()
    const p = openRouter(onlyOpen)
    const { events } = await post(body, { fetchImpl: p.fetchImpl })
    assert.ok(p.asked.length > 0 && p.asked.every((a) => a.provider.data_collection === 'deny'), JSON.stringify(body))
    assert.equal(events.at(-1).why, 'private')
    assert.match(events.at(-1).message, /No free private model could answer/)
    assert.ok(events.at(-1).offer)
  }
})

test('amounts he typed, and those in answers from the Mac, are taken out before sending', async () => {
  const { fetchImpl, raw } = openRouter(() => says('ok'))
  await post({
    messages: [
      { role: 'user', text: 'I own 7331 AAPL shares, bought at $123.45' },
      { role: 'assistant', text: 'They are worth A$912,345.67, up +12.5% since 2025.' },
      { role: 'user', text: 'I own twelve AAPL and fifty Tesla, a dozen NVDA, forty-two CBA, and I hold nineteen of BHP' },
      { role: 'assistant', text: 'You hold seventeen NAB.' },
      { role: 'user', text: 'and if I put in five thousand dollars more, or 8k?' },
    ],
    steps: [{ calls: [{ id: 'a', name: 'get_portfolio', args: '{}' }], results: ['- AAPL: 200 USD, weight 61.2%, value A$912,345, 7331 shares'] }],
  }, { fetchImpl })
  for (const secret of ['7331', '123.45', '912', '345', 'five thousand', '8k', 'twelve', 'fifty', 'dozen', 'forty', 'nineteen', 'seventeen']) assert.ok(!raw[0].includes(secret), secret)
  for (const fine of ['+12.5%', '200 USD', '61.2%', 'AAPL']) assert.ok(raw[0].includes(fine), fine)
})

test('hideAmounts: amounts and counts go, percentages, dates and names stay', () => {
  for (const t of ['7331', '7,331 shares', '7 331 shares', 'A$5k', 'US$ 3.4bn', '1.2m', '5000 AUD', 'AUD5000', 'own 5 NVDA', 'NVDA7331', 'x7331', 'maybe 2010', 'I put in 2020', 'worth seven hundred thousand', 'Fifty shares', '७३३१', '７３３１']) {
    const out = hideAmounts(t)
    assert.ok(out.includes(HIDDEN) && !/\d|\p{Nd}|hundred|Fifty/u.test(out), `${t} → ${out}`)
  }
  for (const t of ['+5.2% and 5 percent', 'S&P 500 and ASX 200 in 2025', 'Q3 results, 10-K', '52-week high, 3 months', 'P/E of 30', '9:30am on 25 Dec', '1. first\n2. second', 'Q3 2025 results']) assert.equal(hideAmounts(t), t)
  // counts written as words, beside a ticker or a name in any case, or after own / hold / bought / sold
  const spelled = /\b(?:one|two|three|five|seven|twelve|twenty|forty|fifty|dozen|couple|hundreds?|thousand)\b|\d/i
  for (const [t, name] of [
    ['I own twelve AAPL and fifty Tesla', 'Tesla'], ['I own a dozen NVDA', 'NVDA'], ['I hold twelve of BHP', 'BHP'], ['I own forty-two CBA', 'CBA'], ['fortytwo cba', 'cba'],
    ['a couple of dozen Tesla', 'Tesla'], ['2 dozen aapl', 'aapl'], ['Twelve apple', 'apple'], ['I’ve only one CBA', 'CBA'], ['I have a couple of BHP', 'BHP'], ['one nvda is all I own', 'nvda'],
    ['seven three three one AAPL', 'AAPL'], ['hundreds of BHP', 'BHP'], ['twelve point five shares', 'shares'], ['sold my last twenty nvda', 'nvda'], ['the last 20 nvda I sold', 'nvda'], ['bought the first 20 nvda', 'nvda'], ['three AAPL', 'AAPL'],
  ]) {
    const out = hideAmounts(t)
    assert.ok(out.includes(HIDDEN) && out.includes(name) && !spelled.test(out), t + ' → ' + out)
  }
  for (const t of ['over the next twelve months', 'top five banks', 'the big four banks', 'which one should I buy?', 'one of the best', 'twelve percent', 'a three-year low', 'I sold half of my AAPL', 'I bought in Q3 2025']) assert.equal(hideAmounts(t), t)
  assert.equal(hideAmounts(hideAmounts('I own 7331')), hideAmounts('I own 7331'))
  assert.equal(cleanTool('get_company_figures', 'Market cap: US$3.4T'), 'Market cap: US$3.4T') // public figures stay
})

test('isGeneral: unsure means private', () => {
  for (const q of ['What is a P/E ratio?', 'latest news in India', 'Why did oil prices rise this week?', 'How did the US market do today?', 'Tell me about the RBA', 'What happened to inflation in 2025?']) assert.ok(isGeneral([q]), q)
  for (const q of ['', 'my shares', 'How is google doing?', 'BHP', 'What is on today?', 'What should I do?', 'how are our bonds', 'Is $500 a lot?', 'add milk', 'what is the news about us', 'and why?']) assert.ok(!isGeneral([q]), q)
  assert.ok(isGeneral(['What is inflation?', 'and why?']))
  assert.ok(!isGeneral(['What is inflation?', 'what is on today']))
  assert.ok(!isGeneral([]))
})
