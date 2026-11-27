import { Close } from './icons'

/** The X close button used by every popup (same look as the block editor's). */
export function CloseButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="btn btn-quiet min-w-8 shrink-0 px-2!" aria-label="Close" onClick={onClick}>
      <Close />
    </button>
  )
}
