// Portfolio page, his copy only: how much of everything he has invested is in each country, beside the most he set.
import { displayTicker } from '../../lib/market'
import type { Limits, Spread } from '../limits'
import { Box, Head, NoData } from '../ui'
import { PickCountry } from './PickCountry'
import { useSpread } from './useSpread'

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const P = ({ x }: { x: number }) => <span className="num text-ink">{x.toFixed(1)}%</span>
const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`)

/** Countries under 1% of everything, unless over their limit, share one line. */
export function splitLines(lines: Spread['lines']) {
  const small = lines.filter((l) => l.pct < 1 && !l.over)
  return small.length > 2 ? { shown: lines.filter((l) => !small.includes(l)), small } : { shown: lines, small: [] }
}

function Lines({ s }: { s: Spread }) {
  const { shown, small } = splitLines(s.lines)
  const top = Math.max(1, ...shown.flatMap((l) => [l.pct, l.limit ?? 0])) * 1.05
  const pending = s.unknown.reduce((t, u) => t + u.pct, 0)
  const without = s.unknown.length > 1 ? `${s.unknown.length} holdings` : displayTicker(s.unknown[0]?.ticker ?? '')
  return (
    <ul className="m-0 flex flex-col gap-2.5 p-0" aria-label="Share in each country">
      {shown.map((l) => (
        <li key={l.code} className="list-none text-[12.5px]">
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-ink">{l.name}</span>
            <P x={l.pct} />
            {l.shares > 0 && l.etfs > 0 && <span className="text-[11px] text-faint">ETFs {l.etfs.toFixed(1)}%, single shares {l.shares.toFixed(1)}%</span>}
            <span className="ml-auto text-right text-[11.5px] text-mute">
              {l.limit === null ? <span className="text-faint">no limit set</span> : l.over ? <strong className="font-semibold text-warn">over your limit of <span className="num">{l.limit}%</span></strong> : <>limit <span className="num">{l.limit}%</span>{l.pct + pending > l.limit && <span className="text-faint"> before counting {without}</span>}</>}
              {l.aim !== null && <span className="text-faint"> · aim <span className="num">{l.aim}%</span></span>}
            </span>
          </div>
          <div className="relative mt-1 h-1.5 rounded-full bg-white/[0.06]" aria-hidden>
            <div className={`h-full rounded-full ${l.over ? 'bg-warn' : 'bg-arc/70'}`} style={{ width: `${(l.pct / top) * 100}%` }} />
            {l.limit !== null && <div className="absolute -top-0.5 h-2.5 w-0.5 bg-ink/80" style={{ left: `${(l.limit / top) * 100}%` }} />}
          </div>
        </li>
      ))}
      {small.length > 0 && <li className="list-none text-[12px] text-mute">{small.length} more countries under 1% each, <P x={small.reduce((t, l) => t + l.pct, 0)} /> together.</li>}
    </ul>
  )
}

export function CountryLimitsView({ spread, limits, waiting, onEdit }: { spread: Spread | { why: string }; limits: Limits; waiting: boolean; onEdit: () => void }) {
  const set = [
    limits.us && `at most ${limits.us}% in the United States${limits.usAim ? ` (aim ${limits.usAim}%)` : ''}`,
    limits.other && `at most ${limits.other}% in any other country`,
  ].filter((x): x is string => !!x)
  const some = set.length > 0
  const s = spread.why === undefined ? spread : null
  const over = s?.lines.filter((l) => l.over) ?? []
  const aims: [string, number, number | null][] = s ? [['ETFs', s.etfs, limits.etfs ?? null], ['Mutual funds', s.funds, limits.funds ?? null]] : []
  const asked = s?.unknown.filter((u) => !u.loading) ?? []
  const checking = s?.unknown.filter((u) => u.loading) ?? []
  return (
    <Box label="Countries and your limits">
      <Head title="Countries and your limits" source="% of everything you have invested">
        <button className="text-[11.5px] text-arc-hot hover:underline" onClick={onEdit}>{some ? 'Change your limits' : 'Set your limits'}</button>
      </Head>
      {!s ? (
        <div className="flex max-w-[60ch] flex-col gap-1.5 px-3 py-4 text-[13px] leading-relaxed text-mute">
          {spread.why === 'no holdings yet' ? (
            <>
              <p className="m-0 text-[14px] font-medium text-ink">Nothing to measure yet</p>
              <p className="m-0">Once you add holdings, this shows how much of your money is in each country, next to the most you want there.</p>
              <p className="m-0">{some ? `Your limits so far: ${and(set)}.` : 'You haven’t set any limits yet. They can wait, and you can change them any time.'}</p>
            </>
          ) : waiting ? <p className="m-0">Waiting for the prices of what you hold…</p> : <NoData reason={spread.why!} />}
        </div>
      ) : (
        <div className="flex flex-col gap-3 px-3 py-3">
          <p className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-mute">
            {aims.map(([label, pct, aim]) => <span key={label}>{label} <P x={pct} />{aim !== null && <span className="text-faint"> · aim <span className="num">{aim}%</span></span>}</span>)}
            {s.shares > 0 && <span>Single shares <P x={s.shares} /></span>}
            {s.other > 0 && <span>Crypto and other <P x={s.other} /></span>}
          </p>
          {over.length > 0 && <p className="m-0 rounded-md border border-warn/40 bg-warn/[0.07] px-2.5 py-1.5 text-[12.5px] text-ink">{and(over.map((l) => (l.code === 'US' ? 'The United States' : l.name)))} {over.length > 1 ? 'are' : 'is'} over the most you set. It’s your own number: nothing has to happen today, and you can change it.</p>}
          {s.lines.length > 0 ? <Lines s={s} /> : <p className="m-0 text-[12.5px] text-mute">Nothing counts towards a country yet.</p>}
          {asked.map((u) => (
            <div key={u.ticker} className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 border-t border-rule pt-2.5 text-[12.5px] text-mute">
              <span className="min-w-0 flex-1 basis-64"><strong className="font-semibold text-ink">{displayTicker(u.ticker)}</strong>{u.name && ` ${u.name}`}, <P x={u.pct} />: its country isn’t known, so it is in no line above. <span className="text-faint">({u.why})</span></span>
              <PickCountry ticker={u.ticker} value={null} />
            </div>
          ))}
          {(checking.length > 0 || s.many.length > 0 || s.unnamed > 0) && (
            <p className="m-0 text-[11.5px] text-faint">
              {checking.length > 0 && `Checking which countries ${and(checking.map((u) => displayTicker(u.ticker)))} ${checking.length > 1 ? 'invest' : 'invests'} in… `}
              {s.many.length > 0 && `No single country, as you marked: ${and(s.many.map((m) => `${displayTicker(m.ticker)} (${m.pct.toFixed(1)}%)`))}. `}
              {s.unnamed > 0 && `${s.unnamed.toFixed(1)}% is cash or countries your funds don’t name.`}
            </p>
          )}
          <p className="m-0 border-t border-rule pt-2 text-[11px] leading-relaxed text-faint">
            An ETF counts where it invests, not where it is listed. A single share counts where it is listed, unless you say otherwise in Settings. Mutual funds aren’t in a country’s line.
            {s.sources.length > 0 && <> Country figures: {s.sources.map(({ ticker, split }, i) => <span key={ticker}>{i > 0 && ', '}{displayTicker(ticker)} <a className="text-mute underline hover:text-ink" href={split.url} target="_blank" rel="noreferrer">{split.source}</a> {day(split.date)}</span>)}.</>}
          </p>
        </div>
      )}
    </Box>
  )
}

export function CountryLimits({ onEdit }: { onEdit: () => void }) {
  const { spread, limits, waiting } = useSpread()
  return <CountryLimitsView spread={spread} limits={limits} waiting={waiting} onEdit={onEdit} />
}
