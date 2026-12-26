import { accept, decline, planOf, useProposals, type Proposal } from './proposals'

/** The changes suggested in one answer, each with its own OK. */
export function Proposals({ answer }: { answer: string }) {
  const all = useProposals(answer)
  if (!all.length) return null
  return (
    <ul className="m-0 mt-3 space-y-2 p-0">
      {all.map((p) => <ProposalCard key={p.id} p={p} />)}
    </ul>
  )
}

function ProposalCard({ p }: { p: Proposal }) {
  const key = `${p.answer}/${p.id}`
  // once it is done his data has changed, so the plan can only be shown while it is still open
  const open = p.state === 'waiting' || p.state === 'sure'
  const plan = planOf(p)
  const box = 'list-none rounded-[10px] border border-rule-2 px-3.5 py-3 text-[14px] leading-snug wrap-anywhere'
  if (!open) return <li className={`${box} text-mute`} role="status">{p.state === 'done' ? <><span className="text-up">Done.</span> {doneText(p)}</> : p.state === 'no' ? 'You said no. Nothing was changed.' : 'Saving. If Jarvis was closed just now, check whether it is there before asking again.'}</li>
  if ('cant' in plan) return <li className={`${box} text-mute`}>{plan.cant} Nothing was changed.</li>
  const sure = p.state === 'sure'
  return (
    <li className={box}>
      <p className="m-0 font-medium text-ink">{plan.title}{sure ? '?' : ''}</p>
      {plan.details.map((d, i) => <p key={i} className="m-0 mt-0.5 text-[13px] whitespace-pre-wrap text-mute">{d}</p>)}
      {plan.body && (
        <details className="mt-1.5 text-[13px] text-mute">
          <summary className="cursor-pointer py-1 text-ink">Read the card</summary>
          <p className="scroll-quiet m-0 mt-1 max-h-60 overflow-y-auto whitespace-pre-wrap">{plan.body}</p>
        </details>
      )}
      {p.failed && <p role="alert" className="m-0 mt-2 text-[13px] text-warn">Not done: {p.failed}</p>}
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {sure ? (
          <>
            <button type="button" className="btn text-[13px]" onClick={() => decline(key)}>Keep it</button>
            <button type="button" className="btn btn-quiet text-[13px] text-down!" onClick={() => void accept(key)}>Yes, delete</button>
          </>
        ) : (
          <>
            <button type="button" className="btn text-[13px]" aria-label={`OK: ${plan.title}`} onClick={() => void accept(key)}>OK</button>
            <button type="button" className="btn btn-quiet text-[13px]" aria-label={`No: ${plan.title}`} onClick={() => decline(key)}>No</button>
          </>
        )}
      </div>
    </li>
  )
}

function doneText({ change: c }: Proposal): string {
  switch (c.kind) {
    case 'watchlist': return `${c.ticker ?? c.name} is on your watchlist.`
    case 'todo': return `“${c.title.trim()}” is on your to-do list.`
    case 'block': return `“${c.title}” is on your schedule.`
    case 'card': return `The card “${c.card.title}” is saved in your data repo.`
    case 'delete': return c.item === 'todo' ? 'The to-do is deleted.' : c.item === 'block' ? 'The block is deleted.' : 'It is off your watchlist.'
  }
}
