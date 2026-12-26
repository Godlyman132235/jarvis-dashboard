// What the phone chat may send to an online AI (J05; Sahaj's choices of 25 Dec 2026). Plain code, no model:
//   1. His dollar amounts and share counts never go. hideAmounts() takes numbers out of what he typed and out of
//      answers written on the Mac; cleanTool() is a last check on what a reading tool says about his portfolio.
//      Percentages, dates, tickers and names may go. A number that could be an amount is treated as one.
//   2. isGeneral() decides whether a free model that may learn from chats is allowed at all. It says yes only when
//      every word is on the lists below, so a company, a ticker, "my", or any word it doesn't know means private.
// Used by the page (app/src/chat/phone.ts) and again by the server (chat.js), so neither relies on the other.

export const HIDDEN = '[amount left out]'

const SCALE = '(?:k|m|mil|mill|bn|b|tn|t|thousand|million|billion|trillion|grand|hundred|lakhs?|crores?)'
const NUMBER = new RegExp(`((?:\\b(?:A|US|AU|NZ|C|S|HK))?[$€£₹¥]\\s?)?(\\d(?:[\\d,.]*\\d)?(?:[ \\u00a0\\u202f']\\d{3}(?!\\d))*)(\\s?${SCALE}(?![a-z]))?`, 'gi')
// Numbers written as words. SOFT ones ("one", "a couple") are everyday words too, so on their own they count only beside a holding.
const SOFT = '(?:one|single|couple|pair|half|zero|oh)'
const HARD = '(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|fou?rty|fifty|sixty|seventy|eighty|ninety|dozens?|tens|hundreds?|thousands?|millions?|billions?|grand)'
const WORD = `(?:${HARD}|${SOFT})`
const DASH = '[-\\u2010-\\u2015]'
const SPELLED = new RegExp(`\\b${WORD}(?:(?:\\s*${DASH}\\s*|\\s+(?:(?:and|point|of)\\s+)?(?:an?\\s+)?|)${WORD})*\\b`, 'gi')
const ALL_SOFT = new RegExp(`^${SOFT}(?:\\s+${SOFT})*$`, 'i')
/** "I own", "bought", "I've got": anything counted in the same sentence is taken as his. */
const HELD = /\b(?:own|owns|owned|owning|have|had|having|hold|holds|holding|held|got|bought|buy|buying|sold|sell|selling|purchased?|acquired?|added|add|invest\w*|position)\b|['’]ve\b/i
const HELD_CLOSE = /(?:\b(?:own|owned|owning|have|had|hold|holding|held|got|bought|buy|buying|sold|sell|selling|purchased?|acquired?|added|add)|['’]ve)(?:\s+(?:an?|only|just|about|around|roughly|exactly|maybe|another|like|over|under|nearly|almost|got|my|the|up|to))*\s*$/i
const POINTER = /\b(?:which|this|that|the|no|any|every|each)\s$/i // "which one should I buy?"
const GROUP = /\b(?:big|magnificent|group of)\s$/i
const PERCENT = /^\s?(?:%|percent|per cent|percentage|pct\b|bps\b|basis points?)/i
const MONTHS = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
const DAY_OF = new RegExp(`^\\s${MONTHS}\\b`, 'i')
const TIME = /^(?:st|nd|rd|th)\b|^[\s-]?(?:am|pm|days?|weeks?|months?|years?|yrs?|yr|hours?|hrs?|minutes?|mins?|quarters?|decades?)\b|^:\d\d/i
const INDEX = /(?:s&p|asx|nasdaq|ftse|nikkei|dow|russell|cac|nifty|sensex|csi|stoxx)[\s-]?$/i
const RANKED = /\b(?:top|best|worst|first|last|next|biggest|largest|part|step|stage|option|number)\s$/i
const RATIO = /\b(?:p\/?e|peg|beta|ratio|yield|margin|rsi|multiple)\b(?:\s+(?:of|is|at|was|above|below|over|under|around|about))*\s$/i
const MONTH = new RegExp(`\\b${MONTHS}\\.?\\s$`, 'i')
const COUNTED = /^\s*(?:dollars?\b|bucks\b|x\b|×|\*|of\b|shares?\b|units?\b|stocks?\b|parcels?\b|lots?\b|[A-Z]{2,5}(?:\.AX)?\b)/
const YEAR_BEFORE = new RegExp(`\\b(?:in|since|during|by|until|before|after|year|fy|early|late|mid|q[1-4]|${MONTHS})[\\s-]?$`, 'i')
const PAID_IN = /\b(?:put|pay|paid|throw|threw|chip|add|send|sent|invest|got|transfer|deposit)\w*\b[^.\n]{0,30}\bin\s$/i
const YEAR_AFTER = /^\s(?:results?|outlook|election|earnings|budget|forecasts?|reports?|season)\b/i

/** Does the sentence around this spot talk about owning, buying or selling? */
const held = (before, after) => HELD.test(before.split(/[.!?;]\s|\n/).at(-1)) || HELD.test(after.split(/[.!?;]\s|\n/)[0])

/** Take out every number, in digits or in words, that could be an amount of money or a count of shares. Unsure = out. */
export function hideAmounts(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/(?![0-9])\p{Nd}[\p{Nd},.]*/gu, HIDDEN) // digits of other scripts
    .replace(SPELLED, (all, at, whole) => {
      const before = whole.slice(0, at)
      const after = whole.slice(at + all.length)
      if (PERCENT.test(after) || TIME.test(after)) return all
      if (/^half$/i.test(all) && !/^\s*(?:shares?|units?)\b/i.test(after)) return all // "sold half of it" is a proportion
      if (ALL_SOFT.test(all)) {
        const beside = HELD_CLOSE.test(before) || (COUNTED.test(after) && !/^\s*of\b/.test(after))
        return beside || (held(before, after) && !POINTER.test(before)) ? HIDDEN : all
      }
      if ((RANKED.test(before) || GROUP.test(before)) && !COUNTED.test(after) && !held(before, after)) return all
      return HIDDEN
    })
    .replace(NUMBER, (all, symbol, digits, scale, at, whole) => {
      if (symbol || scale) return PERCENT.test(whole.slice(at + all.length)) && !symbol ? all : HIDDEN
      const before = whole.slice(0, at)
      const after = whole.slice(at + all.length)
      const n = Number(digits)
      const his = held(before, after)
      if (PERCENT.test(after)) return all
      if (/\bQ$/.test(before) && n >= 1 && n <= 4) return all
      if (/[A-Z]$/.test(before) && !/[A-Za-z]{3}$/.test(before) && digits.length <= 3 && !his) return all // H200
      if (COUNTED.test(after)) return HIDDEN
      if (/^-[KQF]\b/.test(after)) return all // 10-K
      if (TIME.test(after) && digits.length <= 3) return all
      if (DAY_OF.test(after) && n <= 31) return all
      if (/\d:$/.test(before) && digits.length === 2) return all // 9:30
      if (MONTH.test(before) && n <= 31) return all
      if (/(?:^|\n)\s*$/.test(before) && /^[.)]\s/.test(after) && n <= 50) return all // a numbered list
      if (!his) {
        if (INDEX.test(before) && n >= 20 && n <= 3000) return all
        if (RATIO.test(before) && n <= 200) return all
        if (RANKED.test(before) && n <= 20) return all
      }
      // a year; 2000 itself is more often an amount
      if (/^(?:19\d\d|20[0-3]\d)$/.test(digits) && n !== 2000 && !PAID_IN.test(before) && (YEAR_BEFORE.test(before) || YEAR_AFTER.test(after))) return all
      return HIDDEN
    })
}

/** The last check on a tool's text: get_portfolio is written without amounts, and stays that way. */
export function cleanTool(name, text) {
  const s = String(text ?? '')
  if (name !== 'get_portfolio') return s // the other tools read public figures only
  return s.replace(/(?:\b(?:A|US|AU))?\$\s?\d[\d,.]*\d?\s?[KMBT]?\b/g, HIDDEN).replace(/\d[\d,.]*\s*(?:shares?|units?)\b/gi, HIDDEN)
}

// ---------- general or private ----------

const set = (s) => new Set(s.trim().split(/\s+/))
const TOPICS = set(`
  news headline headlines economy economies economic economics inflation deflation stagflation recession gdp unemployment employment
  interest rba fed reserve central market markets index indexes indices asx nasdaq dow sp ftse nikkei bond bonds yield yields etf etfs
  dividend dividends franking pe peg ratio ratios eps earnings revenue margin margins valuation valuations ebitda currency currencies
  tariff tariffs sanctions oil gas gold silver copper iron ore lithium uranium commodity commodities election elections government governments
  politics political parliament congress president minister war wars conflict ceasefire peace climate earthquake earthquakes flood floods cyclone
  india indian australia australian america american usa china chinese japan japanese uk britain british europe european russia russian ukraine
  israel gaza iran pakistan asia africa world global volatility diversification compounding compound beta hedging leverage liquidity solvency
  accounting equity debt bull bear bullish bearish investing investor investors finance financial sector sectors industry industries
`)
const FILLER = set(`
  a an the of in on at to for from by with about as and or but if than then is are was were be been being do does did can could would will should
  has have had it its this that these those there here they them their he she his her what whats which who whos when where why how hows explain
  define describe compare compared versus vs difference differences between mean means meaning meant work works working example examples simple
  simply terms term words word short long briefly summary summarise summarize tell give show list more less most least much many some any all
  other another new latest recent recently today todays yesterday week weeks month months year years day days tomorrow now right past last next
  first top main biggest big large small high higher highest low lower lowest good bad better best worse worst up down rise rises rising rose
  fall falls falling fell drop drops dropped increase increases increased decrease decreased change changes changed move moves moved moving
  affect affects affected effect effects cause causes caused impact impacts happen happens happened happening going so far still again really
  also just not no yes please price prices company companies country countries people history historical normal average typical usually
  important matter matters called type types kind kinds way ways one ones use used uses calculate calculated calculation formula figure
  figures percent percentage story stories rate rates over under during since after before because into out through against
`)
const SOON = /\b(?:today|todays|tomorrow|now|next|on|up|day|days|week|month)\b/

function words(text) {
  return String(text)
    .replace(/\bUSA?\b|\bU\.S\.(?:A\.)?/g, ' usa ')
    .toLowerCase()
    .replace(/\b(tell|give|show) me\b/g, '$1')
    .replace(/\b(?:stock|share) markets?\b/g, 'market')
    .replace(/\bp\/e\b/g, 'pe')
    .replace(/\bs&p\b/g, 'sp')
    .replace(/['’]s\b/g, '')
    .replace(/['’]/g, '')
    .replace(/\b(?:19|20)\d\d\b|\b\d{1,3}(?=\s?(?:%|percent|years?|months?|weeks?|days?)|\b)/g, ' ')
    .match(/[\p{L}\p{N}]+/gu) ?? []
}

/** True only when every question is plainly about the world, not about him. Unsure = false = private. */
export function isGeneral(questions) {
  if (!questions.length) return false
  return questions.every((q, i) => {
    if (String(q).includes(HIDDEN) || hideAmounts(q).includes(HIDDEN)) return false
    const w = words(q)
    if (!w.length || !w.every((x) => TOPICS.has(x) || FILLER.has(x))) return false
    // a bare follow-up ("and why?") is fine after a general question; "what is on today" is not
    return w.some((x) => TOPICS.has(x)) || (i > 0 && w.length <= 8 && !SOON.test(w.join(' ')))
  })
}

/** The tools a chat may use. A general chat gets none that show what he holds or watches (get_research covers
 *  exactly his holdings and watchlist; news tags come from the same lists, so phone.ts takes them off). */
export const GENERAL_TOOLS = ['get_news', 'get_company_figures', 'get_trades']
export const PRIVATE_TOOLS = [...GENERAL_TOOLS, 'get_research', 'get_portfolio']
export const toolsFor = (general) => (general ? GENERAL_TOOLS : PRIVATE_TOOLS)

/** Ends the model line of every answer from here, so later questions know which answers were written without amounts. */
export const VIA = 'via OpenRouter'
