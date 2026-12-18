// Words that look like a place but are not one in that sentence: people ("Sydney Sweeney", "Chad Warner",
// "Denzel Washington"), organisations ("Bank of America", "Atlanta Electricals", "Sydney Swans") and
// nationalities of people ("two Indian-origin men"). They are blanked before geocode() counts places, so a
// name can never put a dot on the map. When in doubt a mention is dropped: no dot is better than a wrong one.

/** Places that are also first names: a capitalised word after them is read as a surname, even in a Title Case Headline. */
const FIRST_NAMES = new Set(['Sydney', 'Paris', 'London', 'Chad', 'Jordan', 'Georgia', 'Victoria', 'Sofia', 'Santiago', 'Kingston', 'Vienna'])

/** Capitalised words that can follow a city and still mean the city ("Sydney Airport", "Mumbai Police"). */
const CIVIC = new Set(
  ('Airport Harbour Harbor Port Opera Bridge Beach City Council Police Court High Supreme District Metro Metropolitan Central Stock Exchange Fed Mayor Governor Attorney ' +
    'Premier Government Parliament Assembly Senate Democrats Democrat Republicans Republican State County Hospital University School Station Subway Train Trains Tube Olympics Festival Marathon ' +
    'Christmas New Year January February March April May June July August September October November December Monday Tuesday Wednesday Thursday Friday Saturday Sunday ' +
    'CBD North South East West Northern Southern Eastern Western Greater Region Bay Island River Street Road Bombing Summit Agreement Accord Talks Climate Conference ' +
    'House Houses Home Homes Housing Property Rent Rents Prices Market Markets Economy Jobs Shares Stocks Trade Deal Tariffs Exports Imports Growth Inflation Rates Budget Tax Bank Banks Says Said Is Are Was Were Has Will To In On At For From With And Or As After Amid Over Faces Hit Hits Rises Falls').split(' '),
)

/** Common first names that come before a surname that is also a place ("Michael Jordan", "Denzel Washington"). */
const GIVEN =
  'George|Denzel|Kerry|Booker|Martha|Michael|Jim|Barbara|Vernon|Whitney|Sam|Jack|Julie|Jeremy|Theo|Irving|Isaiah|Todd|David|John|James|Robert|William|Mary|Sarah|Anna|Emma|Queen|Princess|Prince|Lake|Abraham|Robin|Chris|Kevin|Brian|Mark|Paul|Peter|Tom|Steve|Daniel|Matthew|Andrew|Joe|Ben|Alex|Ryan|Eric|Jason|Justin|Scott|Adam|Nick|Tony|Mike|Dan|Laura|Lisa|Karen|Susan|Linda|Amy|Kate|Rachel|Jessica|Jennifer'

const AFTER_GIVEN = new RegExp(`\\b(?:${GIVEN}) (Washington|Jordan|London|Berlin|Paris|Houston|Israel|Wellington|Kingston|Victoria|Rome|Vienna|Santiago|Chad|England|French|English|Holland|Ireland|Sydney)(?![\\p{L}])`, 'gu')

const ORGS = /\b(?:Bank of (?:America|England|Japan|Canada|China|India|Baroda)|Feeding America|Captain America|Miss America|Make America Great Again|American (?:Airlines|Express|Eagle|Idol|Tower))\b/g

/** Who someone is, not where it happened: "Indian-origin men", "2 Indian men", "an American woman". */
const PEOPLE = /\b\p{Lu}\p{Ll}+(?:[- ][Oo]rigin\b|[- ]born\b|[- ](?:American|Australian|Canadian|British)s?\b| (?=(?:men|man|women|woman|nationals?|couple|students?|teen|teenager|actor|actress|singer|employee|engineer|techie)\b))/gu

const BLANK = '§'

/** Most words capitalised ("Vietnam Rushes Trump Tower Deal to Avoid…"): a capital then says nothing about names. */
function titleCase(line: string): boolean {
  const w = line.match(/\p{L}[\p{L}'’]{3,}/gu) ?? []
  return w.length >= 4 && w.filter((x) => /^\p{Lu}/u.test(x)).length / w.length >= 0.7
}

/** The text with names that only look like places blanked out. `cities` are the gazetteer's city names. */
export function maskNames(text: string, cities: ReadonlySet<string>): string {
  const people = new Set<string>()
  const line = (l: string) => {
    const title = titleCase(l)
    // a place of one or two words, then a capitalised word: "Sydney Sweeney", "New York Mets"
    return l.replace(/(?<![\p{L}-])(\p{Lu}\p{L}*)(?: (\p{Lu}\p{L}*))?(?: (\p{Lu}\p{L}*))?/gu, (whole: string, ...w: (string | undefined)[]) => {
      const words = w.slice(0, 3).filter((x): x is string => typeof x === 'string')
      for (let i = 0; i < words.length; i++) {
        for (const size of [2, 1]) {
          const place = words.slice(i, i + size).join(' ')
          const next = words[i + size]
          if (!next || CIVIC.has(next) || cities.has(`${place} ${next}`)) continue
          const first = FIRST_NAMES.has(place)
          if (!first && (title || !cities.has(place))) continue
          if (first) people.add(place)
          return [...words.slice(0, i), BLANK, ...words.slice(i + size + 1)].join(' ')
        }
      }
      return whole
    })
  }
  let out = text.replace(ORGS, BLANK).replace(AFTER_GIVEN, BLANK).replace(PEOPLE, `${BLANK} `).split('\n').map(line).join('\n')
  // a person was named: the first name on its own later ("Sydney's new kitchen") is still the person
  for (const p of people) out = out.replace(new RegExp(`(?<!\\b(?:in|at|near|from|to|across|outside) )(?<![\\p{L}])${p}(?![\\p{L}])`, 'gu'), BLANK)
  return out
}
