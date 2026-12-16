import { Close } from './icons'

/** The X close button used by every popup (same look as the block editor's). */
export function CloseButton({ onClick, label = 'Close' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" className="btn btn-quiet btn-icon shrink-0" aria-label={label} onClick={onClick}>
      <Close />
    </button>
  )
}
