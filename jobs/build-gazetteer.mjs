// One-off: build jobs/gazetteer.json from Natural Earth (public domain) + hand lists below.
// Run: node jobs/build-gazetteer.mjs   (re-run only to refresh; output is committed)
import { writeFileSync } from 'node:fs'

const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson'
const get = async (f) => (await fetch(`${NE}/${f}`)).json()
const r4 = (x) => Math.round(x * 10000) / 10000

// demonyms and common short names (headline words → country), by ISO2
const ALIASES = {
  US: ['United States', 'USA', 'U.S.', 'America', 'American', 'Americans', 'Washington'],
  GB: ['UK', 'U.K.', 'Britain', 'British', 'England', 'English', 'London'],
  RU: ['Russian', 'Russians', 'Moscow', 'Kremlin'], UA: ['Ukrainian', 'Ukrainians', 'Kyiv', 'Kiev'],
  CN: ['Chinese', 'Beijing'], TW: ['Taiwanese', 'Taipei'], JP: ['Japanese', 'Tokyo'], KR: ['South Korean', 'Seoul'],
  KP: ['North Korean', 'Pyongyang', 'DPRK'], IN: ['Indian', 'Indians', 'New Delhi', 'Delhi'], PK: ['Pakistani', 'Islamabad'],
  AF: ['Afghan', 'Kabul', 'Taliban'], IR: ['Iranian', 'Tehran'], IQ: ['Iraqi', 'Baghdad'], SY: ['Syrian', 'Damascus'],
  IL: ['Israeli', 'Israelis', 'Jerusalem', 'Tel Aviv'], PS: ['Palestinian', 'Palestinians', 'Gaza', 'West Bank', 'Hamas'],
  LB: ['Lebanese', 'Beirut', 'Hezbollah'], YE: ['Yemeni', 'Houthi', 'Houthis', 'Sanaa'], SA: ['Saudi', 'Riyadh'],
  TR: ['Turkish', 'Turkey', 'Türkiye', 'Ankara', 'Istanbul'], EG: ['Egyptian', 'Cairo'], SD: ['Sudanese', 'Khartoum'],
  ET: ['Ethiopian', 'Addis Ababa'], SO: ['Somali', 'Mogadishu'], NG: ['Nigerian', 'Abuja', 'Lagos'], CD: ['Congolese', 'Kinshasa', 'DRC'],
  FR: ['French', 'Paris'], DE: ['German', 'Berlin'], IT: ['Italian', 'Rome'], ES: ['Spanish', 'Madrid'], PL: ['Polish', 'Warsaw'],
  BR: ['Brazilian', 'Brasilia'], MX: ['Mexican', 'Mexico City'], VE: ['Venezuelan', 'Caracas'], AR: ['Argentine', 'Buenos Aires'],
  CA: ['Canadian', 'Ottawa'], AU: ['Australian', 'Australians', 'Canberra'], NZ: ['New Zealander', 'Wellington'],
  ID: ['Indonesian', 'Jakarta'], PH: ['Filipino', 'Philippine', 'Manila'], VN: ['Vietnamese', 'Hanoi'], TH: ['Thai', 'Bangkok'],
  MM: ['Myanmar', 'Burmese', 'Burma'], BD: ['Bangladeshi', 'Dhaka'], LK: ['Sri Lankan', 'Colombo'], NP: ['Nepali', 'Nepalese', 'Kathmandu'],
  ZA: ['South African', 'Pretoria', 'Johannesburg'], BY: ['Belarusian', 'Minsk'], CU: ['Cuban', 'Havana'], LY: ['Libyan', 'Tripoli'],
}

// 13 chokepoints (Phase 6 plan §6), centre points; portid = IMF PortWatch id
const CHOKEPOINTS = [
  ['Strait of Hormuz', 26.57, 56.25, 'chokepoint6', ['Hormuz']],
  ['Malacca Strait', 2.5, 101.4, 'chokepoint5', ['Strait of Malacca', 'Malacca']],
  ['Suez Canal', 30.6, 32.34, 'chokepoint1', ['Suez']],
  ['Bab el-Mandeb Strait', 12.58, 43.33, 'chokepoint4', ['Bab el-Mandeb', 'Red Sea']],
  ['Bosporus Strait', 41.12, 29.07, 'chokepoint3', ['Bosporus', 'Bosphorus']],
  ['Gibraltar Strait', 35.96, -5.6, 'chokepoint8', ['Strait of Gibraltar']],
  ['Panama Canal', 9.08, -79.68, 'chokepoint2', ['Panama Canal']],
  ['Dover Strait', 51.0, 1.45, 'chokepoint9', ['Strait of Dover', 'English Channel']],
  ['Taiwan Strait', 24.4, 119.5, 'chokepoint11', ['Taiwan Strait']],
  ['Cape of Good Hope', -34.36, 18.47, 'chokepoint7', ['Cape of Good Hope']],
  ['Lombok Strait', -8.77, 115.73, 'chokepoint15', ['Lombok Strait']],
  ['Danish Straits (Øresund)', 55.9, 12.65, 'chokepoint10', ['Oresund', 'Øresund', 'Danish Straits']],
  ['Korea Strait', 34.5, 129.3, 'chokepoint12', ['Korea Strait', 'Tsushima Strait']],
]

const countries = await get('ne_110m_admin_0_countries.geojson')
const places = await get('ne_110m_populated_places_simple.geojson')
const out = []
for (const f of countries.features) {
  const p = f.properties
  const iso2 = p.ISO_A2_EH && p.ISO_A2_EH !== '-99' ? p.ISO_A2_EH : p.ISO_A2
  if (!iso2 || iso2 === '-99') continue
  const names = [...new Set([p.NAME, p.NAME_LONG, p.ADMIN, ...(ALIASES[iso2] ?? [])].filter(Boolean))]
  out.push({ n: p.NAME, a: names.filter((x) => x !== p.NAME), t: 'country', iso2, fips: p.FIPS_10 && p.FIPS_10 !== '-99' ? p.FIPS_10 : null, lat: r4(p.LABEL_Y), lon: r4(p.LABEL_X) })
}
for (const f of places.features) {
  const p = f.properties
  if (!p.iso_a2 || p.iso_a2 === '-99') continue
  out.push({ n: p.nameascii || p.name, a: p.name !== p.nameascii ? [p.name] : [], t: 'city', iso2: p.iso_a2, lat: r4(p.latitude), lon: r4(p.longitude), pop: p.pop_max })
}
for (const [n, lat, lon, portid, a] of CHOKEPOINTS) out.push({ n, a, t: 'chokepoint', iso2: null, lat, lon, portid })
writeFileSync(new URL('./gazetteer.json', import.meta.url), JSON.stringify({ source: 'Natural Earth 1:110m (public domain) + hand lists in jobs/build-gazetteer.mjs', built: new Date().toISOString().slice(0, 10), places: out }) + '\n')
console.log(`gazetteer: ${out.length} places`)
