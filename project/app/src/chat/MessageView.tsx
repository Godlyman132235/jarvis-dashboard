import { whenPerth, type Message } from './core'
import { Formatted, SafeLink } from './format'

/** One question or answer. A question is shown exactly as typed; an answer goes through our own formatter. */
export function MessageView({ m }: { m: Message }) {
  if (m.role === 'user')
    return (
      <li className="ml-auto w-fit max-w-[88%] list-none">
        <h3 className="sr-only">You asked</h3>
        <p className="m-0 rounded-[10px] rounded-br-[3px] border border-rule-2 bg-dim-arc px-3.5 py-2.5 whitespace-pre-wrap text-ink wrap-anywhere">{m.text}</p>
        <p className="num m-0 mt-1 text-right text-[11px] text-faint">{m.device}, {whenPerth(m.at, true)}</p>
      </li>
    )
  return (
    <li className="list-none">
      <h3 className="sr-only">Answer</h3>
      <div className="text-ink wrap-anywhere"><Formatted text={m.text} /></div>
      {m.sources.length > 0 && (
        <div className="mt-3 border-t border-rule pt-2">
          <h4 className="m-0 text-[12px] font-medium text-mute">Sources</h4>
          <ul className="m-0 mt-1 space-y-0.5 p-0 text-[12px] text-mute">
            {m.sources.map((s, i) => (
              <li key={i} className="list-none">
                {s.url ? <SafeLink url={s.url}>{s.name}</SafeLink> : s.name}
                <span className="num text-[11px] text-faint">, {whenPerth(s.at, true)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="num m-0 mt-2 text-[11px] text-faint">{m.model}, {whenPerth(m.at, true)}</p>
    </li>
  )
}
