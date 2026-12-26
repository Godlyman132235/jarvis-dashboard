// The "value" widgets on screen: a cash-flow value, what the price assumes, margin of safety, multiples. Always a range,
// and every figure that goes in is shown and can be typed over (saved with the widget, so History can undo it).
// The sums are in finance/value.ts.
import { useRef, useState } from 'react'
import { asOfLabel, ccySymbol, displayTicker, pct, price as money } from '../../lib/market'
import { toast } from '../../ui/Toast'
import { DelayedPill, StalePill } from '../ui'
import { cashFlowValue, companyNow, marginMeans, MULTIPLE_IDS, MULTIPLES, ownPast, pastGrowth, priceAssumes, rivalsMiddle, type Accounts, type Case, type Compared, type Input, type Maybe } from '../value'
import { changeWidget, MAX_RIVALS, VALUE_INPUTS, type SettingsOf, type ValueInput, type ValueMeasure } from './core'
import { ExportButton, type Cell as SheetCell } from './export'
import { editWidgets } from './store'
import { useValue, type Rival, type ValueAnswer } from './useValue'

type Settings = SettingsOf['value']

export const VALUE_NAME: Record<ValueMeasure, string> = {
  cashflow: 'Cash-flow value (DCF)',
  assumes: 'What the price assumes',
  multiples: 'Multiples',
  margin: 'Margin of safety',
}
const MEANS: Record<ValueMeasure, string> = {
  cashflow: 'What its future cash would be worth today if the guesses below hold. A range, never one right answer.',
  assumes: 'How fast its cash must grow every year for today’s price to make sense.',
  multiples: 'How many times its profit, assets and sales you pay, against its own past and its rivals.',
  margin: 'How far the price sits under what its future cash may be worth: room for the guesses to be wrong.',
}

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const percent = (fraction: number, dp = 1) => pct(fraction * 100, dp).replace('+', '').replace(/^−(?=[0.]+%$)/, '')
/** "2.97", "11,024": as many places as the figure needs. */
export const plain = (x: number, dp = Math.abs(x) >= 1000 ? 0 : Math.abs(x) >= 10 ? 1 : 3) => x.toLocaleString('en-AU', { maximumFractionDigits: dp }).replace('-', '−')
const shown = (i: Input) => plain(i.value, VALUE_INPUTS[i.key].unit === 'fx' ? 5 : VALUE_INPUTS[i.key].unit === 'price' ? 4 : VALUE_INPUTS[i.key].unit === '%' ? 2 : undefined)
const perShare = (x: number, ccy: string | null) => (x > 0 ? money(x, ccy) : `${ccySymbol(ccy)}0 or less`)
const against = (gap: number) => (Math.abs(gap) < 0.0005 ? 'same as the price' : `${percent(Math.abs(gap))} ${gap > 0 ? 'above' : 'below'} the price`)

// ---------- inputs ----------

/** A box that saves when he leaves it or presses Enter. Escape puts back what was there. */
function Box({ label, value, onSave, wide }: { label: string; value: string; onSave: (text: string) => void; wide?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null)
  const cancel = useRef(false)
  return (
    <input className={`field num min-w-0 px-2! py-1! text-[13px] pointer-coarse:min-h-10 pointer-coarse:text-[16px] ${wide ? '' : 'text-right'}`} aria-label={label} inputMode={wide ? 'text' : undefined} autoComplete="off" autoCapitalize={wide ? 'characters' : undefined} spellCheck={false}
      value={draft ?? value} onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key !== 'Escape') return
        e.stopPropagation()
        cancel.current = true
        e.currentTarget.blur()
      }}
      onBlur={() => {
        if (!cancel.current && draft !== null && draft.trim() !== value) onSave(draft.trim())
        cancel.current = false
        setDraft(null)
      }} />
  )
}

/** What he typed, as a number: "11,024", "−3", "9%". undefined = empty (back to the usual); null = not a number. */
export function typed(text: string): number | undefined | null {
  const t = text.replace(/[,\s%]/g, '').replace('−', '-')
  if (!t) return undefined
  return /^-?(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null
}

const save = (id: string, settings: Partial<Settings>) => void editWidgets((f, who) => changeWidget(f, id, { settings }, who))

function detail(key: ValueInput, a: Accounts, m: ValueMeasure): string | null {
  const years = a.years
  const grew = pastGrowth(years)
  switch (key) {
    case 'freeCashFlow': return `average of ${years.slice(-3).map((y) => `${y.year.slice(0, 4)}: ${plain((y.freeCashFlow ?? 0) / 1e6)}`).join(', ')}`
    case 'growth': return grew === null ? 'no past growth to go on' : `sales grew ${percent(grew)} a year since ${years[0].year.slice(0, 4)}; kept between 0 and 10%`
    case 'netDebt': return m === 'multiples' ? 'debt less cash' : 'debt less cash, leases included'
    case 'ebitda': return 'profit before interest, tax, wear and one-offs'
    case 'spread': return 'points either side of the middle'
    default: return null
  }
}

const unitOf = (k: ValueInput, accounts: Accounts, ccy: string | null) => {
  const reported = ccySymbol(accounts.currency).trim()
  return ({ '%': '% a year', points: 'points', years: '', reported: `${reported}m`, million: 'million', price: ccySymbol(ccy).trim(), fx: `${ccySymbol(ccy).trim()}/${reported}` })[VALUE_INPUTS[k].unit]
}

/** The figures on screen as tables, for the spreadsheet: the answer first, then everything that went into it. */
export function valueRows(s: Settings, a: ValueAnswer): SheetCell[][] {
  const c = a.company!
  const ccy = c.quote.currency ?? null
  const round = (x: number | null | undefined) => (x === null || x === undefined ? null : Number(x.toFixed(4)))
  const pc = (x: number | null) => (x === null ? null : round(x * 100))
  const inputs: SheetCell[][] = [[], ['What goes in', 'Value', 'Unit', 'Whose'], ...a.inputs.map((i) => [VALUE_INPUTS[i.key].label, round(i.value), unitOf(i.key, c.accounts, ccy), i.mine ? 'yours' : 'usual or live'])]
  if (s.measure === 'assumes') {
    const v = priceAssumes(a.inputs)
    return [['Discount rate (%)', `Cash must grow, % a year for ${v.years} years`], ...v.rows.map((r) => [r.discount, r.growth === null ? 'no steady growth fits' : pc(r.growth)]), ...inputs]
  }
  if (s.measure === 'multiples') {
    const me = companyNow(c.accounts, { price: c.quote.price, currency: ccy }, c.fx ?? 1, c.dividends, a.inputs)
    const past = ownPast(c.accounts)
    const middle = rivalsMiddle(a.rivals.flatMap((r) => (r.company ? [r.company] : [])))
    const side = (x: Compared) => [displayTicker(x.symbol), ...MULTIPLE_IDS.map((k) => round(x.now[k].value)), pc(x.business.yield), pc(x.business.growth), pc(x.business.margin), pc(x.business.roe), round(x.business.debt), x.to]
    return [
      ['Multiple (times)', 'Now', 'Past low', 'Past middle', 'Past high', 'Middle rival'],
      ...MULTIPLE_IDS.map((k) => [MULTIPLES[k].label, me.now[k].value === null ? `NO DATA: ${me.now[k].why}` : round(me.now[k].value), round(past[k]?.low), round(past[k]?.middle), round(past[k]?.high), round(middle[k]?.middle)]),
      [],
      ['Share', ...MULTIPLE_IDS.map((k) => MULTIPLES[k].label), 'Yield (%)', 'Sales growth (%)', 'Net margin (%)', 'Return on equity (%)', 'Debt / EBITDA', 'Accounts to'],
      side(me),
      ...a.rivals.map((r) => (r.company ? side(r.company) : [displayTicker(r.symbol), `NO DATA: ${r.why}`])),
      ...inputs,
    ]
  }
  const v = cashFlowValue(a.inputs)
  const cases: SheetCell[][] = [
    ['Case', `Value per share (${ccy})`, 'Value against the price (%)', 'Margin of safety (%)', 'Cash growth (% a year)'],
    ...v.cases.map((x) => [x.name, round(x.perShare), pc(x.gap), pc(x.margin), round(x.growth)]),
  ]
  if (s.measure === 'margin') return [...cases, ...inputs]
  return [...cases, [], ['Discount rate (%) down, long-run growth (%) across', ...v.grid.terminals], ...v.grid.discounts.map((d, i) => [d, ...v.grid.cells[i].map(round)]), ...inputs]
}

function Inputs({ id, inputs, accounts, ccy, measure }: { id: string; inputs: Input[]; accounts: Accounts; ccy: string | null; measure: ValueMeasure }) {
  const reported = ccySymbol(accounts.currency).trim()
  const unit = (k: ValueInput) => unitOf(k, accounts, ccy)
  const set = (i: Input, text: string) => {
    const v = typed(text)
    if (v === null) return toast('Not saved: that isn’t a number.')
    save(id, { [i.key]: v !== undefined && i.usual !== null && v === typed(shown({ ...i, value: i.usual })) ? undefined : v })
  }
  return (
    <div className="mt-3 border-t border-rule px-3 pt-2">
      <p className="m-0 text-[12px] text-mute">What goes in. Type over any of these to try your own. {reported}m = {reported} million.</p>
      <div className="mt-1.5 grid grid-cols-[repeat(auto-fill,minmax(138px,1fr))] gap-x-3 gap-y-2">
        {inputs.map((i) => {
          const { label } = VALUE_INPUTS[i.key]
          const more = detail(i.key, accounts, measure)
          return (
            <div key={i.key} className="min-w-0">
              <p className="m-0 mb-0.5 flex flex-wrap items-baseline justify-between gap-x-2 text-[11.5px] leading-[15px]"><span className="text-ink">{label}</span><span className="text-faint">{unit(i.key)}</span></p>
              <Box label={`${label}${unit(i.key) ? `, ${unit(i.key)}` : ''}`} value={shown(i)} onSave={(t) => set(i, t)} />
              {i.mine && (
                <button className="mt-0.5 text-left text-[11px] leading-[14px] text-warn hover:underline pointer-coarse:min-h-10" onClick={() => save(id, { [i.key]: undefined })}>
                  Yours. {i.usual === null ? 'Clear it' : `Back to ${shown({ ...i, value: i.usual })}`}
                </button>
              )}
              {!i.mine && more && <p className="m-0 mt-0.5 text-[10.5px] leading-[13px] text-faint">{more}</p>}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ---------- the four pictures ----------

function Three({ cases, children }: { cases: Case[]; children: (c: Case) => React.ReactNode }) {
  return (
    <div className="mt-2 grid grid-cols-3 border-y border-rule">
      {cases.map((c) => (
        <div key={c.name} className="min-w-0 border-l border-rule px-2.5 py-2 first:border-l-0 first:pl-3">
          <p className="m-0 text-[11.5px] text-mute">{c.name}</p>
          {children(c)}
          <p className="num m-0 mt-0.5 text-[10.5px] leading-[14px] text-faint">if cash grows {percent(c.growth / 100)} a year</p>
        </div>
      ))}
    </div>
  )
}
const BIG = 'num m-0 text-[clamp(15px,4.6vw,21px)] leading-tight font-medium tracking-[-0.02em] wrap-anywhere text-ink'

function CashFlow({ inputs, ccy }: { inputs: Input[]; ccy: string | null }) {
  const v = cashFlowValue(inputs)
  const price = inputs.find((i) => i.key === 'price')!
  const late = v.cases[1].lateShare
  const centre = (d: number, t: number) => d === 1 && t === 1
  return (
    <>
      <p className="num m-0 px-3 pt-2 text-[13px] text-ink">Price {price.mine ? '(yours)' : 'now'}: {money(price.value, ccy)}</p>
      <Three cases={v.cases}>{(c) => (
        <>
          <p className={BIG}>{perShare(c.perShare, ccy)}</p>
          <p className="num m-0 text-[11.5px] leading-[15px] text-mute">{c.perShare > 0 ? against(c.gap) : 'debts are bigger than the business'}</p>
        </>
      )}</Three>
      {late !== null && late > 0.75 && <p className="m-0 px-3 pt-2 text-[12px] leading-snug text-warn">{percent(late, 0)} of the middle value comes from after the forecast years, so it rests mostly on a guess.</p>}
      <p className="m-0 px-3 pt-2.5 text-[12px] text-mute">What if? Middle growth, with other rates. ▲ = above the price.</p>
      <div className="scroll-quiet overflow-x-auto px-3 pt-1" tabIndex={0} role="group" aria-label="What-if grid">
        <table className="num w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="text-[10.5px] text-faint">
              <th scope="col" className="py-1 pr-2 text-left font-sans font-medium">Discount rate</th>
              {v.grid.terminals.map((t) => <th key={t} scope="col" className="px-2 text-right font-medium whitespace-nowrap">{plain(t, 2)}% for ever</th>)}
            </tr>
          </thead>
          <tbody>
            {v.grid.discounts.map((d, i) => (
              <tr key={d} className="border-t border-rule/50">
                <th scope="row" className="py-1 pr-2 text-left font-medium text-mute">{plain(d, 2)}%</th>
                {v.grid.cells[i].map((x, j) => (
                  <td key={j} className={`px-2 py-1 text-right whitespace-nowrap ${centre(i, j) ? 'bg-arc/15 text-arc-hot' : 'text-ink'}`}>
                    {x === null ? <span className="text-faint" title="The two rates are too close for a sum">—</span> : <>{x > price.value && <span aria-label="above the price" className="mr-0.5 text-[0.75em]">▲</span>}{perShare(x, ccy)}</>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}

function Margin({ inputs, ccy }: { inputs: Input[]; ccy: string | null }) {
  const v = cashFlowValue(inputs)
  const price = inputs.find((i) => i.key === 'price')!
  return (
    <>
      <p className="num m-0 px-3 pt-2 text-[13px] text-ink">Price {price.mine ? '(yours)' : 'now'}: {money(price.value, ccy)}</p>
      <Three cases={v.cases}>{(c) => (
        <>
          <p className={BIG}>{c.margin === null ? 'none' : percent(c.margin)}</p>
          <p className="num m-0 text-[11.5px] leading-[15px] text-mute">{c.margin === null ? 'debts are bigger than the business' : `${c.margin < 0 ? 'price is over' : 'under'} a value of ${money(c.perShare, ccy)}`}</p>
        </>
      )}</Three>
      <p className="m-0 px-3 pt-2 text-[12.5px] leading-snug text-ink">{marginMeans(v.cases[1].margin)}</p>
    </>
  )
}

function Assumes({ inputs, accounts }: { inputs: Input[]; accounts: Accounts }) {
  const v = priceAssumes(inputs)
  const middle = v.rows[1].growth
  const past = pastGrowth(accounts.years)
  const points = middle !== null && past !== null ? (middle - past) * 100 : null
  return (
    <>
      <table className="num mt-2 w-full border-collapse border-y border-rule text-[13px]">
        <thead><tr className="text-[10.5px] text-faint"><th scope="col" className="py-1 pl-3 text-left font-sans font-medium">With a discount rate of</th><th scope="col" className="py-1 pr-3 text-right font-sans font-medium">its cash must grow, for {v.years} years</th></tr></thead>
        <tbody>
          {v.rows.map((r, i) => (
            <tr key={i} className={`border-t border-rule/50 ${i === 1 ? 'bg-arc/10' : ''}`}>
              <th scope="row" className="py-1.5 pl-3 text-left font-medium text-mute">{plain(r.discount, 2)}%</th>
              <td className={`py-1.5 pr-3 text-right text-ink ${i === 1 ? 'text-[17px] font-medium' : ''}`}>{r.growth === null ? <span className="text-[11.5px] text-faint">no steady growth fits</span> : `${percent(r.growth)} a year`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="m-0 px-3 pt-2 text-[12.5px] leading-snug text-ink">
        {middle === null ? 'No steady growth between −50% and 100% a year gives this price.'
          : points === null ? 'There is no past sales growth to compare it with.'
          : `Its sales grew ${percent(past!)} a year since ${accounts.years[0].year.slice(0, 4)}, so the price asks for ${Math.abs(points) < 1 ? 'about the same' : points > 0 ? 'more than that' : 'less than that'}.`}
        {middle !== null && middle > 0.1 && ' Big companies rarely grow over 10% a year for ten years.'}
      </p>
    </>
  )
}

const times = (x: number) => `${x.toFixed(x < 10 ? 2 : 1)}×`
const gapWords = (now: number, middle: number) => {
  const g = now / middle - 1
  return Math.abs(g) < 0.005 ? 'about the same' : `${percent(Math.abs(g), 0)} ${g > 0 ? 'above' : 'below'}`
}
function Cell({ m }: { m: Maybe }) {
  return m.value === null ? <span className="text-faint" title={m.why}>—</span> : <>{times(m.value)}</>
}

function Multiples({ id, s, a }: { id: string; s: Settings; a: ValueAnswer }) {
  const c = a.company!
  const me = companyNow(c.accounts, { price: c.quote.price, currency: c.quote.currency ?? null }, c.fx ?? 1, c.dividends, a.inputs)
  const past = ownPast(c.accounts)
  const ok = a.rivals.flatMap((r) => (r.company ? [r.company] : []))
  const middle = rivalsMiddle(ok)
  const why = MULTIPLE_IDS.flatMap((k) => (me.now[k].value === null ? [`${MULTIPLES[k].label}: ${me.now[k].why}`] : []))
  const setRivals = (text: string) => {
    const list = [...new Set(text.toUpperCase().split(/[\s,]+/).filter(Boolean))]
    save(id, { rivals: list.length ? list : undefined })
  }
  return (
    <>
      <div className="scroll-quiet mt-1.5 overflow-x-auto" tabIndex={0} role="group" aria-label="Multiples against its past and rivals">
        <table className="num w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b border-rule text-[10.5px] text-faint">
              <th scope="col" className="py-1.5 pl-3 text-left font-sans font-medium">Multiple</th>
              <th scope="col" className="px-2 text-right font-sans font-medium">Now</th>
              <th scope="col" className="px-2 text-right font-sans font-medium">Its past year ends</th>
              <th scope="col" className="pr-3 pl-2 text-right font-sans font-medium">Middle rival</th>
            </tr>
          </thead>
          <tbody>
            {MULTIPLE_IDS.map((k) => {
              const now = me.now[k].value
              const [p, r] = [past[k], middle[k]]
              return (
                <tr key={k} className="border-b border-rule/50 align-top">
                  <th scope="row" className="py-1.5 pl-3 text-left font-sans font-medium text-ink" title={MULTIPLES[k].means}>{MULTIPLES[k].label}</th>
                  <td className="px-2 py-1.5 text-right text-ink"><Cell m={me.now[k]} /></td>
                  <td className="px-2 py-1.5 text-right text-ink">
                    {p ? <>{times(p.low)} to {times(p.high)}{now !== null && <span className="block text-[10.5px] leading-[14px] text-mute">{gapWords(now, p.middle)} its middle, {times(p.middle)}</span>}</> : <span className="text-faint">—</span>}
                  </td>
                  <td className="py-1.5 pr-3 pl-2 text-right text-ink">
                    {r ? <>{times(r.middle)}{now !== null && <span className="block text-[10.5px] leading-[14px] text-mute">{gapWords(now, r.middle)}</span>}</> : <span className="text-faint">—</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {why.map((w) => <p key={w} className="m-0 px-3 pt-1 text-[11px] text-faint">[NO DATA: {w}]</p>)}
      {(() => {
        const y = c.accounts.years.at(-1)!
        return y.netIncome && y.steadyProfit && Math.abs(y.steadyProfit / y.netIncome - 1) > 0.1 && !a.inputs.some((i) => i.key === 'profit' && i.mine)
          ? <p className="m-0 px-3 pt-1.5 text-[12px] leading-snug text-warn">Last year’s profit has big one-offs in it. Without them Yahoo makes it {plain(y.steadyProfit / 1e6)} million: type that over Profit to see the P/E without them.</p> : null
      })()}
      <p className="m-0 px-3 pt-2.5 text-[12px] leading-snug text-mute">Lower is only a bargain if the business is as good. Side by side:</p>
      <SideBySide me={me} rivals={a.rivals} />
      {a.rivals.map((r) => r.why && r.why !== 'loading' && <p key={r.symbol} className="m-0 px-3 pt-1 text-[11px] leading-snug text-faint">{displayTicker(r.symbol)}: [NO DATA: {r.why}]</p>)}
      <div className="px-3 pt-2">
        <p className="m-0 mb-0.5 text-[11.5px] text-ink">Rivals <span className="text-faint">(up to {MAX_RIVALS} tickers, similar size and business)</span></p>
        <Box wide label="Rivals, tickers with commas between" value={(s.rivals ?? []).join(', ')} onSave={setRivals} />
      </div>
    </>
  )
}

function SideBySide({ me, rivals }: { me: Compared; rivals: Rival[] }) {
  const share = (x: number | null) => (x === null ? '—' : percent(x))
  const row = (c: Compared, mine: boolean) => (
    <tr key={c.symbol} className={`border-b border-rule/50 ${mine ? 'bg-arc/10' : ''}`} title={`Accounts to ${day(c.to)}`}>
      <th scope="row" className={`sticky left-0 py-1.5 pr-2 pl-3 text-left font-sans font-semibold text-ink ${mine ? 'bg-[#0a1c27]' : 'bg-[#08111a]'}`}>{displayTicker(c.symbol)}</th>
      {MULTIPLE_IDS.map((k) => <td key={k} className="px-2 text-right"><Cell m={c.now[k]} /></td>)}
      <td className="px-2 text-right">{share(c.business.yield)}</td>
      <td className="px-2 text-right">{share(c.business.growth)}</td>
      <td className="px-2 text-right">{share(c.business.margin)}</td>
      <td className="px-2 text-right">{share(c.business.roe)}</td>
      <td className="pr-3 pl-2 text-right">{c.business.debt === null ? '—' : c.business.debt <= 0 ? 'net cash' : times(c.business.debt)}</td>
    </tr>
  )
  const heads = [...MULTIPLE_IDS.map((k) => MULTIPLES[k].label), 'Yield', 'Sales growth', 'Net margin', 'Return on equity', 'Debt / EBITDA']
  return (
    <div className="scroll-quiet mt-1 overflow-x-auto" tabIndex={0} role="group" aria-label="Side by side with rivals">
      <table className="num w-full border-collapse text-[12.5px] whitespace-nowrap text-ink">
        <thead><tr className="border-b border-rule text-[10.5px] text-faint"><th scope="col" className="sticky left-0 bg-[#08111a] py-1.5 pr-2 pl-3 text-left font-sans font-medium">Share</th>{heads.map((x) => <th key={x} scope="col" className="px-2 text-right font-sans font-medium last:pr-3">{x}</th>)}</tr></thead>
        <tbody>
          {row(me, true)}
          {rivals.map((r) => (r.company ? row(r.company, false) : (
            <tr key={r.symbol} className="border-b border-rule/50"><th scope="row" className="sticky left-0 bg-[#08111a] py-1.5 pr-2 pl-3 text-left font-sans font-semibold">{displayTicker(r.symbol)}</th><td colSpan={9} className="px-2 text-left text-[11px] text-faint">{r.why === 'loading' ? 'loading…' : 'no data (why: below)'}</td></tr>
          )))}
        </tbody>
      </table>
    </div>
  )
}

// ---------- the widget ----------

export function ValueWidget({ id, s }: { id: string; s: Settings }) {
  const a = useValue(s)
  return <ValueView id={id} s={s} a={a} />
}

export function ValueView({ id, s, a }: { id: string; s: Settings; a: ValueAnswer }) {
  const c = a.company
  const ccy = c?.quote.currency ?? null
  const ready = c && !a.refused
  const foreign = c && c.accounts.currency !== ccy
  const last = c?.accounts.years.at(-1)?.year
  const fx = a.inputs.find((i) => i.key === 'fx')
  const notes = !ready ? [] : [
    ...(foreign && fx ? [`It reports in ${c.accounts.currency}; turned into ${ccy} first, at ${plain(fx.value, 4)}${fx.mine ? ' (yours)' : ''}.`] : []),
    ...c.accounts.splits.map((x) => `It split its shares on ${day(x.date)} (${plain(x.ratio)} for 1), after these accounts: check the share count.`),
    ...(s.measure === 'multiples'
      ? [
          'All on the last full year of accounts. Its past = that year’s accounts at that day’s price.',
          ...(s.rivals?.length ? [] : ['No rivals yet: add 3 or 4 above.']),
        ]
      : ['For a miner, energy company or property trust these years may not be typical: give its multiples more weight.',
         s.measure === 'assumes' ? 'After those years its cash grows at the long-run rate for ever.' : 'After the forecast years its cash grows at the long-run rate for ever.']),
  ]
  return (
    <>
      <p className="m-0 px-3 pt-1 text-[12px] text-mute">{displayTicker(s.symbol)} · {VALUE_NAME[s.measure]}</p>
      <p className="m-0 px-3 pt-0.5 text-[12.5px] leading-snug text-ink">{MEANS[s.measure]}</p>
      {a.refused ? <p className="m-0 px-3 pt-2.5 text-[13px] leading-snug text-warn">No value worked out. {a.refused}</p>
        : !ready ? <div className="px-3 pt-2.5">{a.why === 'loading' ? <span className="ghost block h-8 w-28" aria-label="Loading" /> : <p className="num m-0 text-[12px] text-faint">[NO DATA: {a.why}]</p>}</div>
        : (
          <>
            {s.measure === 'cashflow' ? <CashFlow inputs={a.inputs} ccy={ccy} /> : s.measure === 'margin' ? <Margin inputs={a.inputs} ccy={ccy} /> : s.measure === 'assumes' ? <Assumes inputs={a.inputs} accounts={c.accounts} /> : <Multiples id={id} s={s} a={a} />}
            <Inputs id={id} inputs={a.inputs} accounts={c.accounts} ccy={ccy} measure={s.measure} />
          </>
        )}
      <div className="mt-auto space-y-0.5 px-3 pt-2.5 pb-2.5 text-[10.5px] leading-[15px] text-faint">
        {c && last && (
          <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span>{c.accounts.source} to {day(last)}{ready && a.asOf ? ` · prices${foreign ? ' and rate' : ''} ${asOfLabel(a.asOf)}` : ''}</span>
            {ready && c.quote.delayed && <DelayedPill />}
            {a.stale && a.asOf && <StalePill at={a.asOf} />}
          </p>
        )}
        {notes.map((n) => <p key={n} className="m-0">{n}</p>)}
        <p className="m-0">Research only. Not financial advice.</p>
        {ready && <ExportButton rows={() => valueRows(s, a)} about={[`Share: ${displayTicker(s.symbol)} · ${VALUE_NAME[s.measure]}`, last && `${c.accounts.source} to ${last}${a.asOf ? `, prices ${asOfLabel(a.asOf)}` : ''}`, a.stale && 'Stale: could not be refreshed', ...notes]} />}
      </div>
    </>
  )
}
