// The last thing on a stock page in his own copy: his limits, then a lean with how sure it is (view.ts).
import { asOfLabel } from '../../lib/market'
import type { LimitCheck } from '../limits'
import { Box, Head, NoData } from '../ui'
import { PickCountry } from './PickCountry'
import { HEADLINES, type View } from './view'

const when = (iso: string) => (iso.length > 10 ? asOfLabel(iso) : new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }))
const TONE = { positive: 'text-up', negative: 'text-down', none: 'text-ink' }
const facts = (n: number) => `${n} ${n === 1 ? 'point' : 'points'}`

export function ViewBox({ view, limits, symbol, picked }: { view: View | 'loading'; limits: LimitCheck; symbol: string; /** the country he picked for it */ picked: string | null }) {
  const over = limits.checks?.filter((c) => c.over) ?? []
  return (
    <Box label="The view">
      <Head title="The view" source="Your copy only · fixed rules on the points above, not an AI’s opinion" />
      <div className="border-b border-rule px-3 py-2.5">
        <h4 className="m-0 mb-1 text-[11.5px] font-semibold text-mute">Your limits, checked first</h4>
        {limits.why !== undefined ? <NoData reason={limits.why} /> : (
          <>
            <ul className="m-0 flex flex-col gap-0.5 p-0 text-[12.5px]">
              {limits.checks.map((c) => (
                <li key={c.label} className="list-none">
                  {c.label}: <span className="num">{c.pct.toFixed(1)}%</span> of what you hold, {c.over ? <strong className="text-warn">over your limit of <span className="num">{c.limit}%</span></strong> : <>within your limit of <span className="num">{c.limit}%</span></>}{c.aim ? <span className="text-faint"> (aim <span className="num">{c.aim}%</span>)</span> : null}
                </li>
              ))}
            </ul>
            {limits.notes.length > 0 && <p className="m-0 mt-1 text-[11px] text-faint">{limits.notes.join(' ')}</p>}
            {limits.pick && <div className="mt-2"><PickCountry ticker={symbol} value={picked} /></div>}
          </>
        )}
      </div>
      <div className="px-3 py-3">
        {view === 'loading' ? <span className="ghost inline-block h-5 w-56" aria-label="Working it out" /> : view.why !== undefined ? (
          <><p className="m-0 mb-1 text-[15px] font-semibold text-ink">No view</p><NoData reason={view.why} /></>
        ) : (
          <>
            <p className="m-0 text-[18px] leading-tight font-semibold"><span className={TONE[view.lean]}>{HEADLINES[view.lean]}</span><span className="font-normal text-mute">, {view.sure} confidence</span></p>
            <p className="m-0 mt-0.5 text-[11.5px] text-faint">{facts(view.bull)} for, {view.bear} against. Business results count most, mood and headlines least.</p>
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              <div className="min-w-0">
                <h4 className="m-0 mb-1 text-[11.5px] font-semibold text-mute">{view.lean === 'none' ? 'The biggest point on each side' : 'Main reason'}</h4>
                {view.reasons.map((r) => (
                  <div key={r.text} className="mb-1.5">
                    <div className="text-[12.5px] leading-snug text-ink">{r.text}</div>
                    <div className="text-[10.5px] text-faint">{r.source} · {when(r.asOf)}</div>
                  </div>
                ))}
              </div>
              <div className="min-w-0">
                <h4 className="m-0 mb-1 text-[11.5px] font-semibold text-mute">What would change its mind</h4>
                <ul className="m-0 flex list-disc flex-col gap-0.5 pl-4 text-[12.5px] leading-snug text-ink">{view.changes.map((c) => <li key={c}>{c}</li>)}</ul>
                <p className="m-0 mt-1 text-[11px] text-faint">
                  {view.lean === 'none' ? 'Either could tip it.' : view.together === 1 ? 'The first one alone would be enough to lose this lean.' : `It would take its ${view.together} strongest points turning together to lose this lean.`}
                </p>
              </div>
            </div>
            {over.length > 0 && <p className="m-0 mt-3 text-[12.5px] text-warn">You are already past {over.length > 1 ? `${over.length} of your own limits` : 'your own limit'}. That stands whatever the lean says.</p>}
          </>
        )}
      </div>
      <p className="m-0 border-t border-rule px-3 py-2 text-[11px] text-faint">General information, not personal advice. A lean is about the company, not about what to do with your money.</p>
    </Box>
  )
}
