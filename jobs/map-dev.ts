// Mac dev server only: run the map job with in-memory storage and hand back the layers, so the
// map works on `npm run dev` before the first scheduled run. Never writes to jarvis-data.
import { runMap } from './map'
import type { DataClient } from '../mcp/src/github'

export async function buildMapInMemory(): Promise<{ layers: Record<string, unknown[]>; meta: unknown }> {
  const files = new Map<string, string>()
  const mem = {
    async readJson<T>(path: string) {
      const t = files.get(path)
      return { data: t ? (JSON.parse(t) as T) : null, sha: t ? 'mem' : null }
    },
    async writeText(path: string, text: string) {
      files.set(path, text)
    },
  } as unknown as DataClient
  const meta = await runMap(mem, { log: () => {}, backfillDays: 1 }) // 1 day of GDELT, not 14, so dev starts fast
  const layers: Record<string, unknown[]> = {}
  for (const [k, v] of files) {
    const m = /^map\/layers\/([a-z]+)\.geojson$/.exec(k)
    if (m) layers[m[1]] = JSON.parse(v).features
  }
  return { layers, meta }
}
