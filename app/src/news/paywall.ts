// Sahaj reads only free news: outlets and pages behind a paywall (hard, metered, or a paid-only
// article on a mostly-free site) are left out everywhere: the news job does not fetch them, stories
// drop their articles, and the daily summary task may not read or cite them (jobs/check-summaries.mjs
// reads the same list). The list and the evidence for each entry live in paywalled.json.
import list from './paywalled.json'

export interface PaywallList {
  checked: string
  note?: string
  /** whole sites: every page counts as paywalled */
  domains: { domain: string; status: 'hard' | 'metered' | 'mixed'; evidence: string }[]
  /** mostly free sites whose paid-only pages can be told apart by the address */
  premiumPaths: { domain: string; path: string; evidence: string }[]
}

export const PAYWALL = list as PaywallList

const onSite = (host: string, domain: string) => host === domain || host.endsWith(`.${domain}`)

/** True when the page needs a paid subscription to read (or the address is not a web page). */
export function isPaywalled(url: string, l: PaywallList = PAYWALL): boolean {
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return true
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return true
  const host = u.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '')
  if (l.domains.some((d) => onSite(host, d.domain))) return true
  return l.premiumPaths.some((p) => onSite(host, p.domain) && u.pathname.includes(p.path))
}

/** A paid article: its own address, or (Google News links carry the outlet, not its address) its outlet's site. */
export function isPaidArticle(a: { url: string; outlet: string }, outlets: Map<string, { url: string }>, l: PaywallList = PAYWALL): boolean {
  const o = outlets.get(a.outlet)
  return isPaywalled(a.url, l) || (!!o && isPaywalled(o.url, l))
}

/**
 * Free news only, everywhere in the app: each story keeps only its free articles, so paid outlets
 * never reach the far-left/far-right bar, the market-tone bar or the outlet count; a story with
 * nothing free left is dropped. Covers stories saved before the news job filtered paid outlets.
 */
export function freeStories<S extends { articles: { url: string; outlet: string }[] }>(stories: S[], outlets: Map<string, { url: string }>, l: PaywallList = PAYWALL): S[] {
  const out: S[] = []
  for (const s of stories) {
    const articles = s.articles.filter((a) => !isPaidArticle(a, outlets, l))
    if (!articles.length) continue
    out.push(articles.length === s.articles.length ? s : { ...s, articles })
  }
  return out
}
