import { motion } from 'motion/react'
import { todayPerth } from '../lib/dates'
import { useEffect, useState } from 'react'
import {
  deleteCategory,
  deleteLabel,
  getState,
  renameCategory,
  setGlow,
  setState,
  updateSettings,
  useStore,
  type Glow,
} from '../lib/store'
import { DEFAULT_REPO, getRepo, getToken, saveConnection, syncNow, useSyncStatus } from '../lib/sync'
import { APP_NAME, FEATURES, IS_JARVIS } from '../edition'
import { newId, PRIORITY_COLOR, type SavedFilter } from '../lib/todo'
import { Close, Flag, Plus, Trash } from '../ui/icons'
import { DEFAULT_SCHED_HOURS, deletePin, deleteSchedCategory, setSchedHours, upsertPin, upsertSchedCategory } from '../lib/store'
import { toast } from '../ui/Toast'
import { HoldingsEditor } from '../finance/HoldingsEditor'
import { LimitsEditor } from '../finance/view'
import { StatusBoard } from '../status/StatusBoard'
import { AlertsTab } from './AlertsTab'
import { chatsBackup } from '../chat/store'

export type Tab = 'todo' | 'schedule' | 'holdings' | 'alerts' | 'status' | 'look' | 'sync' | 'data'
let nextTab: Tab | null = null
/** Open Settings on a given tab next time it mounts (e.g. "Add holdings" from the Portfolio page). */
export function settingsTabNext(t: Tab): void {
  nextTab = t
}
const TABS: Tab[] = ['todo', 'schedule', 'holdings', 'alerts', 'status', 'look', 'sync', 'data']
/** Alerts (Discord) and Status (Sahaj's jobs) are Jarvis-only (edition.ts). */
export const shownTab = (t: Tab) => (t === 'alerts' ? FEATURES.discord : t === 'status' ? FEATURES.status : true)
/** `#/settings/status` (the Mac menu bar's "Open Status") picks the tab. */
function tabFromHash(): Tab | null {
  const t = location.hash.match(/^#\/settings\/(\w+)/)?.[1] as Tab | undefined
  return t && TABS.includes(t) ? t : null
}

function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-rule py-6 first:pt-2">
      <h3 className="m-0 text-[15px] font-medium">{title}</h3>
      {note && <p className="mt-1 mb-0 text-[13px] text-mute">{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

function Categories() {
  const cats = useStore((s) => s.settings.categories)
  const [name, setName] = useState('')
  const [color, setColor] = useState('#1ccbe8')
  const move = (i: number, d: number) => {
    const next = [...cats]
    const [x] = next.splice(i, 1)
    next.splice(i + d, 0, x)
    updateSettings({ categories: next })
  }
  return (
    <>
      <ul className="m-0 space-y-1.5 p-0">
        {cats.map((c, i) => (
          <li key={c.name} className="flex list-none items-center gap-2">
            <input
              type="color"
              value={c.color}
              aria-label={`Colour for ${c.name}`}
              onChange={(e) => updateSettings({ categories: cats.map((x) => (x.name === c.name ? { ...x, color: e.target.value.toUpperCase() } : x)) })}
              className="h-8 w-8 shrink-0 cursor-pointer rounded-full border border-rule bg-transparent p-0.5"
            />
            <input
              defaultValue={c.name}
              aria-label={`Rename ${c.name}`}
              className="field max-w-60 text-[13.5px]"
              onBlur={(e) => e.target.value.trim() !== c.name && renameCategory(c.name, e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            <button className="btn btn-quiet px-2!" disabled={i === 0} aria-label={`Move ${c.name} up`} onClick={() => move(i, -1)}>
              ↑
            </button>
            <button className="btn btn-quiet px-2!" disabled={i === cats.length - 1} aria-label={`Move ${c.name} down`} onClick={() => move(i, 1)}>
              ↓
            </button>
            <button
              className="btn btn-quiet px-2! hover:text-down!"
              aria-label={`Delete ${c.name}`}
              onClick={() => {
                deleteCategory(c.name)
                toast(`Deleted category ${c.name}. Tasks keep their other categories.`)
              }}
            >
              <Trash className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const n = name.trim()
          if (!n || cats.some((c) => c.name.toLowerCase() === n.toLowerCase())) return
          updateSettings({ categories: [...cats, { name: n, color: color.toUpperCase() }] })
          setName('')
          toast(`Added category ${n}`)
        }}
      >
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="New category colour" className="h-8 w-8 shrink-0 cursor-pointer rounded-full border border-rule bg-transparent p-0.5" />
        <input className="field max-w-60 text-[13.5px]" placeholder="New category" value={name} onChange={(e) => setName(e.target.value)} aria-label="New category name" />
        <button className="btn"><Plus /> Add</button>
      </form>
    </>
  )
}

function Labels() {
  const labels = useStore((s) => s.settings.labels)
  const [name, setName] = useState('')
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        {labels.map((l) => (
          <span key={l} className="inline-flex items-center gap-1 rounded-full border border-rule py-1 pr-1.5 pl-3 text-[12.5px] text-mute">
            @{l}
            <button aria-label={`Delete label ${l}`} className="rounded-full p-0.5 hover:text-down" onClick={() => deleteLabel(l)}>
              <Close className="h-3 w-3" />
            </button>
          </span>
        ))}
        {!labels.length && <span className="text-[13px] text-faint">No labels yet. Type @label in quick add, or add one here.</span>}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const n = name.trim().replace(/^@/, '')
          if (!n || labels.includes(n)) return
          updateSettings({ labels: [...labels, n] })
          setName('')
        }}
      >
        <input className="field max-w-60 text-[13.5px]" placeholder="New label" value={name} onChange={(e) => setName(e.target.value)} aria-label="New label" />
        <button className="btn"><Plus /> Add</button>
      </form>
    </>
  )
}

function Priorities() {
  const names = useStore((s) => s.settings.priorityNames)
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {(['1', '2', '3', '4'] as const).map((p) => (
        <label key={p} className="flex items-center gap-2">
          <Flag className="h-4 w-4 shrink-0" style={{ color: PRIORITY_COLOR[Number(p) as 1] }} />
          <span className="num w-6 text-[12px] text-faint">P{p}</span>
          <input
            className="field text-[13.5px]"
            defaultValue={names[p]}
            onBlur={(e) => e.target.value.trim() && e.target.value !== names[p] && updateSettings({ priorityNames: { ...names, [p]: e.target.value.trim() } })}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </label>
      ))}
    </div>
  )
}

function Filters() {
  const { filters, categories, labels } = useStore((s) => s.settings)
  const blank: SavedFilter = { id: '', name: '', categories: [], labels: [], priority: null, due: 'any' }
  const [f, setF] = useState<SavedFilter>(blank)
  return (
    <>
      <ul className="m-0 space-y-1.5 p-0">
        {filters.map((x) => (
          <li key={x.id} className="flex list-none items-center gap-3 text-[13.5px]">
            <span className="font-medium">{x.name}</span>
            <span className="num text-[11.5px] text-faint">
              {[...(x.categories ?? []).map((c) => `#${c}`), ...(x.labels ?? []).map((l) => `@${l}`), x.priority ? `P${x.priority}` : '', x.due && x.due !== 'any' ? `due:${x.due}` : '']
                .filter(Boolean)
                .join('  ')}
            </span>
            <button className="btn btn-quiet ml-auto px-2! hover:text-down!" aria-label={`Delete filter ${x.name}`} onClick={() => updateSettings({ filters: filters.filter((y) => y.id !== x.id) })}>
              <Trash className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
        {!filters.length && <li className="list-none text-[13px] text-faint">No saved filters. Each one becomes a tab next to All.</li>}
      </ul>
      <form
        className="mt-4 space-y-3 rounded-xl border border-rule p-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (!f.name.trim()) return
          updateSettings({ filters: [...filters, { ...f, id: newId('f'), name: f.name.trim() }] })
          setF(blank)
          toast(`Saved filter ${f.name.trim()}. It's now a tab.`)
        }}
      >
        <input className="field max-w-72 text-[13.5px]" placeholder="Filter name, e.g. School this week" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Filter name" />
        <div className="flex flex-wrap gap-1.5">
          {categories.map((c) => {
            const on = f.categories?.includes(c.name)
            return (
              <button type="button" key={c.name} aria-pressed={on} onClick={() => setF({ ...f, categories: on ? f.categories!.filter((x) => x !== c.name) : [...(f.categories ?? []), c.name] })}
                className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] ${on ? 'text-ink' : 'border-rule text-mute'}`}
                style={on ? { borderColor: c.color, background: `${c.color}22` } : undefined}>
                <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />
                {c.name}
              </button>
            )
          })}
          {labels.map((l) => {
            const on = f.labels?.includes(l)
            return (
              <button type="button" key={l} aria-pressed={on} onClick={() => setF({ ...f, labels: on ? f.labels!.filter((x) => x !== l) : [...(f.labels ?? []), l] })}
                className={`min-h-8 rounded-full border px-3 text-[12px] ${on ? 'border-arc text-ink' : 'border-rule text-mute'}`}>
                @{l}
              </button>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-3 text-[13px]">
          <label className="flex items-center gap-2 text-mute">
            Priority
            <select className="field w-auto! py-1" value={f.priority ?? ''} onChange={(e) => setF({ ...f, priority: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Any</option>
              {[1, 2, 3, 4].map((p) => <option key={p} value={p}>P{p}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-mute">
            Due
            <select className="field w-auto! py-1" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value as SavedFilter['due'] })}>
              <option value="any">Any time</option>
              <option value="overdue">Overdue</option>
              <option value="today">Today or overdue</option>
              <option value="week">Within 7 days</option>
              <option value="none">No date</option>
            </select>
          </label>
          <button className="btn btn-arc ml-auto" disabled={!f.name.trim()}>Save filter</button>
        </div>
      </form>
    </>
  )
}

function Look() {
  const glow = useStore((s) => s.glow)
  const opts: { id: Glow; label: string; note: string }[] = [
    { id: 'calm', label: 'Calm', note: 'Barely there. Best late at night.' },
    { id: 'default', label: 'Default', note: 'Faint corners, cyan only where something needs you.' },
    { id: 'bold', label: 'Bold', note: 'Stronger corner glow and edges.' },
  ]
  return (
    <Group title="Glow" note="How strongly the corners and edges light up.">
      <div className="grid gap-2 sm:grid-cols-3">
        {opts.map((o) => (
          <button key={o.id} aria-pressed={glow === o.id} onClick={() => setGlow(o.id)}
            className={`rounded-xl border p-4 text-left transition-colors ${glow === o.id ? 'border-arc/70 bg-arc/[0.07]' : 'border-rule hover:border-rule-2'}`}>
            <span className="block font-medium">{o.label}</span>
            <span className="mt-1 block text-[12.5px] text-mute">{o.note}</span>
          </button>
        ))}
      </div>
      <p className="mt-4 mb-0 text-[12.5px] text-faint">Motion follows your device's "Reduce motion" setting.</p>
    </Group>
  )
}

function Sync() {
  const status = useSyncStatus()
  const lastSync = useStore((s) => s.lastSync)
  const [token, setToken] = useState(getToken())
  const [repo, setRepo] = useState(getRepo())
  const text =
    status.kind === 'off' ? 'Not connected. Everything is saved on this device only.'
    : status.kind === 'syncing' ? 'Syncing…'
    : status.kind === 'synced' ? `Synced at ${new Date(status.at).toLocaleTimeString('en-AU', { timeZone: 'Australia/Perth', hour: 'numeric', minute: '2-digit' })} Perth time`
    : status.kind === 'offline' ? 'Offline. Changes are saved here and sync when you reconnect.'
    : status.message
  return (
    <>
      <Group title={IS_JARVIS ? 'Connect to jarvis-data' : 'Connect your data'} note={IS_JARVIS ? 'Your tasks and habits sync through your private GitHub repo, so a tick on the iPhone shows on the Mac within a minute.' : 'Your schedule, tasks and habits sync through your own private GitHub repo, so a tick on your phone shows on your computer within a minute. Only you can see it.'}>
        <form className="max-w-lg space-y-3" onSubmit={(e) => { e.preventDefault(); saveConnection(token, repo); toast(token ? 'Connected. Syncing now.' : 'Disconnected.') }}>
          <label className="grid gap-1.5">
            <span className="text-[12px] text-mute">GitHub token (fine-grained, Contents read and write on {IS_JARVIS ? 'jarvis-data' : 'your data repo'} only)</span>
            <input className="field num text-[13px]" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" />
          </label>
          <label className="grid gap-1.5">
            <span className="text-[12px] text-mute">Repo</span>
            <input className="field num text-[13px]" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder={DEFAULT_REPO || 'your-name/repo-name'} />
          </label>
          <div className="flex gap-2">
            <button className="btn btn-arc">Save and sync</button>
            <button type="button" className="btn" onClick={() => void syncNow()} disabled={!getToken()}>Sync now</button>
          </div>
        </form>
        <p className={`mt-4 mb-0 text-[13px] ${status.kind === 'error' ? 'text-down' : 'text-mute'}`}>{text}</p>
        {lastSync && <p className="num mt-1 mb-0 text-[11.5px] text-faint">Last full sync {new Date(lastSync).toLocaleString('en-AU', { timeZone: 'Australia/Perth', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })} Perth time</p>}
      </Group>
      <Group title="Where the token lives">
        {IS_JARVIS ? (
          <p className="m-0 max-w-lg text-[13px] text-mute">
            Only in this browser (or the Jarvis Mac app) on this device. It's never sent anywhere except GitHub and never saved in the code. Type it once on each device. To remove it, clear the box and press Save.
            The Mac menu bar and Jarvis's tools read their own copy from the Mac Keychain (item "jarvis-mcp"), and the iPhone widget keeps a read-only token in Scriptable. None of them see this one.
          </p>
        ) : (
          <p className="m-0 max-w-lg text-[13px] text-mute">
            Only in this browser on this device. It's never sent anywhere except GitHub and never saved in the code. Type it once on each device. To remove it, clear the box and press Save.
          </p>
        )}
      </Group>
    </>
  )
}

function Data() {
  const todos = useStore((s) => s.todos)
  const habits = useStore((s) => s.habits)
  const importDone = useStore((s) => s.importDone)
  return (
    <>
      {IS_JARVIS && (
        <Group title="Todoist import" note="Your Todoist tasks were copied once. You can bring the import banner back if you skipped it.">
          <button className="btn" disabled={!importDone} onClick={() => { setState(() => ({ importDone: false }), false); toast('Import banner is back on the To-do list.') }}>
            Show import again
          </button>
        </Group>
      )}
      <Group title="Export" note={`${todos.length} tasks and ${habits.length} habits on this device.`}>
        <button
          className="btn"
          onClick={() => {
            const s = getState()
            const blob = new Blob([JSON.stringify({ todos: s.todos, settings: s.settings, habits: s.habits, log: s.log, blocks: s.blocks, schedCats: s.schedCats, pins: s.pins, marks: s.marks, template: s.template, lots: s.lots, watch: s.watch, widgets: s.widgets, limits: s.limits, requests: s.requests, ...chatsBackup() }, null, 2)], { type: 'application/json' })
            const a = document.createElement('a')
            a.href = URL.createObjectURL(blob)
            a.download = `${APP_NAME.toLowerCase()}-backup-${todayPerth()}.json`
            a.click()
            URL.revokeObjectURL(a.href)
          }}
        >
          Download a backup
        </button>
        <button
          className="btn btn-quiet ml-2"
          onClick={async () => {
            const s = getState()
            const text = JSON.stringify({ todos: s.todos, settings: s.settings, habits: s.habits, log: s.log, blocks: s.blocks, schedCats: s.schedCats, pins: s.pins, marks: s.marks, template: s.template, lots: s.lots, watch: s.watch, widgets: s.widgets, limits: s.limits, requests: s.requests, ...chatsBackup() }, null, 2)
            try {
              await navigator.clipboard.writeText(text)
              toast('Backup copied. Paste it into a note or a text file to keep it.')
            } catch {
              toast('Couldn’t copy: use Download a backup instead.')
            }
          }}
        >
          Copy backup
        </button>
      </Group>
    </>
  )
}

export function SettingsPage() {
  const [tab, setTab] = useState<Tab>(() => {
    const t = nextTab ?? tabFromHash() ?? 'todo'
    nextTab = null
    return shownTab(t) ? t : 'todo'
  })
  useEffect(() => {
    const on = () => {
      const t = tabFromHash()
      if (t && shownTab(t)) setTab(t)
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const tabs = ([
    { id: 'todo', label: 'To-do' },
    { id: 'schedule', label: 'Schedule' },
    { id: 'holdings', label: 'Holdings' },
    { id: 'alerts', label: 'Alerts' },
    { id: 'status', label: 'Status' },
    { id: 'look', label: 'Look' },
    { id: 'sync', label: 'Sync' },
    { id: 'data', label: 'Data' },
  ] as { id: Tab; label: string }[]).filter((t) => shownTab(t.id))
  return (
    <div className="grid gap-8 md:grid-cols-[180px_minmax(0,1fr)]">
      <nav className="flex flex-wrap gap-1 md:flex-col md:flex-nowrap" aria-label="Settings sections">
        {tabs.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} aria-current={tab === t.id}
            className={`relative rounded-lg px-3 py-2 text-left text-[14px] transition-colors ${tab === t.id ? 'text-ink' : 'text-mute hover:text-ink'}`}>
            {tab === t.id && <motion.span layoutId="settings-tab" className="absolute inset-0 rounded-lg border border-rule bg-white/[0.04]" />}
            <span className="relative">{t.label}</span>
          </button>
        ))}
      </nav>
      <div className="max-w-3xl min-w-0">
        {tab === 'todo' && (
          <>
            <Group title="Categories" note="A task can have several. Colours show as dots on every task."><Categories /></Group>
            <Group title="Labels" note="Free tags, like @exam or @shop."><Labels /></Group>
            <Group title="Priority names" note="Rename P1–P4. The flag icon stays, so priority never relies on colour alone."><Priorities /></Group>
            <Group title="Saved filters"><Filters /></Group>
          </>
        )}
        {tab === 'schedule' && (
          <>
            <Group title="Hours shown" note="The part of the day the week grid and the home Today strip show. Blocks outside it still count and still remind you. Saved on this device."><SchedHoursPicker /></Group>
            <Group title="Schedule categories" note="Each block has one. The colour fills its edge on the week grid and its bar in Hours this week."><SchedCategories /></Group>
            <Group title="Pins" note="A pin marks a block, a time or a whole day: an exam, a fight night, a deadline. Place them from the Schedule page."><Pins /></Group>
          </>
        )}
        {tab === 'holdings' && (
          <>
            <Group title="Holdings" note="One row for each buy. Your Portfolio page and the home chart use these. Research only. Not financial advice."><HoldingsEditor /></Group>
            {FEATURES.view && <Group title="Your limits" note="Checked before the view at the end of every stock page. Kept in your private data; empty means no check."><LimitsEditor /></Group>}
          </>
        )}
        {tab === 'alerts' && shownTab('alerts') && <AlertsTab />}
        {tab === 'status' && shownTab('status') && (
          <Group title="Status" note="Is every part of Jarvis working? The same board the phone widget and the Mac menu bar show.">
            <StatusBoard />
          </Group>
        )}
        {tab === 'look' && <Look />}
        {tab === 'sync' && <Sync />}
        {tab === 'data' && <Data />}
      </div>
    </div>
  )
}

function SchedHoursPicker() {
  const h = useStore((s) => s.schedHours) ?? DEFAULT_SCHED_HOURS
  const hours = Array.from({ length: 25 }, (_, i) => `${String(i).padStart(2, '0')}:00`)
  const startH = Number(h.start.slice(0, 2))
  const endH = Number(h.end.slice(0, 2))
  return (
    <div className="flex flex-wrap items-end gap-3">
      <label className="grid gap-1 text-[12px] text-mute">
        From
        <select className="field num w-auto! py-1.5! text-[13px]" value={h.start} onChange={(e) => setSchedHours({ ...h, start: e.target.value })}>
          {hours.slice(0, 24).filter((x) => Number(x.slice(0, 2)) < endH).map((x) => <option key={x} value={x}>{x}</option>)}
        </select>
      </label>
      <label className="grid gap-1 text-[12px] text-mute">
        To
        <select className="field num w-auto! py-1.5! text-[13px]" value={h.end} onChange={(e) => setSchedHours({ ...h, end: e.target.value })}>
          {hours.slice(1).filter((x) => Number(x.slice(0, 2)) > startH).map((x) => <option key={x} value={x}>{x === '24:00' ? '24:00 (midnight)' : x}</option>)}
        </select>
      </label>
      {(h.start !== DEFAULT_SCHED_HOURS.start || h.end !== DEFAULT_SCHED_HOURS.end) && (
        <button type="button" className="btn btn-quiet text-[12.5px]" onClick={() => setSchedHours(DEFAULT_SCHED_HOURS)}>Back to the whole day</button>
      )}
    </div>
  )
}

function SchedCategories() {
  const cats = useStore((s) => s.schedCats)
  const blocks = useStore((s) => s.blocks)
  const [name, setName] = useState('')
  const [color, setColor] = useState('#00A7B5')
  return (
    <>
      <ul className="m-0 space-y-1.5 p-0">
        {cats.map((c) => {
          const used = blocks.filter((b) => b.category === c.name).length
          return (
            <li key={c.id ?? c.name} className="flex list-none items-center gap-2">
              <input type="color" value={c.color} aria-label={`Colour for ${c.name}`} className="h-8 w-8 shrink-0 cursor-pointer rounded-full border border-rule bg-transparent p-0.5"
                onChange={(e) => upsertSchedCategory({ ...c, color: e.target.value.toUpperCase() })} />
              <input defaultValue={c.name} aria-label={`Rename ${c.name}`} className="field max-w-60 text-[13.5px]"
                onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== c.name && !cats.some((x) => x.name === n)) upsertSchedCategory({ ...c, name: n }, c.name) }}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
              <span className="num text-[11.5px] text-faint">{used} block{used === 1 ? '' : 's'}</span>
              <button className="btn btn-quiet px-2! hover:text-down! disabled:opacity-30" aria-label={`Delete ${c.name}`} disabled={used > 0}
                title={used ? 'Move or delete its blocks first' : undefined} onClick={() => c.id && deleteSchedCategory(c.id)}>
                <Trash className="h-3.5 w-3.5" />
              </button>
            </li>
          )
        })}
      </ul>
      <form className="mt-3 flex items-center gap-2" onSubmit={(e) => {
        e.preventDefault()
        const n = name.trim()
        if (!n || cats.some((c) => c.name.toLowerCase() === n.toLowerCase())) return
        upsertSchedCategory({ name: n, color: color.toUpperCase() })
        setName('')
        toast(`Added schedule category ${n}`)
      }}>
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="New category colour" className="h-8 w-8 shrink-0 cursor-pointer rounded-full border border-rule bg-transparent p-0.5" />
        <input className="field max-w-60 text-[13.5px]" placeholder="New category…" value={name} onChange={(e) => setName(e.target.value)} aria-label="New schedule category name" />
        <button className="btn"><Plus /> Add</button>
      </form>
    </>
  )
}

function Pins() {
  const pins = useStore((s) => s.pins)
  const [f, setF] = useState({ name: '', icon: '📌', color: '#1ccbe8', note: '' })
  return (
    <>
      <ul className="m-0 space-y-1.5 p-0">
        {pins.map((p) => (
          <li key={p.id} className="flex list-none flex-wrap items-center gap-2">
            <input defaultValue={p.icon} aria-label={`Icon for ${p.name}`} maxLength={4} className="field w-12! text-center text-[16px]"
              onBlur={(e) => e.target.value.trim() && upsertPin({ ...p, icon: e.target.value.trim() })} />
            <input type="color" value={p.color} aria-label={`Colour for ${p.name}`} className="h-8 w-8 shrink-0 cursor-pointer rounded-full border border-rule bg-transparent p-0.5"
              onChange={(e) => upsertPin({ ...p, color: e.target.value.toUpperCase() })} />
            <input defaultValue={p.name} aria-label={`Rename ${p.name}`} className="field max-w-44 text-[13.5px]"
              onBlur={(e) => e.target.value.trim() && upsertPin({ ...p, name: e.target.value.trim() })} />
            <input defaultValue={p.note ?? ''} aria-label={`Note for ${p.name}`} placeholder="Note…" className="field max-w-60 flex-1 text-[13px]"
              onBlur={(e) => upsertPin({ ...p, note: e.target.value.trim() || null })} />
            <button className="btn btn-quiet px-2! hover:text-down!" aria-label={`Delete pin ${p.name}`} onClick={() => { deletePin(p.id); toast(`Deleted pin ${p.name} and its places`) }}>
              <Trash className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
        {!pins.length && <li className="list-none text-[13px] text-faint">No pins yet.</li>}
      </ul>
      <form className="mt-3 flex flex-wrap items-center gap-2" onSubmit={(e) => {
        e.preventDefault()
        if (!f.name.trim()) return
        upsertPin({ name: f.name.trim(), icon: f.icon.trim() || '📌', color: f.color.toUpperCase(), note: f.note.trim() || null })
        toast(`Made pin ${f.icon} ${f.name.trim()}`)
        setF({ ...f, name: '', note: '' })
      }}>
        <input value={f.icon} onChange={(e) => setF({ ...f, icon: e.target.value })} maxLength={4} aria-label="New pin icon" className="field w-12! text-center text-[16px]" />
        <input type="color" value={f.color} onChange={(e) => setF({ ...f, color: e.target.value })} aria-label="New pin colour" className="h-8 w-8 shrink-0 cursor-pointer rounded-full border border-rule bg-transparent p-0.5" />
        <input className="field max-w-44 text-[13.5px]" placeholder="Pin name, e.g. Exam…" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="New pin name" />
        <input className="field max-w-60 flex-1 text-[13px]" placeholder="Note (optional)…" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} aria-label="New pin note" />
        <button className="btn"><Plus /> Make pin</button>
      </form>
    </>
  )
}
