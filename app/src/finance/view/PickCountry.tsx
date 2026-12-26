// The one-time question "where does this holding invest?", asked only when no free source says.
import { setCountry } from '../../lib/store'
import { toast } from '../../ui/Toast'
import { countryName, MANY } from '../limits'

const FIRST = ['US', 'AU']
const CODES = 'AE AR AT BE BR CA CH CL CN CO CZ DE DK EG ES FI FR GB GR HK HU ID IE IL IN IS IT JP KR KW LU MA MX MY NG NL NO NZ PE PH PK PL PT QA RO SA SE SG TH TR TW VN ZA'.split(' ')
const REST = CODES.map((c) => [c, countryName(c)] as const).sort((a, b) => (a[1] < b[1] ? -1 : 1))

/** `listed` = a share counts there until he says otherwise. */
export function PickCountry({ ticker, value, listed }: { ticker: string; value: string | null; listed?: string | null }) {
  const known = !value || value === MANY || FIRST.includes(value) || CODES.includes(value)
  return (
    <select className="field w-auto! max-w-full py-1! text-[12.5px]" aria-label={`Country ${ticker} invests in`} value={value ?? ''}
      onChange={(e) => {
        const v = e.target.value || null
        setCountry(ticker, v)
        toast(!v ? `${ticker}: country cleared` : v === MANY ? `${ticker}: no single country` : `${ticker} counts towards ${countryName(v)}`)
      }}>
      <option value="">{listed ? `Where it is listed: ${countryName(listed)}` : 'Pick its country'}</option>
      {FIRST.map((c) => <option key={c} value={c}>{countryName(c)}</option>)}
      <option value={MANY}>No single country (a mix, gold, cash)</option>
      {!known && <option value={value}>{countryName(value)}</option>}
      {REST.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
    </select>
  )
}
