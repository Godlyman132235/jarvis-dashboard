// "Word check": a free, plain-code market-tone read of ONE news article.
//
// What it is: a crude count of clear market words in the headline (and description, if there is
// one). Each word or phrase comes from two short hand-written lists, BULLISH and BEARISH, and
// only words whose market direction is clear in finance headlines are listed. It does not
// understand sentences, sarcasm or who the news is good for. The app shows it to Sahaj as
// "word check", never as a model's opinion.
//
// Priority: when Claude's read of the article or Alpha Vantage's sentiment is present, those win
// and this is not shown. It is the fallback for articles that have neither.
//
// How it counts:
//  - Case-insensitive. Curly quotes become straight ones, hyphens become spaces, so "sell-off",
//    "SELL-OFF" and "sell off" are the same thing (the list also holds "selloff" as its own
//    spelling). Text is split into words on anything that is not a letter (apostrophes inside a
//    word stay, so "didn't" is one word).
//  - Inflections are listed one by one (surge, surges, surged, surging). No stemming.
//  - Phrases are matched first, longest first, and their words are not counted again. So
//    "profit warning" is one bearish hit, "beats estimates" is one bullish hit, "eases fears" is
//    bullish and its "fears" is not also counted as bearish.
//  - Negation: if not / no / never / without / anything ending in n't / "fail(s/ed/ing) to"
//    appears within the 3 words before a hit, in the same clause, the hit flips side and is
//    reported as "not <word>" ("did not fall" is bullish "not fall"). A clause ends at , ; : . ! ?
//    ( ) or an en/em dash, so "No deal, stocks plunge" is still bearish. Negation never reaches
//    from the headline into the description.
//  - Weights: headline hit = 2, description hit = 1. U = weighted bullish, D = weighted bearish.
//    score = (U - D) / (U + D + 2), rounded to 2 decimals, 0 when nothing matched. One headline
//    word is therefore +-0.5, and the score can never reach +-1.
//
// Borderline choices (kept OUT because the direction depends on the story):
//  - high, low, cut(s), rate(s), tariff(s), volatile, volatility, shift, change, profit on its own,
//    gain/loss words that can mean either: "loss"/"losses" alone (a narrowing loss is good news,
//    "erase losses" is good), "default"/"defaults" alone (Google's "default search engine"),
//    "halt"/"halts"/"halted" alone ("Fed halts rate hikes" is bullish), "warning" alone (weather,
//    tsunami), "fear" alone (Fear and Greed index), "tops" alone (top-ten lists), "wins" alone
//    (sport), "slam", "hit", "spike", "cool", "ease", "raises", "approval" (approval ratings).
//  - Phrases stand in for the risky bare words: "trading halt(ed)", "defaulted",
//    "defaults on", "debt default", "job cuts", "rating cut", "cuts guidance",
//    "raises guidance", "profit warning", "week/year low", "record low".
//  - Kept in, with a known weak spot: fall/falls/fell and rise/rises/rose (they mirror each other;
//    "inflation falls", "yields fall" and "unemployment rises" read the opposite way for stocks),
//    drop/drops/dropped ("drops a new album"; the phrases "drops probe" and "drops lawsuit" are
//    listed as bullish), jump/jumps ("inflation jumps"), climb/climbs, beat/beats (sport, and the
//    Beats brand), miss/misses/missed ("Miss Universe"), slide/slides ("slides" as in a deck),
//    sink/sank, crash (a plane crash is not a market crash), probe/probes (space probes),
//    recall/recalls/recalled ("Powell recalled"), warns/warned ("SEC warns investors"), layoffs
//    (the shares sometimes rise), lawsuit ("court dismisses lawsuit" still scores bearish),
//    "record low"/"record high" ("record low unemployment" is good news), "sell off" ("to sell off
//    a unit" is neutral).
//  - Adjacent words only: "raises full-year guidance" is not matched by "raises guidance".

export interface WordScore {
  score: number
  up: string[]
  down: string[]
}

type Side = 'up' | 'down'

const HEADLINE_WEIGHT = 2
const DESCRIPTION_WEIGHT = 1

/** Words and phrases that are clearly good for the market. Lower-case, hyphens allowed. */
export const BULLISH: readonly string[] = [
  // moves up
  'surge', 'surges', 'surged', 'surging',
  'soar', 'soars', 'soared', 'soaring',
  'skyrocket', 'skyrockets', 'skyrocketed',
  'jump', 'jumps', 'jumped',
  'rally', 'rallies', 'rallied', 'rallying',
  'rebound', 'rebounds', 'rebounded',
  'climb', 'climbs', 'climbed',
  'gain', 'gains', 'gained',
  'rises', 'rose', // bare 'rise' left out: mostly a noun ("the rise of AI")
  // economy news where the usual direction flips (phrases beat the single words)
  'inflation falls', 'inflation fell', 'inflation eases', 'inflation eased', 'inflation cools', 'inflation cooled',
  'unemployment falls', 'unemployment fell',
  // beats, upgrades, good news
  'beat', 'beats',
  'upgrade', 'upgrades', 'upgraded',
  'outperform', 'outperforms', 'outperformed',
  'boom', 'booming',
  'buyback', 'buybacks',
  'breakthrough',
  'bullish',
  // phrases (matched before the single words above)
  'record high', 'record highs', 'all-time high', 'all-time highs',
  'week high', 'week highs', 'year high', 'year highs',
  'record profit', 'record profits', 'record revenue', 'record earnings',
  'beats estimates', 'beats expectations', 'beats forecasts',
  'tops estimates', 'tops expectations', 'tops forecasts',
  'topped estimates', 'topped expectations', 'topped forecasts',
  'better than expected', 'stronger than expected',
  'raises guidance', 'raised guidance', 'raises forecast', 'raised forecast',
  'raises outlook', 'raised outlook', 'lifts guidance', 'lifts outlook',
  'strong demand', 'strong earnings', 'strong results', 'strong sales',
  // phrases that flip a bearish word
  'fears ease', 'fears eased', 'ease fears', 'eases fears', 'eased fears', 'allays fears', 'calms fears',
  'drops probe', 'drops lawsuit',
]

/** Words and phrases that are clearly bad for the market. Lower-case, hyphens allowed. */
export const BEARISH: readonly string[] = [
  // moves down
  'plunge', 'plunges', 'plunged', 'plunging',
  'plummet', 'plummets', 'plummeted',
  'tumble', 'tumbles', 'tumbled',
  'sink', 'sinks', 'sank',
  'slump', 'slumps', 'slumped', 'slumping',
  'slide', 'slides', 'slid',
  'falls', 'fell', // bare 'fall' left out: mostly a noun ("The Fall Guy", "fall season")
  'unemployment rises', 'unemployment rose', 'unemployment jumps', 'unemployment jumped',
  'inflation rises', 'inflation rose', 'inflation jumps', 'inflation surges', 'inflation surged',
  'drop', 'drops', 'dropped',
  'crash', 'crashes', 'crashed',
  'selloff', 'selloffs', 'sell-off', 'sell-offs',
  // misses, downgrades, bad news
  'downgrade', 'downgrades', 'downgraded',
  'miss', 'misses', 'missed',
  'lawsuit', 'lawsuits',
  'probe', 'probes',
  'investigation', 'investigations',
  'fraud',
  'recession',
  'layoff', 'layoffs',
  'bankruptcy', 'bankrupt',
  'warns', 'warned',
  'fears',
  'scandal',
  'recall', 'recalls', 'recalled',
  'bearish',
  'slowdown', 'downturn', 'turmoil', 'meltdown',
  // phrases (matched before the single words above)
  'profit warning', 'profit warnings',
  'weak demand', 'weak earnings', 'weak sales',
  'misses estimates',
  'cuts guidance', 'cut guidance', 'guidance cut', 'cuts forecast', 'rating cut',
  'below expectations', 'worse than expected', 'weaker than expected',
  'record low', 'record lows', 'week low', 'week lows', 'year low', 'year lows',
  'job cuts', 'lays off', 'laid off',
  'chapter 11',
  'trading halt', 'trading halted',
  'defaulted', 'defaults on', 'debt default',
]

// ---------- text to words ----------

/** Lower-case, straight quotes, hyphens as spaces. */
function normalise(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’‛ʼ′`´]/g, "'")
    .replace(/[‐‑‒−-]/g, ' ')
}

/** Words per clause. A clause ends at , ; : . ! ? ( ) | newline or an en/em dash. */
function clausesOf(text: string): string[][] {
  return normalise(text)
    .split(/[,;:.!?()|\n\r–—…]+/)
    .map((part) => part.match(/\p{L}+(?:'\p{L}+)*/gu) ?? [])
    .filter((words) => words.length > 0)
}

interface Entry {
  label: string
  side: Side
  words: string[]
}

/** First word -> entries starting with it, longest phrase first. */
const INDEX: Map<string, Entry[]> = (() => {
  const index = new Map<string, Entry[]>()
  const add = (label: string, side: Side) => {
    const words = clausesOf(label)[0] ?? []
    if (words.length === 0) return
    const list = index.get(words[0]) ?? []
    list.push({ label, side, words })
    index.set(words[0], list)
  }
  for (const label of BULLISH) add(label, 'up')
  for (const label of BEARISH) add(label, 'down')
  for (const list of index.values()) list.sort((a, b) => b.words.length - a.words.length)
  return index
})()

const NEGATORS = new Set(['not', 'no', 'never', 'without'])
const FAIL_WORDS = new Set(['fail', 'fails', 'failed', 'failing'])

function isNegator(words: string[], i: number): boolean {
  const w = words[i]
  if (NEGATORS.has(w) || w.endsWith("n't")) return true
  return FAIL_WORDS.has(w) && words[i + 1] === 'to'
}

interface Hit {
  label: string
  side: Side
}

/** Every listed word or phrase in one piece of text, phrases first, negation applied. */
function hitsIn(text: string): Hit[] {
  const hits: Hit[] = []
  for (const words of clausesOf(text)) {
    let i = 0
    while (i < words.length) {
      const entry = INDEX.get(words[i])?.find((e) => e.words.every((w, k) => words[i + k] === w))
      if (!entry) {
        i += 1
        continue
      }
      let negated = false
      for (let j = Math.max(0, i - 3); j < i; j += 1) {
        if (isNegator(words, j)) {
          negated = true
          break
        }
      }
      hits.push(
        negated
          ? { label: `not ${entry.label}`, side: entry.side === 'up' ? 'down' : 'up' }
          : { label: entry.label, side: entry.side },
      )
      i += entry.words.length
    }
  }
  return hits
}

function text(x: string | null | undefined): string {
  return typeof x === 'string' ? x : ''
}

export function wordScore(headline: string, description?: string | null): WordScore {
  const up: string[] = []
  const down: string[] = []
  let u = 0
  let d = 0
  const tally = (hits: Hit[], weight: number) => {
    for (const hit of hits) {
      if (hit.side === 'up') {
        u += weight
        if (!up.includes(hit.label)) up.push(hit.label)
      } else {
        d += weight
        if (!down.includes(hit.label)) down.push(hit.label)
      }
    }
  }
  tally(hitsIn(text(headline)), HEADLINE_WEIGHT)
  tally(hitsIn(text(description)), DESCRIPTION_WEIGHT)
  if (u + d === 0) return { score: 0, up, down }
  const raw = (u - d) / (u + d + 2)
  const score = (Math.sign(raw) * Math.round(Math.abs(raw) * 100)) / 100
  return { score: score === 0 ? 0 : score, up, down }
}
