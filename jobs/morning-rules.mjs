// The rules for morning/latest.json (step J051): what Claude's morning routine may save about his emails and school site.
// Only sender, topic, "needs a reply" and a link that opens the email itself. Never what an email says, never a dollar
// amount, a code, a password or a link from inside an email. Plain JavaScript with no imports, because two places use it:
// jobs/check-morning.mjs (the routine, before it saves) and app/src/lib/morning.ts (the timer, before it sends).
// Problems name the place and the rule, never the text itself: the timer writes them to a log.

export const MAX = { sender: 60, topic: 90, words: 14, className: 40, link: 500, important: 8, school: 10, skipped: 9999, bytes: 20_000 }
export const STATUSES = ['ok', 'not-connected', 'failed']
export const KINDS = ['post', 'mark', 'timetable']

const HIDDEN_CHARS = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/
const MONEY = /\p{Sc}|\b(?:aud|usd|inr|eur|gbp|nzd)\b|\b(?:dollars?|bucks|cents|rupees?|euros?|pounds?|quid|grand)\b|\d\s?(?:k|m|bn|mil|hundred|thousand|million|billion|lakhs?|crores?)\b|\brs\.?\s*\d|\d[\d,]*\.\d\d(?!\d)|\d{1,3}(?:,\d{2,3})+/iu
const SPELLED = '(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)'
const CODES = [
  /(?<!\d)(?!(?:19|20)\d\d(?!\d))\d{3,}/, // three or more digits together, except a year
  /\d{3}[\s.-]\d{3}/, // 482 913
  /(?<!\d)\d(?:[\s.-]\d(?!\d)){3,}/, // 4 8 2 9
  /(?<!\d)\d\d(?:[\s.-]\d\d(?!\d)){2,}/, // 48-29-13
  /\b(?=[a-z]*\d)(?=\d*[a-z])[a-z\d]{5,}\b/i, // A7K29Q
  /\b(?:code|pin|otp|2fa|pass ?word|pass ?code|pwd)\b.*\d/i,
  /\d.*\b(?:code|pin|otp|2fa|pass ?word|pass ?code|pwd)\b/i,
  /\b(?:code|pin|otp|pass ?word|pass ?code|pwd)\s*(?:is\b|:|=|-|–)\s*\S/i,
  new RegExp(`\\b${SPELLED}(?:[\\s,-]+${SPELLED}){2,}\\b`, 'i'),
]
const LINK = /:\/\/|\bwww\.|@|\b[\w-]+\.(?:com|net|org|edu|gov|io|au|uk|in|co|me|ly|app|dev|info|link|xyz|site|online|shop)\b/i
const SENTENCES = /[a-z\d)]{3,}[.!?]["')]?\s+\S/
const GREETING = /^(?:hi|hello|hey|dear|good (?:morning|afternoon|evening))\b/i

const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v)
const isCount = (v) => Number.isInteger(v) && v >= 0 && v <= MAX.skipped

/** What is wrong with one short piece of text, or null. */
export function textProblem(value, max, words = MAX.words) {
  if (typeof value !== 'string' || !value.trim()) return 'must be short text'
  if (HIDDEN_CHARS.test(value)) return 'must be one line with no hidden characters'
  const s = value.normalize('NFKC')
  if (s.length > max || s.trim().split(/\s+/).length > words) return `is too long (at most ${max} characters and ${words} words): give the topic, not what the email says`
  if (/(?![0-9])\p{Nd}/u.test(s)) return 'has digits this check cannot read'
  if (MONEY.test(s)) return 'has an amount of money'
  if (CODES.some((r) => r.test(s))) return 'has what looks like a code, password or long number'
  if (LINK.test(s)) return 'has a link, a web address or an email address'
  if (SENTENCES.test(s) || GREETING.test(s)) return 'reads like text from the email: give the topic in a few words'
  return null
}

const GMAIL = /^https:\/\/mail\.google\.com\/mail\/u\/\d\/#(?:inbox|all)\/[A-Za-z0-9]{10,64}$/
const OUTLOOK = /^https:\/\/outlook\.(?:office\.com|office365\.com|cloud\.microsoft)\/(?:owa\/\?ItemID=[A-Za-z0-9%_.+=-]{20,}(?:&(?:exvsurl=1|viewmodel=ReadMessageItem))*|mail\/(?:\d\/)?(?:inbox\/)?id\/[A-Za-z0-9%_.+=-]{20,})$/i

/** The link must open the email in his own mailbox: nothing else gets through, not even a redirect on the same site. */
export function linkOk(box, url) {
  if (typeof url !== 'string' || url.length > MAX.link) return false
  if (/%(?:3a|2f%2f|25|0)/i.test(url)) return false // no address hidden inside the id
  return (box === 'gmail' ? GMAIL : OUTLOOK).test(url)
}

function extraKeys(o, keys, where) {
  const extra = Object.keys(o).filter((k) => !keys.includes(k)).length
  return extra ? [`${where}: ${extra} field(s) that are not allowed (only ${keys.join(', ')})`] : []
}

function box(b, name) {
  if (!isObject(b)) return [`${name}: missing`]
  const out = extraKeys(b, ['status', 'important', 'skipped'], name)
  if (!STATUSES.includes(b.status)) out.push(`${name}: status must be ${STATUSES.join(', ')}`)
  if (!isCount(b.skipped)) out.push(`${name}: skipped must be a whole number (newsletters and ads)`)
  if (!Array.isArray(b.important)) return [...out, `${name}: important must be a list`]
  if (b.important.length > MAX.important) out.push(`${name}: at most ${MAX.important} important emails`)
  if (b.status !== 'ok' && (b.important.length || b.skipped)) out.push(`${name}: a mailbox that was not read has no emails`)
  b.important.slice(0, MAX.important).forEach((e, i) => {
    const at = `${name} email ${i + 1}`
    if (!isObject(e)) return out.push(`${at}: must be an object`)
    out.push(...extraKeys(e, ['sender', 'topic', 'reply', 'link'], at))
    const s = textProblem(e.sender, MAX.sender)
    const t = textProblem(e.topic, MAX.topic)
    if (s) out.push(`${at}: sender ${s}`)
    if (t) out.push(`${at}: topic ${t}`)
    if (typeof e.reply !== 'boolean') out.push(`${at}: reply must be true or false`)
    if (e.link !== null && !linkOk(name, e.link)) out.push(`${at}: link must open the email in ${name === 'gmail' ? 'Gmail' : 'Outlook'}, or be null`)
  })
  return out
}

function school(r) {
  if (!isObject(r)) return ['reconnect: missing']
  const out = extraKeys(r, ['status', 'items'], 'reconnect')
  if (!STATUSES.includes(r.status)) out.push(`reconnect: status must be ${STATUSES.join(', ')}`)
  if (!Array.isArray(r.items)) return [...out, 'reconnect: items must be a list']
  if (r.items.length > MAX.school) out.push(`reconnect: at most ${MAX.school} items`)
  if (r.status !== 'ok' && r.items.length) out.push('reconnect: a site that was not read has no items')
  r.items.slice(0, MAX.school).forEach((e, i) => {
    const at = `reconnect item ${i + 1}`
    if (!isObject(e)) return out.push(`${at}: must be an object`)
    out.push(...extraKeys(e, ['kind', 'className', 'title'], at))
    if (!KINDS.includes(e.kind)) out.push(`${at}: kind must be ${KINDS.join(', ')}`)
    const c = textProblem(e.className, MAX.className)
    const t = textProblem(e.title, MAX.topic)
    if (c) out.push(`${at}: className ${c}`)
    if (t) out.push(`${at}: title ${t}`)
  })
  return out
}

const isDay = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s)
const isTime = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)$/.test(s) && !Number.isNaN(Date.parse(s))

/** Everything wrong with the file ([] = fine). One problem refuses the whole file. */
export function morningProblems(file) {
  if (!isObject(file)) return ['the file must be one JSON object']
  const out = extraKeys(file, ['v', 'day', 'written', 'gmail', 'outlook', 'reconnect'], 'file')
  if (file.v !== 1) out.push('v must be 1')
  if (!isDay(file.day)) out.push('day must be a date like 2026-12-27')
  if (!isTime(file.written)) out.push('written must be an ISO time')
  return [...out, ...box(file.gmail, 'gmail'), ...box(file.outlook, 'outlook'), ...school(file.reconnect)]
}
