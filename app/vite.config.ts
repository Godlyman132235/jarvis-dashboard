import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { handle } from '../worker/src/proxy.js'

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
  plugins: [react(), tailwindcss(), priceProxy()],
  server: { port: 5173 },
})
