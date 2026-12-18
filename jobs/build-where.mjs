// One-off: build jobs/where-places.json, the places a news story can be put on (app/src/news/where.ts).
// Natural Earth (public domain): all countries (1:50m), states/provinces of the big federal countries (1:50m) and
// larger cities (1:10m), each linked to its state and country, plus the hand lists below.
// Kept apart from jobs/gazetteer.json, which also feeds importance ratings and conflict codes.
// Run: node jobs/build-where.mjs   (only to refresh; the output is committed)
import { readFileSync, statSync, writeFileSync } from 'node:fs'

const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson'
const get = async (f) => {
  const r = await fetch(`${NE}/${f}`)
  if (!r.ok) throw new Error(`${f}: ${r.status}`)
  return (await r.json()).features.map((x) => x.properties)
}
const r3 = (x) => Math.round(x * 1000) / 1000

/** Other names of a country. Capitals are cities below, not aliases. */
const COUNTRY_NAMES = {
  US: ['United States', 'USA', 'U.S.', 'U.S', 'US', 'America'], GB: ['United Kingdom', 'UK', 'U.K.', 'Britain', 'Great Britain'], RU: ['Russia', 'Kremlin'],
  PS: ['Palestine', 'Gaza', 'Gaza Strip', 'West Bank'], TR: ['Turkey', 'Türkiye', 'Turkiye'], MM: ['Myanmar', 'Burma'], CZ: ['Czechia', 'Czech Republic'], CI: ['Ivory Coast'],
  CD: ['DR Congo', 'Democratic Republic of the Congo', 'DRC'], KR: ['South Korea'], KP: ['North Korea'], AE: ['UAE', 'United Arab Emirates'], CN: ['China'], HK: ['Hong Kong'], MO: ['Macau', 'Macao'],
  SZ: ['Eswatini'], CV: ['Cape Verde'], TL: ['East Timor', 'Timor-Leste'], VA: ['Vatican'], BA: ['Bosnia'], MK: ['North Macedonia'], NZ: ['New Zealand'],
}
/** Words for a country's people, parties and things: weaker evidence ("Belgian firm", "Chinese carmakers" can be anywhere). */
const PEOPLE = {
  US: ['American', 'Americans', 'Trump', 'GOP', 'Republican', 'Republicans', 'Democrat', 'Democrats', 'Pentagon', 'Senate', 'DOJ', 'FBI', 'Wall Street'], GB: ['British', 'English', 'Scottish', 'Welsh'], RU: ['Russian', 'Russians'], UA: ['Ukrainian', 'Ukrainians'], CN: ['Chinese'], TW: ['Taiwanese'], JP: ['Japanese'],
  KR: ['South Korean', 'South Koreans'], KP: ['North Korean'], IN: ['Indian', 'Indians', 'Modi', 'BJP', 'Lok Sabha', 'Rajya Sabha', 'RBI', 'Sebi', 'SEBI', 'Sensex', 'Nifty'], PK: ['Pakistani', 'Pakistanis'], AF: ['Afghan', 'Afghans', 'Taliban'], IR: ['Iranian', 'Iranians'], IQ: ['Iraqi'], SY: ['Syrian'],
  IL: ['Israeli', 'Israelis'], PS: ['Palestinian', 'Palestinians', 'Hamas'], LB: ['Lebanese', 'Hezbollah'], YE: ['Yemeni', 'Houthi', 'Houthis'], SA: ['Saudi'], TR: ['Turkish'], EG: ['Egyptian'], SD: ['Sudanese'],
  ET: ['Ethiopian'], SO: ['Somali'], NG: ['Nigerian'], CD: ['Congolese'], FR: ['French'], DE: ['German'], IT: ['Italian'], ES: ['Spanish'], PL: ['Polish'], BR: ['Brazilian'], MX: ['Mexican'], VE: ['Venezuelan'],
  AR: ['Argentine', 'Argentinian'], CA: ['Canadian', 'Canadians'], AU: ['Australian', 'Australians', 'Aussie', 'Aussies', 'Albanese', 'RBA', 'ASX'], NZ: ['New Zealander', 'Kiwi'], ID: ['Indonesian'], PH: ['Filipino', 'Philippine'], VN: ['Vietnamese'], TH: ['Thai'],
  MM: ['Burmese'], BD: ['Bangladeshi'], LK: ['Sri Lankan'], NP: ['Nepali', 'Nepalese'], ZA: ['South African'], BY: ['Belarusian'], CU: ['Cuban'], LY: ['Libyan'], BE: ['Belgian'], NL: ['Dutch'], SE: ['Swedish'], NO: ['Norwegian'],
  DK: ['Danish'], FI: ['Finnish'], CH: ['Swiss'], AT: ['Austrian'], GR: ['Greek'], HU: ['Hungarian'], RO: ['Romanian'], BG: ['Bulgarian'], PT: ['Portuguese'], IE: ['Irish'], CO: ['Colombian'], CL: ['Chilean'], PE: ['Peruvian'], KE: ['Kenyan'], MY: ['Malaysian'], SG: ['Singaporean'],
}
const STATES_OF = ['US', 'IN', 'AU', 'CA', 'CN', 'ZA', 'BR']
const STATE_NAMES = {
  'New South Wales': ['NSW'], Queensland: ['Qld', 'QLD'], 'Australian Capital Territory': [], 'West Bengal': ['Bengal'], Odisha: ['Orissa'], 'Jammu and Kashmir': ['Kashmir', 'Jammu'], 'Washington': ['Washington state', 'Washington State'],
}
/** Left out: the same word as a city that is meant far more often, or not a place anyone writes about. */
const SKIP_STATE = new Set(['New York', 'Delhi', 'District of Columbia', 'Jervis Bay Territory', 'Beijing', 'Shanghai', 'Tianjin', 'Chongqing', 'São Paulo', 'Rio de Janeiro', 'Amazonas', 'Acre', 'Chandigarh'])
const CITY_NAMES = { 'New Delhi': ['Delhi'], 'New York': ['New York City', 'NYC', 'Manhattan', 'Brooklyn', 'Queens'], 'Washington, D.C.': ['Washington', 'Washington DC', 'Washington D.C.', 'D.C.', 'White House', 'Capitol Hill'], Bengaluru: ['Bangalore'], Kyiv: ['Kiev'], 'Los Angeles': ['Hollywood'], Mumbai: ['Bombay'], Yangon: ['Rangoon'], Kolkata: ['Calcutta'], Chennai: ['Madras'], 'Sri Jawewardenepura Kotte': [] }
/** Also everyday words or people's names: they count only right after "in", "near" and the like, or with other evidence. */
const UNSURE = new Set(
  ('Nice Reading Mobile Orange Bath Male Buffalo Phoenix Aurora Independence Sale Split Lincoln Jackson Madison Charlotte Arlington Eugene Garland Irving Henderson Chandler Glendale Lancaster Worcester Victoria Surrey Hamilton Derby Preston Bolton Blackburn ' +
    'Warren Austin Tyler Florence Kingston Stockton Anaheim Riverside Norfolk Augusta Savannah Columbus Chester Durham Richmond Montgomery Salem ' +
    'Kent Spring Pearl Davenport Beaumont Grant Marshall Stirling Mary Windsor Regina Salt Superior Along Man Bo Van Same Of Ho Um Central Enterprise Liberty Union Hope Concord Providence Bristol Maine Goa Para Bahia').split(' '),
)

/** Names as newspapers write them now. */
const RENAME = { Kiev: 'Kyiv', Rangoon: 'Yangon', Bangalore: 'Bengaluru' }

const countries = await get('ne_50m_admin_0_countries.geojson')
const states = await get('ne_50m_admin_1_states_provinces.geojson')
const cities = await get('ne_10m_populated_places_simple.geojson')
const iso = (p) => (p.ISO_A2_EH && p.ISO_A2_EH !== '-99' ? p.ISO_A2_EH : p.ISO_A2)
const out = []
for (const p of countries) {
  const c = iso(p)
  if (!c || c === '-99' || !/^[A-Z]{2}$/.test(c)) continue
  if (out.some((x) => x.c === c)) continue
  const n = COUNTRY_NAMES[c]?.[0] ?? p.NAME_LONG
  const names = [...new Set([n, p.NAME_LONG, p.ADMIN, ...(COUNTRY_NAMES[c] ?? [])])].filter((x) => x && !x.includes('.') || x === 'U.S.' || x === 'U.K.' || x === 'U.S')
  out.push({ t: 'country', n, c, lat: r3(p.LABEL_Y), lon: r3(p.LABEL_X), a: names.filter((x) => x !== n), ...(PEOPLE[c] ? { d: PEOPLE[c] } : {}) })
}
for (const [n, c, lat, lon] of [['Scotland', 'GB', 56.8, -4.2], ['Wales', 'GB', 52.3, -3.7], ['Northern Ireland', 'GB', 54.6, -6.7], ['England', 'GB', 52.6, -1.5]]) out.push({ t: 'state', n, c, lat, lon, a: [] })
for (const p of states) {
  if (!STATES_OF.includes(p.iso_a2) || !p.name || SKIP_STATE.has(p.name)) continue
  const a = STATE_NAMES[p.name] ?? []
  // "Washington" alone is the capital; the state needs its full form
  out.push({ t: 'state', n: p.name, c: p.iso_a2, lat: r3(p.latitude), lon: r3(p.longitude), a, ...(p.name === 'Washington' ? { only: 1 } : {}), ...(UNSURE.has(p.name) ? { u: 1 } : {}) })
}
const best = new Map()
for (const p of cities) {
  const c = p.iso_a2
  if (!c || c === '-99') continue
  const big = p.pop_max >= 1e6 || (['US', 'AU', 'IN', 'GB', 'CA'].includes(c) && p.pop_max >= 2e5) || p.adm0cap === 1 || (['US', 'AU', 'IN'].includes(c) && /Admin-1 capital/.test(p.featurecla))
  if (!big) continue
  const n = RENAME[p.nameascii] ?? (p.nameascii || p.name)
  const s = p.adm1name || null
  const key = `${n}|${c}|${s}`
  if (best.has(key)) continue
  best.set(key, { t: 'city', n, c, ...(s ? { s } : {}), lat: r3(p.latitude), lon: r3(p.longitude), pop: p.pop_max, a: [...new Set([...(p.name !== n ? [p.name] : []), ...(CITY_NAMES[n] ?? [])])], ...(UNSURE.has(n) ? { u: 1 } : {}) })
}
out.push(...best.values())
for (const p of JSON.parse(readFileSync(new URL('./gazetteer.json', import.meta.url), 'utf8')).places) if (p.t === 'chokepoint') out.push({ t: 'chokepoint', n: p.n, c: null, lat: p.lat, lon: p.lon, a: p.a.filter((x) => x !== p.n) })
const file = new URL('./where-places.json', import.meta.url)
writeFileSync(file, JSON.stringify({ source: 'Natural Earth 1:50m countries and states, 1:10m cities (public domain) + hand lists in jobs/build-where.mjs', built: new Date().toISOString().slice(0, 10), places: out }) + '\n')
const n = (t) => out.filter((x) => x.t === t).length
console.log(`where-places: ${n('country')} countries, ${n('state')} states, ${n('city')} cities, ${n('chokepoint')} chokepoints, ${Math.round(statSync(file).size / 1024)} KB`)
