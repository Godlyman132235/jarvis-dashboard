// Settings → Holdings → Your limits (portfolio/limits.json). Empty until he fills them in. Its title and note are here, not
// in SettingsPage.tsx, so the friend's build doesn't get them either (friendBuild.test.ts).
import { useState, type ComponentType, type ReactNode } from 'react'
import { setLimits, useStore } from '../../lib/store'
import { toast } from '../../ui/Toast'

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
    toast(next === null ? 'Limit cleared' : `Limit saved: ${next}%`)
  }
  return (
    <div className="mb-3">
      <label htmlFor={id} className="block text-[13px] text-ink">{label}</label>
      <div className="mt-1 flex items-center gap-1.5">
        <input id={id} className="field num w-24!" inputMode="decimal" placeholder="not set" value={text ?? (value === null ? '' : String(value))} aria-invalid={bad} aria-describedby={`${id}-note`}
          onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === 'Enter' && save()} />
        <span className="text-[13px] text-mute">% of everything you hold</span>
      </div>
      <p id={`${id}-note`} className={`m-0 mt-1 text-[11.5px] ${bad ? 'text-down' : 'text-faint'}`}>{bad ? 'Type a number from 0.1 to 100, or leave it empty.' : note}</p>
    </div>
  )
}

/** `Group` = the settings page's own section frame. */
export function LimitsEditor({ Group }: { Group: ComponentType<{ title: string; note?: string; children: ReactNode }> }) {
  const limits = useStore((s) => s.limits)
  return (
    <Group title="Your limits" note="Checked before the view at the end of every stock page. Kept in your private data; empty means no check.">
      <Field id="limit-company" label="The most in one company" note="Any country. Two listings of the same company count as one." value={limits.company} onSave={(company) => setLimits({ company })} />
      <Field id="limit-us" label="The most in all US shares together" note="Shares listed in the US. ETFs, mutual funds and crypto are not counted as US shares, but they are part of “everything you hold”." value={limits.us} onSave={(us) => setLimits({ us })} />
    </Group>
  )
}
