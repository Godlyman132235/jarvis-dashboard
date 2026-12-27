// Self-check (mcp-builder): start the built server over stdio like Roamies does, list tools,
// check annotations, and call tools. LIVE=1 also reads the real jarvis-data (token from env).
import { strict as assert } from 'node:assert'
import { Client } from '@modelcontextprotocol/client'
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio'

const env = { ...getDefaultEnvironment() }
if (process.env.JARVIS_GITHUB_TOKEN) env.JARVIS_GITHUB_TOKEN = process.env.JARVIS_GITHUB_TOKEN
const client = new Client({ name: 'smoke', version: '1.0.0' })
await client.connect(new StdioClientTransport({ command: 'node', args: [new URL('../dist/index.js', import.meta.url).pathname], env }))

const { tools } = await client.listTools()
const names = tools.map((t) => t.name).sort()
assert.deepEqual(names, ['add_block', 'add_card', 'add_habit', 'add_lot', 'add_todo', 'add_widget', 'complete_request', 'complete_todo', 'delete_block', 'delete_habit', 'delete_todo', 'find_free_time', 'get_company_figures', 'get_hotspots', 'get_map_events', 'get_news', 'get_portfolio', 'get_quote', 'get_research', 'get_snapshot', 'get_stats', 'get_trades', 'get_what_ifs', 'list_blocks', 'list_requests', 'list_todos', 'list_widgets', 'move_block', 'remove_widget', 'snooze_alerts', 'tick_habit', 'undo_widget_change', 'update_todo', 'update_widget', 'watch_ticker'])
const ro = tools.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name).sort()
assert.deepEqual(ro, ['find_free_time', 'get_company_figures', 'get_hotspots', 'get_map_events', 'get_news', 'get_portfolio', 'get_quote', 'get_research', 'get_snapshot', 'get_stats', 'get_trades', 'get_what_ifs', 'list_blocks', 'list_requests', 'list_todos', 'list_widgets'], 'only the readers are read-only')
const risky = /(?:^|_)(send|delete|remove|destroy|erase|wipe|drop|purge|truncate|pay|purchase|buy|charge|transfer|withdraw|refund|publish|post|tweet|reply|forward|invite|share|cancel|revoke|unsubscribe|deploy|kill|terminate)(?:_|$)/
assert.deepEqual(names.filter((n) => risky.test(n)), ['delete_block', 'delete_habit', 'delete_todo', 'remove_widget'], 'only the deleters trip Roamies "always ask" list (on purpose)')
assert.deepEqual(tools.filter((t) => t.annotations?.destructiveHint).map((t) => t.name).sort(), ['delete_block', 'delete_habit', 'delete_todo', 'remove_widget'])
console.error(`✓ ${tools.length} tools, read-only: ${ro.join(', ')}`)

// the five chat reading tools answer through MCP; with no data to read they say NO DATA
if (!process.env.LIVE) {
  for (const [name, args] of [['get_news', {}], ['get_company_figures', { ticker: 'not a ticker' }], ['get_research', {}], ['get_trades', {}], ['get_portfolio', {}]]) {
    const r = await client.callTool({ name, arguments: args })
    assert.match(r.content[0].text, /\[NO DATA: /, name)
  }
  console.error('✓ five reading tools answer NO DATA')
}

// bad input comes back as a readable tool error
const bad = await client.callTool({ name: 'add_todo', arguments: { title: '' } })
assert.equal(bad.isError, true)
console.error('✓ empty title refused')

if (process.env.LIVE) {
  const snap = await client.callTool({ name: 'get_snapshot', arguments: {} })
  assert.ok(!snap.isError, JSON.stringify(snap.content))
  console.error('✓ live get_snapshot:\n' + snap.content[0].text)
  const list = await client.callTool({ name: 'list_requests', arguments: {} })
  assert.ok(!list.isError, JSON.stringify(list.content))
  console.error('✓ live list_requests: ' + list.content[0].text.split('\n')[0])
} else {
  const r = await client.callTool({ name: 'list_todos', arguments: {} })
  console.error('✓ without a token: ' + r.content[0].text.slice(0, 80) + '…')
}
await client.close()
console.error('Smoke test passed')
