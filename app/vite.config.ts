import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { handle } from '../worker/src/proxy.js'
import { collect } from './src/news/collect'
import type { Outlet } from './src/news/core'
import seedOutlets from '../jobs/news-outlets.json'
import { RESEARCH } from './src/finance/research'

/** On the Mac only: the one-off Todoist import file (personal data, never copied into a build). */
function devSeed(): Plugin {
  return {
    name: 'jarvis-dev-seed',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/seed/todoist-import.json', async (_req, res) => {
        try {
          const mod = 'node:fs/promises'
          const { readFile } = (await import(/* @vite-ignore */ mod)) as { readFile(p: URL, enc: string): Promise<string> }
          res.setHeader('Content-Type', 'application/json')
          res.end(await readFile(new URL('./seed/todoist-import.json', import.meta.url), 'utf8'))
        } catch {
          res.statusCode = 404
          res.end('{}')
        }
      })
    },
  }
}

/** On the Mac only: /api/news builds stories live from the feeds (same code as the hourly job). */
function liveNews(): Plugin {
  let cache: { at: number; body: string } | null = null
  let building: Promise<string> | null = null
  const build = async () => {
    const outlets = seedOutlets as Outlet[]
    const watch = RESEARCH.filter((r) => r.ticker).map((r) => ({ ticker: r.ticker!, name: r.name }))
    const c = await collect({ outlets, watch, held: [] })
    return JSON.stringify({ stories: c.stories, outlets, meta: { built: c.built, feeds: c.feeds, extraOutlets: c.extraOutlets, sentiment: 'none' } })
  }
  return {
    name: 'jarvis-live-news',
    configureServer(server) {
      server.middlewares.use('/api/news', async (_req, res) => {
        try {
          if (!cache || Date.now() - cache.at > 10 * 60_000) {
            building ??= build().finally(() => (building = null))
            cache = { at: Date.now(), body: await building }
          }
          res.setHeader('Content-Type', 'application/json')
          res.end(cache.body)
        } catch (e) {
          res.statusCode = 502
          res.end(JSON.stringify({ error: (e as Error).message }))
        }
      })
    },
  }
}

/** On the Mac, /api/* runs the same proxy code the live site runs as a Pages Function. */
function priceProxy(): Plugin {
  return {
    name: 'jarvis-price-proxy',
    configureServer(server) {
      server.middlewares.use('/api', async (req, res) => {
        const url = (req as unknown as { url?: string }).url ?? ''
        try {
          const r: Response = await handle(new Request(`http://localhost/api${url}`))
          res.statusCode = r.status
          r.headers.forEach((v, k) => res.setHeader(k, v))
          res.end(new Uint8Array(await r.arrayBuffer()) as unknown as string) // bytes, so ZIPs pass through intact
        } catch (e) {
          res.statusCode = 502
          res.end(JSON.stringify({ error: (e as Error).message }))
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), devSeed(), liveNews(), priceProxy()],
  server: { port: 5173 },
})
