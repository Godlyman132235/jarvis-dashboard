import type { Story } from './core'

/**
 * The China tab covers China broadly, from the Western point of view (Sahaj, 18 Dec 2026): Taiwan and the
 * strait matter, but as one topic among many (the economy, the army, the Party, tech, Hong Kong, foreign ties).
 * So the tab takes the best story of each topic in turn instead of letting one busy topic fill it.
 */
export type ChinaTopic = 'economy' | 'military' | 'politics' | 'tech' | 'ties' | 'hongkong' | 'taiwan' | 'society'

// checked in this order: the first match decides
const TOPICS: [ChinaTopic, RegExp][] = [
  ['taiwan', /\b(taiwan|taiwanese|taipei|lai ching-te|cross-strait|taiwan strait)\b/i],
  ['hongkong', /\b(hong kong|hongkong|jimmy lai|macau)\b/i],
  ['military', /\b(pla|people'?s liberation army|military|army|navy|air force|warship|warships|aircraft carrier|drill|drills|missile|missiles|nuclear|defence|defense|troops|south china sea|spy|espionage)\b/i],
  ['tech', /\b(huawei|chip|chips|semiconductor|semiconductors|ai|artificial intelligence|deepseek|byd|ev|evs|electric vehicle|xiaomi|tencent|alibaba|baidu|tiktok|bytedance|robot|robots|space|satellite|rare earth|rare earths)\b/i],
  ['economy', /\b(economy|economic|gdp|growth|yuan|renminbi|pboc|central bank|exports|imports|trade|tariff|tariffs|property|housing|evergrande|deflation|inflation|factory|factories|stocks|shares|markets?|investment|investors|debt|stimulus|consumer|jobs)\b/i],
  ['ties', /\b(u\.s\.|united states|america|american|trump|australia|india|japan|europe|eu|russia|putin|diplomat|diplomatic|summit|talks|visit|sanction|sanctions|relations|ties|embassy|ambassador)\b/i],
  ['politics', /\b(xi jinping|president xi|xi's|party|ccp|communist|politburo|plenum|official|officials|corruption|purge|purged|premier|li qiang|wang yi|congress|dissident|dissidents|tibet|xinjiang|uyghur|uyghurs|human rights|censorship)\b/i],
]

export function chinaTopic(s: Pick<Story, 'title' | 'articles'>): ChinaTopic {
  const text = [s.title, ...s.articles.map((a) => a.headline)].join(' · ')
  for (const [t, re] of TOPICS) if (re.test(text)) return t
  return 'society'
}

/**
 * Best story of each topic in turn (topics ordered by their best story), each topic keeping its own order.
 * `stateOnly` marks stories covered only by state media: they come after every story a Western or Hong Kong
 * outlet covered, so the tab leads with the Western view.
 */
export function mixChina<T extends Pick<Story, 'title' | 'articles'>>(stories: T[], stateOnly: (s: T) => boolean = () => false): T[] {
  const rest = stories.filter((s) => stateOnly(s))
  if (rest.length) return [...mixChina(stories.filter((s) => !stateOnly(s))), ...mixChina(rest)]
  const groups = new Map<ChinaTopic, T[]>()
  for (const s of stories) {
    const t = chinaTopic(s)
    groups.set(t, [...(groups.get(t) ?? []), s])
  }
  const lists = [...groups.values()] // Map keeps first-seen order: the topic of the best story comes first
  const out: T[] = []
  for (let i = 0; out.length < stories.length; i++) for (const l of lists) if (l[i]) out.push(l[i])
  return out
}
