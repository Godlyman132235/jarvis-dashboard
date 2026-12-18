// Settings → Alerts (Phase 7e): pause all pings, school term dates, what is quiet right now,
// when the alert check and the reminders timer last ran, and the breaking-news switch. Plain code behind it; no Claude.
import { useCallback, useEffect, useState } from 'react'
import { heartbeat } from '../lib/health'
import { describeQuiet, pauseFromInput, pauseLabel, pauseOneHour, pauseUntilMorning, termProblem } from '../lib/alertsui'
import { isSnoozed, remindTimesOf } from '../lib/alerts'
import { BREAKING_REGIONS, breakingSettings, PER_DAY, type BreakingRegion } from '../lib/breaking'
import { asOfLabel } from '../lib/market'
import { quietState, type Term } from '../lib/quiet'
import { deleteTerm, setSnooze, updateAlertSettings, upsertTerm, useStore } from '../lib/store'
import { getToken, readFile } from '../lib/sync'
import { Plus, Trash } from '../ui/icons'
import { toast } from '../ui/Toast'
import { IS_JARVIS } from '../edition'

function Section({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-rule py-6 first:pt-2">
      <h3 className="m-0 text-[15px] font-medium">{title}</h3>
      {note && <p className="mt-1 mb-0 text-[13px] text-mute">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), everyMs)
    return () => window.clearInterval(t)
  }, [everyMs])
  return now
}

function Pause() {
  const settings = useStore((s) => s.alertSettings)
  const now = useNow()
  const [custom, setCustom] = useState('')
  const paused = isSnoozed(settings, now)
  return (
    <Section title="Pause all pings" note="Stops price alerts, breaking news and reminders on Discord. Pings that fall due while paused are skipped, not saved up.">
      <p className={`m-0 mb-3 text-[13.5px] ${paused ? 'text-arc-hot' : 'text-mute'}`} role="status">{pauseLabel(settings, now)}</p>
      <div className="flex flex-wrap items-end gap-2">
        <button className="btn" onClick={() => { setSnooze(pauseOneHour(now)); toast('Paused for 1 hour') }}>Pause for 1 hour</button>
        <button className="btn" onClick={() => { setSnooze(pauseUntilMorning(now)); toast('Paused until 07:45') }}>Pause until 07:45</button>
        <button className="btn btn-arc" disabled={!paused} onClick={() => { setSnooze(null); toast('Pings are back on') }}>Resume</button>
      </div>
      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const iso = pauseFromInput(custom, now)
          if (!iso) return toast('Pick a time in the future (Perth time).')
          setSnooze(iso)
          setCustom('')
          toast('Paused until the time you picked')
        }}
      >
        <label className="grid gap-1 text-[12px] text-mute">
          Pause until (Perth time)
          <input type="datetime-local" className="field num w-auto! py-1.5! text-[13px]" value={custom} onChange={(e) => setCustom(e.target.value)} />
        </label>
        <button className="btn" disabled={!custom}>Pause until then</button>
      </form>
    </Section>
  )
}

function TermRow({ term }: { term: Term & { id: string } }) {
  const [d, setD] = useState({ name: term.name ?? '', start: term.start, end: term.end })
  const problem = termProblem(d)
  const changed = d.name !== (term.name ?? '') || d.start !== term.start || d.end !== term.end
  return (
    <li className="list-none">
      <div className="flex flex-wrap items-center gap-2">
        <input className="field max-w-44 text-[13.5px]" aria-label="Term name" value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} aria-invalid={!!problem && changed} />
        <input type="date" className="field num w-auto! text-[13px]" aria-label={`Start of ${d.name || 'term'}`} value={d.start} onChange={(e) => setD({ ...d, start: e.target.value })} aria-invalid={!!problem && changed} />
        <span className="text-[12px] text-faint">to</span>
        <input type="date" className="field num w-auto! text-[13px]" aria-label={`End of ${d.name || 'term'}`} value={d.end} onChange={(e) => setD({ ...d, end: e.target.value })} aria-invalid={!!problem && changed} />
        {changed && <button className="btn btn-arc" disabled={!!problem} onClick={() => { upsertTerm({ ...term, name: d.name.trim(), start: d.start, end: d.end }); toast('Term saved') }}>Save</button>}
        <button className="btn btn-quiet px-2! hover:text-down!" aria-label={`Remove ${term.name ?? 'term'}`} onClick={() => { deleteTerm(term.id); toast(`Removed ${term.name ?? 'the term'}`) }}>
          <Trash className="h-3.5 w-3.5" />
        </button>
      </div>
      {changed && problem && <p className="mt-1 mb-0 text-[12.5px] text-down" role="alert">{problem}</p>}
    </li>
  )
}

function Terms() {
  const terms = useStore((s) => s.terms) as (Term & { id: string })[]
  const [f, setF] = useState({ name: '', start: '', end: '' })
  const problem = f.name || f.start || f.end ? termProblem(f) : null
  const sorted = [...terms].sort((a, b) => (a.start < b.start ? -1 : 1))
  return (
    <Section title="School term dates" note="School hours (08:20–15:05, Mon–Fri) are quiet only inside a term, and never before 2 Feb 2027. Dates are inclusive. With no terms entered, every weekday from 2 Feb 2027 counts as school, to be safe.">
      <ul className="m-0 space-y-2.5 p-0">
        {sorted.map((t) => <TermRow key={`${t.id}|${t.updated ?? ''}`} term={t} />)}
        {!sorted.length && <li className="list-none text-[13px] text-faint">No terms yet.</li>}
      </ul>
      <form
        className="mt-4 space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (termProblem(f)) return
          upsertTerm({ name: f.name.trim(), start: f.start, end: f.end })
          toast(`Added ${f.name.trim()}`)
          setF({ name: '', start: '', end: '' })
        }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <input className="field max-w-44 text-[13.5px]" placeholder="Term 1 2027" aria-label="New term name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <input type="date" className="field num w-auto! text-[13px]" aria-label="New term start" value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
          <span className="text-[12px] text-faint">to</span>
          <input type="date" className="field num w-auto! text-[13px]" aria-label="New term end" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
          <button className="btn" disabled={!!termProblem(f)}><Plus /> Add term</button>
        </div>
        {problem && (f.start || f.end) && <p className="m-0 text-[12.5px] text-down" role="alert">{problem}</p>}
      </form>
    </Section>
  )
}

function Timing() {
  const s = useStore((x) => x.alertSettings)
  const times = remindTimesOf(s)
  return (
    <Section title="Reminder timing" note="Blocks remind you before they start (a block can set its own time). To-dos and habits use the quick times below when you pick them; each can also have its own time. A message lists only what you have not ticked yet.">
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid gap-1 text-[12px] text-mute">
          Minutes before a block
          <input type="number" min={0} max={120} className="field num w-24! py-1.5! text-[13px]" defaultValue={s.leadMinutes ?? 5}
            onBlur={(e) => { const n = Math.round(Number(e.target.value)); if (Number.isFinite(n) && n >= 0 && n <= 120 && n !== (s.leadMinutes ?? 5)) updateAlertSettings({ leadMinutes: n }) }} />
        </label>
        <label className="grid gap-1 text-[12px] text-mute">
          Default reminder time for new habits (Perth)
          <input type="time" className="field num w-auto! py-1.5! text-[13px]" defaultValue={s.habitTime ?? '18:00'}
            onBlur={(e) => e.target.value && e.target.value !== (s.habitTime ?? '18:00') && updateAlertSettings({ habitTime: e.target.value })} />
        </label>
        <fieldset className="m-0 grid gap-1 border-0 p-0">
          <legend className="mb-1 p-0 text-[12px] text-mute">Quick reminder times for to-dos and habits (Perth)</legend>
          <div className="flex items-center gap-2">
            {[0, 1].map((i) => (
              <input key={i} type="time" aria-label={`Quick reminder time ${i + 1}`} className="field num w-auto! py-1.5! text-[13px]" defaultValue={times[i]}
                onBlur={(e) => {
                  const next: [string, string] = [...times]
                  next[i] = e.target.value
                  if (e.target.value && e.target.value !== times[i]) updateAlertSettings({ remindTimes: next })
                }} />
            ))}
          </div>
        </fieldset>
      </div>
    </Section>
  )
}

/** Breaking-news pings to Discord #breaking-news (lib/breaking.ts; sent by the news job). */
function Breaking() {
  const s = useStore((x) => x.alertSettings)
  const b = breakingSettings(s)
  const save = (next: { on: boolean; regions: BreakingRegion[] }) => {
    updateAlertSettings({ breaking: next })
    toast(next.on ? `Breaking news on: ${next.regions.map((r) => REGION_LABEL[r]).join(', ') || 'no country ticked'}` : 'Breaking news off')
  }
  return (
    <Section title="Breaking news" note={`Serious politics, economy, conflict, courts, disaster and health stories that 3 or more outlets cover (state media not counted). Checked with the news every 2 hours; at most ${PER_DAY} a day, each story once. Quiet hours hold them for one catch-up message when you are free.`}>
      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-[13.5px]">
          <input type="checkbox" checked={b.on} onChange={(e) => save({ ...b, on: e.target.checked })} />
          Send breaking news to Discord
        </label>
        <fieldset className="m-0 flex items-center gap-3 border-0 p-0" disabled={!b.on}>
          <legend className="sr-only">Countries</legend>
          {BREAKING_REGIONS.map((r) => (
            <label key={r} className={`flex items-center gap-1.5 text-[13px] ${b.on ? '' : 'text-faint'}`}>
              <input type="checkbox" checked={b.regions.includes(r)} onChange={(e) => save({ ...b, regions: e.target.checked ? [...b.regions, r] : b.regions.filter((x) => x !== r) })} />
              {REGION_LABEL[r]}
            </label>
          ))}
        </fieldset>
      </div>
    </Section>
  )
}
const REGION_LABEL: Record<BreakingRegion, string> = { IN: 'India', AU: 'Australia', US: 'USA' }

interface Runs {
  alerts: string | null
  timer: string | null
  problem: string | null
  checked: string | null
}

function Status() {
  const terms = useStore((s) => s.terms)
  const url = useStore((s) => s.alertSettings.remindersUrl ?? '')
  const now = useNow()
  const [draft, setDraft] = useState(url)
  const [runs, setRuns] = useState<Runs | null>(null)
  const q = quietState(now, terms)

  const check = useCallback(async (address: string) => {
    let alerts: string | null = null
    if (getToken()) {
      try {
        alerts = (await readFile<{ lastRun?: string }>('alerts/state.json')).data?.lastRun ?? null
      } catch {
        alerts = null
      }
    }
    const hb = await heartbeat(address)
    setRuns({ alerts, timer: hb?.lastRun ?? null, problem: hb && !hb.lastRun ? hb.problem ?? null : null, checked: new Date().toISOString() })
  }, [])
  useEffect(() => { void check(url) }, [check, url])

  return (
    <>
      <Section title="Quiet right now" note="Worked out from your routine (sleep, school, Muay Thai, work). Reminders for blocks are skipped in quiet time; only a 15% move breaks sleep, Muay Thai or work.">
        <p className="m-0 text-[14px]" role="status">{describeQuiet(q)}</p>
      </Section>
      <Section title="Last runs" note="Alerts are checked by a GitHub job while a market is open. Reminders are sent by a free Cloudflare timer every 5 minutes.">
        <dl className="m-0 grid max-w-xl grid-cols-[minmax(0,10rem)_minmax(0,1fr)] gap-x-4 gap-y-2 text-[13.5px]">
          <dt className="text-mute">Alert check</dt>
          <dd className="m-0">{!runs ? 'Checking…' : runs.alerts ? asOfLabel(runs.alerts) : getToken() ? '[NO DATA: the alert check has not run yet]' : '[NO DATA: connect jarvis-data in the Sync tab]'}</dd>
          <dt className="text-mute">Reminders timer</dt>
          <dd className="m-0">
            {!runs ? 'Checking…' : !url.trim() ? '[NO DATA: reminders timer not set up]' : runs.timer ? asOfLabel(runs.timer) : runs.problem ?? '[NO DATA: the timer did not answer]'}
          </dd>
        </dl>
        <form
          className="mt-4 grid max-w-xl gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            const v = draft.trim()
            if (v && !/^https:\/\/\S{4,300}$/.test(v)) return toast('The address must start with https://')
            updateAlertSettings({ remindersUrl: v || null })
            toast(v ? 'Saved. Checking the timer…' : 'Timer address removed')
            void check(v)
          }}
        >
          <label className="grid gap-1.5">
            <span className="text-[12px] text-mute">Reminders timer address (ends in /health; see docs/reminders-setup.md)</span>
            <input className="field num text-[13px]" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="https://jarvis-reminders.your-name.workers.dev/health" inputMode="url" autoComplete="off" />
          </label>
          <div className="flex gap-2">
            <button className="btn btn-arc">Save address</button>
            <button type="button" className="btn" onClick={() => void check(url)}>Check now</button>
          </div>
        </form>
        {runs?.checked && <p className="num mt-3 mb-0 text-[11.5px] text-faint">Checked {asOfLabel(runs.checked)}</p>}
      </Section>
    </>
  )
}

export function AlertsTab() {
  // the friend's Dashboard: his own Discord, sent by Sahaj's timers (docs/friend-pings.md); no routine, no status board
  if (!IS_JARVIS) return <FriendAlerts />
  return (
    <>
      <Pause />
      <Status />
      <Terms />
      <Timing />
      <Breaking />
    </>
  )
}

function FriendAlerts() {
  const s = useStore((x) => x.alertSettings)
  const ready = !!s.discordSetUp
  return (
    <>
      <DiscordSetup />
      {ready && (
        <>
          <Pause />
          <OwnQuiet />
          <FriendKinds />
          <Breaking />
          <Timing />
        </>
      )}
    </>
  )
}

/** The friend's own Discord: what to make, what to send Sahaj, and what Sahaj can then see. */
function DiscordSetup() {
  const s = useStore((x) => x.alertSettings)
  const ready = !!s.discordSetUp
  const Step = ({ n, children }: { n: number; children: React.ReactNode }) => (
    <li className="grid grid-cols-[1.5rem_1fr] gap-2"><span className="num text-arc">{n}</span><span>{children}</span></li>
  )
  return (
    <Section title="Set up Discord pings" note="Price alerts for your stocks, reminders for your to-dos, habits and schedule, and breaking news, sent to your own Discord. Sahaj's timers send them, so he needs two things from you. About 10 minutes.">
      <details open={!ready} className="rounded-lg border border-rule-2 p-3 text-[13.5px] leading-relaxed">
        <summary className="cursor-pointer font-medium">{ready ? 'Set up: show the steps again' : 'Steps'}</summary>
        <p className="mt-3 mb-1 text-mute">A. Your Discord channel</p>
        <ol className="m-0 grid list-none gap-1.5 p-0">
          <Step n={1}>In Discord, click the <b>+</b> at the bottom of your server list, then <b>Create My Own</b> and pick either option on the next screen. Name it, e.g. "My dashboard", and click <b>Create</b>.</Step>
          <Step n={2}>Hover the <b>#general</b> channel, click the <b>gear</b> (Edit Channel) → <b>Integrations</b> → <b>Webhooks</b> → <b>New Webhook</b>.</Step>
          <Step n={3}>Click the new webhook, then <b>Copy Webhook URL</b>. Keep it secret: anyone with it can post in your channel.</Step>
        </ol>
        <p className="mt-3 mb-1 text-mute">B. A read-only key for your storage</p>
        <ol className="m-0 grid list-none gap-1.5 p-0" start={4}>
          <Step n={4}>Open <b>github.com/settings/personal-access-tokens/new</b> (signed in).</Step>
          <Step n={5}>Token name: <b>Sahaj pings (read only)</b>. Expiration: <b>1 year</b>.</Step>
          <Step n={6}>Repository access: <b>Only select repositories</b> → pick your storage repo (the one in Settings → Sync).</Step>
          <Step n={7}>Permissions → Repository permissions → <b>Contents</b>: <b>Read-only</b>. Leave everything else alone. Click <b>Generate token</b> and copy it.</Step>
        </ol>
        <p className="mt-3 mb-1 text-mute">C. Send them to Sahaj</p>
        <ol className="m-0 grid list-none gap-1.5 p-0" start={8}>
          <Step n={8}>Send Sahaj, in a <b>private message</b> only: the webhook address, the key, and your storage repo's name (owner/name).</Step>
          <Step n={9}>When he says it is saved, delete that message on both sides.</Step>
          <Step n={10}>Tick the box below. Pick your quiet hours and what you want pinged. Sahaj sends one test message to check it works.</Step>
        </ol>
        <p className="mt-3 mb-0 text-[12.5px] text-faint">Good to know: the key lets Sahaj's timers (and Sahaj) read your storage: to-dos, habits, schedule, holdings and watchlist. It cannot change anything. You can cancel it any time on GitHub (Settings → Developer settings → Fine-grained tokens → Delete), and the pings stop.</p>
      </details>
      <label className="mt-3 flex items-center gap-2 text-[13.5px]">
        <input type="checkbox" checked={ready} onChange={(e) => { updateAlertSettings({ discordSetUp: e.target.checked }); toast(e.target.checked ? 'Discord pings on: reminder fields now show on to-dos, habits and blocks' : 'Discord pings off') }} />
        I sent Sahaj my webhook, key and repo name
      </label>
    </Section>
  )
}

/** The friend's own quiet hours: one window every night, Perth time (no built-in routine in his copy). */
function OwnQuiet() {
  const s = useStore((x) => x.alertSettings)
  const q = s.quietHours ?? { from: '22:00', to: '07:30' }
  const set = (next: { from: string; to: string }) => {
    if (!next.from || !next.to || next.from === next.to) return toast('Pick two different times')
    updateAlertSettings({ quietHours: next })
    toast(`Quiet ${next.from}–${next.to} every night`)
  }
  return (
    <Section title="Quiet hours" note="No pings in this window every night (Perth time). Reminders that fall in it wait until it ends; price alerts and breaking news come together in one catch-up message. Reminders are planned a week ahead by this app: open your Dashboard at least once a week so they keep coming.">
      <div className="flex items-center gap-2 text-[13px] text-mute">
        From
        <input type="time" aria-label="Quiet from" className="field num w-auto! py-1.5! text-[13px]" defaultValue={q.from} onBlur={(e) => e.target.value !== q.from && set({ ...q, from: e.target.value })} />
        to
        <input type="time" aria-label="Quiet until" className="field num w-auto! py-1.5! text-[13px]" defaultValue={q.to} onBlur={(e) => e.target.value !== q.to && set({ ...q, to: e.target.value })} />
        {!s.quietHours && <span className="text-faint">(not saved yet: change a time to save)</span>}
      </div>
    </Section>
  )
}

/** What the friend wants pinged, apart from breaking news (its own section) and reminders (set on each item). */
function FriendKinds() {
  const s = useStore((x) => x.alertSettings)
  const on = s.priceAlerts ?? true
  return (
    <Section title="Price alerts" note="When one of your holdings or watchlist stocks moves 5% or more in a day, and when a top-20 S&P 500 or ASX 200 stock moves 15% or more. Research only, not advice.">
      <label className="flex items-center gap-2 text-[13.5px]">
        <input type="checkbox" checked={on} onChange={(e) => { updateAlertSettings({ priceAlerts: e.target.checked }); toast(e.target.checked ? 'Price alerts on' : 'Price alerts off') }} />
        Send price alerts to Discord
      </label>
    </Section>
  )
}
