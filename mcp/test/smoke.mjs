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
assert.deepEqual(names, ['add_card', 'add_habit', 'add_todo', 'complete_request', 'complete_todo', 'get_snapshot', 'list_requests', 'list_todos', 'tick_habit', 'update_todo'])
const ro = tools.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name).sort()
assert.deepEqual(ro, ['get_snapshot', 'list_requests', 'list_todos'], 'only the three readers are read-only')
const risky = /(?:^|_)(send|delete|remove|destroy|erase|wipe|drop|purge|truncate|pay|purchase|buy|charge|transfer|withdraw|refund|publish|post|tweet|reply|forward|invite|share|cancel|revoke|unsubscribe|deploy|kill|terminate)(?:_|$)/
assert.ok(!names.some((n) => risky.test(n)), 'no tool name trips Roamies "always ask" list')
assert.ok(tools.every((t) => !t.annotations?.destructiveHint), 'nothing marked destructive')
console.error(`✓ ${tools.length} tools, read-only: ${ro.join(', ')}`)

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
