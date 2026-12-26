import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { handleApi } from '../api/_lib/router.js'
import { collect } from './src/news/collect'
import type { Outlet } from './src/news/core'
import seedOutlets from '../jobs/news-outlets.json'
import { RESEARCH } from './src/finance/research'
import type { WherePlace } from './src/news/where'
import wherePlaces from '../jobs/where-places.json'
import manifestBase from './manifest.json'
import { appNameOf, editionOf, featuresOf } from './src/editionCore'

/** The home-screen manifest, in dev and in the build. Every phone shows "Dashboard" under the icon (manifest.json), Sahaj's too. */
function appManifest(): Plugin {
  const body = JSON.stringify(manifestBase, null, 2)
  return {
    name: 'app-manifest',
    configureServer(server) {
      server.middlewares.use('/manifest.webmanifest', (_req, res) => {
        res.setHeader('Content-Type', 'application/manifest+json')
        res.end(body)
      })
    },
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: body })
    },
  }
}

/**
 * The friend's build never contains the view (00-core B1.1): with `view` off in editionCore.ts, the folder
 * src/finance/view/ is swapped for empty parts, so not even its text is in his files.
 */
function ownCopyOnly(on: boolean): Plugin {
  return {
    name: 'own-copy-only',
    enforce: 'pre',
    load(id) {
      if (!on && /\/src\/finance\/view\/index\.tsx(\?|$)/.test(id)) return 'export const StockEnd = () => null\nexport const LimitsEditor = () => null\nexport const CountryLimits = () => null\nexport const useInvestors = () => ({ file: null, error: "the big investors list is not part of this app", loading: false })\n'
    },
  }
}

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

/** On the Mac only: /api/map/dev builds the map layers live (same job code, in-memory, never saved). */
function devMap(): Plugin {
  let cache: { at: number; body: string } | null = null
  let building: Promise<string> | null = null
  const build = async () => {
    const mod = 'node:child_process'
    const { execFileSync } = (await import(/* @vite-ignore */ mod)) as { execFileSync(cmd: string, args: string[], o: { cwd: string }): unknown }
    const root = new URL('..', import.meta.url).pathname
    execFileSync(`${root}mcp/node_modules/.bin/esbuild`, ['jobs/map-dev.ts', '--bundle', '--platform=node', '--format=esm', '--outfile=.jobs/map-dev.mjs', '--log-level=warning'], { cwd: root })
    const { buildMapInMemory } = (await import(/* @vite-ignore */ `${root}.jobs/map-dev.mjs?t=${Date.now()}`)) as { buildMapInMemory(): Promise<unknown> }
    return JSON.stringify(await buildMapInMemory())
  }
  return {
    name: 'jarvis-dev-map',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/map/dev', async (_req, res) => {
        try {
          if (!cache || Date.now() - cache.at > 30 * 60_000) {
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

/** On the Mac only: /api/news builds stories live from the feeds (same code as the hourly job). */
function liveNews(): Plugin {
  let cache: { at: number; body: string } | null = null
  let building: Promise<string> | null = null
  const build = async () => {
    const outlets = seedOutlets as Outlet[]
    const watch = RESEARCH.filter((r) => r.ticker).map((r) => ({ ticker: r.ticker!, name: r.name }))
    const c = await collect({ outlets, watch, held: [], places: wherePlaces.places as WherePlace[] })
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

/** On the Mac, /api/* runs the same proxy code the live site runs as the Vercel function api/price.js. */
function priceProxy(): Plugin {
  return {
    name: 'jarvis-price-proxy',
    configureServer(server) {
      server.middlewares.use('/api', async (req, res) => {
        const url = (req as unknown as { url?: string }).url ?? ''
        try {
          const r: Response = await handleApi(new Request(`http://localhost/api${url}`))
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

export default defineConfig(({ mode }) => {
  // VITE_EDITION comes from the Vercel project's environment variables (or a local .env file)
  const edition = editionOf(loadEnv(mode, new URL('.', import.meta.url).pathname, 'VITE_').VITE_EDITION)
  const name = appNameOf(edition)
  return {
    plugins: [ownCopyOnly(featuresOf(edition).view), react(), tailwindcss(), appManifest(), devSeed(), liveNews(), devMap(), priceProxy()],
    // index.html uses %VITE_APP_NAME% for the tab title
    // edition.ts reads __APP_EDITION__ (Jarvis or Dashboard)
    define: { 'import.meta.env.VITE_APP_NAME': JSON.stringify(name), __APP_EDITION__: JSON.stringify(edition) },
    server: { port: 5173 },
  }
})
