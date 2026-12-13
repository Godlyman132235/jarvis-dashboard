// Settings → Status: is every part of Jarvis working? A shape AND a colour AND words for each
// part (never colour alone). Same rules as the phone widget and the Mac menu bar.
import { asOfLabel } from '../lib/market'
import { APP_NAME } from '../edition'
import { PART_NAME, PARTS, type HealthItem, type HealthStatus } from '../lib/health'
import { useSyncStatus } from '../lib/sync'
import { refreshHealth, useHealth } from './useHealth'

export const GLYPH: Record<HealthStatus, { g: string; color: string; word: string }> = {
  ok: { g: '●', color: '#2bb673', word: 'ok' },
  warn: { g: '◐', color: '#ff8a3d', word: 'late' },
  bad: { g: '✕', color: '#e5484d', word: 'stopped' },
  off: { g: '○', color: '#5d5e6e', word: 'not set up yet' },
}

function Row({ name, item }: { name: string; item: HealthItem }) {
  const s = GLYPH[item.status]
  return (
    <li className="grid list-none grid-cols-[16px_88px_minmax(0,1fr)] items-baseline gap-x-2 sm:gap-x-3 gap-y-0.5 border-b border-rule/60 px-3 py-2.5 last:border-0 sm:grid-cols-[22px_120px_minmax(0,1fr)_150px]">
      <span style={{ color: s.color }} aria-hidden>{s.g}</span>
      <span className="text-[13.5px] text-ink">{name}<span className="sr-only">: {s.word}</span></span>
      <span className="min-w-0 text-[13px] text-mute">
        {item.label}
        {item.detail && <span className="block text-[12px] text-faint">{item.detail}</span>}
      </span>
      <span className="num col-start-3 text-[11.5px] text-faint sm:col-start-auto">{item.at ? asOfLabel(item.at) : '—'}</span>
    </li>
  )
}

export function StatusBoard() {
  const { health, checked, error } = useHealth()
  const sync = useSyncStatus()
  const syncItem: HealthItem =
    sync.kind === 'synced' ? { status: 'ok', label: 'Synced with your data repo', at: sync.at }
    : sync.kind === 'syncing' ? { status: 'warn', label: 'Syncing now' }
    : sync.kind === 'offline' ? { status: 'warn', label: 'Offline: changes are saved here and sync when back online' }
    : sync.kind === 'error' ? { status: 'bad', label: sync.message }
    : { status: 'off', label: 'Not connected: connect your data repo in Settings → Sync' }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-mute">
        {(['ok', 'warn', 'bad', 'off'] as const).map((k) => (
          <span key={k}><span style={{ color: GLYPH[k].color }} aria-hidden>{GLYPH[k].g}</span> {GLYPH[k].word}</span>
        ))}
        <span className="ml-auto text-faint">{checked ? `Checked ${asOfLabel(checked)}` : 'Checking…'}</span>
        <button className="btn btn-quiet min-h-8! text-[12.5px]" onClick={() => void refreshHealth()}>Check now</button>
      </div>
      {error && <p className="m-0 text-[13px] text-warn">{error}</p>}
      <ul className="m-0 overflow-hidden rounded-[10px] border border-rule bg-[#08111a] p-0" aria-label={`Status of each part of ${APP_NAME}`}>
        {health && PARTS.map((p) => <Row key={p} name={PART_NAME[p]} item={health[p]} />)}
        <Row name="Sync (this device)" item={syncItem} />
      </ul>
      <p className="m-0 text-[12px] text-faint">The phone widget and the Mac menu bar show the same dots. A part with no data says "not set up yet": nothing here is guessed.</p>
    </div>
  )
}
