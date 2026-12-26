// Settings → Holdings → Your limits (portfolio/limits.json). Empty until he fills them in. Its title and note are here, not
// in SettingsPage.tsx, so the friend's build doesn't get them either (friendBuild.test.ts).
import { useState, type ComponentType, type ReactNode } from 'react'
import { setLimits, useStore } from '../../lib/store'
import { toast } from '../../ui/Toast'
import { displayTicker } from '../../lib/market'
import { countryName, dayLabel, placeOf } from '../limits'
import { PickCountry } from './PickCountry'
import { useSpread } from './useSpread'

function Field({ id, label, note, value, onSave }: { id: string; label: string; note: string; value: number | null; onSave: (v: number | null) => void }) {
  const [text, setText] = useState<string | null>(null) // null = showing the saved value
  const [bad, setBad] = useState(false)
  const save = () => {
    if (text === null) return
    const t = text.trim().replace(/%$/, '')
    const n = Number(t)
    if (t && !(n > 0 && n <= 100)) return setBad(true)
    setBad(false)
    setText(null)
    const next = t ? Math.round(n * 10) / 10 : null
    if (next === value) return
    onSave(next)
    toast(next === null ? 'Cleared' : `Saved: ${next}%`)
  }
  return (
    <div className="mb-3">
      <label htmlFor={id} className="block text-[13px] text-ink">{label}</label>
      <div className="mt-1 flex items-center gap-1.5">
        <input id={id} className="field num w-24!" inputMode="decimal" placeholder="not set" value={text ?? (value === null ? '' : String(value))} aria-invalid={bad} aria-describedby={`${id}-note`}
          onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()} />
        <span className="text-[13px] text-mute">% of everything you have invested</span>
      </div>
      <p id={`${id}-note`} className={`m-0 mt-1 text-[11.5px] ${bad ? 'text-down' : 'text-faint'}`}>{bad ? 'Type a number from 0.1 to 100, or leave it empty.' : note}</p>
    </div>
  )
}

/** Each ETF and share: where it counts, and the pick when no free source says (or a share's business is really elsewhere). */
function Holdings() {
  const { positions, limits, looks } = useSpread()
  const rows = [...new Map(positions.map((p) => [p.ticker, p])).values()].filter((p) => p.type === 'ETF' || p.type === 'EQUITY')
    .map((p) => ({ p, place: placeOf(p, limits, looks[p.ticker]) }))
    .sort((a, b) => (a.p.ticker < b.p.ticker ? -1 : 1))
  if (!rows.length) return null
  return (
    <div className="mt-5">
      <h4 className="m-0 text-[13px] font-medium text-ink">Where each one invests</h4>
      <ul className="m-0 mt-2 flex flex-col gap-2 p-0 text-[12.5px] text-mute">
        {rows.map(({ p, place }) => {
          const known = 'split' in place && place.split
          const listed = p.type === 'EQUITY' && placeOf(p, { ...limits, countries: {} }, undefined)
          return (
            <li key={p.ticker} className="flex list-none flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="w-14 font-medium text-ink">{displayTicker(p.ticker)}</span>
              {known ? <span>{place.parts.slice(0, 3).map((c) => `${countryName(c.code)} ${c.pct.toFixed(1)}%`).join(', ')}{place.parts.length > 3 && ` and ${place.parts.length - 3} more`} <span className="text-faint">({known.source}, {dayLabel(known.date)})</span></span>
                : 'loading' in place && place.loading ? <span className="text-faint">checking…</span>
                : <>{'unknown' in place && <span>country not known</span>}<PickCountry ticker={p.ticker} value={limits.countries?.[p.ticker]?.country ?? null} listed={listed && 'parts' in listed ? listed.parts[0].code : null} /></>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** `Group` = the settings page's own section frame. */
export function LimitsEditor({ Group }: { Group: ComponentType<{ title: string; note?: string; children: ReactNode }> }) {
  const l = useStore((s) => s.limits)
  const aims = (l.funds ?? 0) + (l.etfs ?? 0)
  return (
    <Group title="Your limits" note="Shown on your Portfolio page and checked before the view at the end of every stock page. Kept in your private data. Leave any of them empty, and change them whenever you like.">
      <div className="grid gap-x-6 sm:grid-cols-2">
        <Field id="aim-funds" label="Aim for in mutual funds" note="All of them together. They aren’t counted in any country." value={l.funds ?? null} onSave={(funds) => setLimits({ funds })} />
        <Field id="aim-etfs" label="Aim for in ETFs" note="All of them together." value={l.etfs ?? null} onSave={(etfs) => setLimits({ etfs })} />
        <Field id="aim-us" label="Aim for in the US" note="What you expect it to be most of the time." value={l.usAim ?? null} onSave={(usAim) => setLimits({ usAim })} />
        <Field id="limit-us" label="The most in the US" note="ETFs that invest in the US, wherever they are listed, plus single US-listed shares." value={l.us} onSave={(us) => setLimits({ us })} />
        <Field id="limit-other" label="The most in any other country" note="The same limit for each one. A fund over many countries is split between them." value={l.other ?? null} onSave={(other) => setLimits({ other })} />
        <Field id="limit-company" label="The most in one company (optional)" note="Single shares only. Two listings of the same company count as one." value={l.company} onSave={(company) => setLimits({ company })} />
      </div>
      {aims > 100 && <p className="m-0 text-[12.5px] text-warn">Your two aims add up to {Math.round(aims * 10) / 10}%, which is more than everything.</p>}
      {l.us !== null && (l.usAim ?? 0) > l.us && <p className="m-0 text-[12.5px] text-warn">Your US aim is above the most you set for the US.</p>}
      <Holdings />
    </Group>
  )
}
