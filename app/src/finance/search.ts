// Finance command bar search: matches what you type against names you already know (holdings,
// watchlist, top-20) so results show instantly, even with a typo. Plain code, no model.
// The proxy's /api/search (Yahoo) adds everything else; mergeResults puts both together.

export interface Hit {
  symbol: string
  name: string | null
  exchange?: string | null
}

/** Edit distance counting a swapped pair of letters as one change ("nvidea" -> "nvidia" = 1). */
export function distance(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1)
    }
  }
  return d[a.length][b.length]
}

const words = (s: string) => s.split(/[^a-z0-9]+/).filter(Boolean)
const close = (a: string, b: string) => a.length >= 3 && distance(a, b) <= (a.length <= 5 ? 1 : 2)

/** 100 exact ticker, 80 ticker prefix, 60 name word prefix, 40 inside the name, 20 close spelling, 0 no match. */
function score(q: string, qw: string[], it: Hit): number {
  const sym = it.symbol.toLowerCase()
  const bare = sym.replace(/^\^|\.ax$/, '') // BHP.AX is found by "bhp"
  if (sym === q || bare === q) return 100
  if (sym.startsWith(q) || bare.startsWith(q)) return 80
  const name = (it.name ?? '').toLowerCase()
  const nw = words(name)
  if (name.startsWith(q) || nw.some((w) => w.startsWith(q))) return 60
  if (name.includes(q)) return 40
  if (!nw.length) return 0
  if (close(q, name) || qw.every((a) => nw.some((w) => w.startsWith(a) || close(a, w)))) return 20
  return 0
}

/** Best matches for `query` among `items`, best first (ties keep the order given). */
export function localMatches(query: string, items: Hit[], max = 6): Hit[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const qw = words(q)
  const one = new Map<string, Hit>() // a symbol once; the copy that has a name wins
  for (const it of items) {
    const k = it.symbol.toUpperCase()
    const old = one.get(k)
    if (!old || (!old.name && it.name)) one.set(k, it)
  }
  return [...one.values()]
    .map((it) => ({ it, s: score(q, qw, it) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, max)
    .map((x) => x.it)
}

/** Local matches first, then the ones only the search service found; a symbol once. */
export function mergeResults(local: Hit[], remote: Hit[]): Hit[] {
  const seen = new Set<string>()
  return [...local, ...remote].filter((r) => {
    const k = r.symbol.toUpperCase()
    return seen.has(k) ? false : (seen.add(k), true)
  })
}
