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
