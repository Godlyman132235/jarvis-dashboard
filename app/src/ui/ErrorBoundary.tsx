// A crash in one part (or a page chunk that fails to load offline / after a deploy) shows a
// small message with a Reload button instead of blanking the whole app.
import { Component, type ReactNode } from 'react'
import { APP_NAME } from '../edition'

export class ErrorBoundary extends Component<{ children: ReactNode; label: string; compact?: boolean }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (!this.state.error) return this.props.children
    const chunk = /Loading chunk|dynamically imported module|Failed to fetch/i.test(this.state.error.message)
    return (
      <div role="alert" className={`flex flex-col items-start gap-2 ${this.props.compact ? 'p-3' : 'p-6'}`}>
        <p className="m-0 text-[13.5px] text-ink">{this.props.label} couldn’t load.</p>
        <p className="m-0 text-[12px] text-faint">{chunk ? 'This part of the app needs internet the first time, or the app was just updated.' : 'Something went wrong in this part only; the rest of ' + APP_NAME + ' still works.'}</p>
        <div className="flex gap-2">
          {/* a failed page download stays failed until the app reloads, so Try again reloads in that case */}
          <button className="btn" onClick={() => (chunk ? location.reload() : this.setState({ error: null }))}>Try again</button>
          <button className="btn btn-quiet" onClick={() => location.reload()}>Reload {APP_NAME}</button>
        </div>
      </div>
    )
  }
}
