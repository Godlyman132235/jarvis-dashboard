// Where the jobs get their GitHub token, and what they say when there is none.
import { describe, expect, it } from 'vitest'
import { NO_TOKEN, noTokenHelp, readToken } from '../src/github'

describe('job token', () => {
  it('uses JARVIS_GITHUB_TOKEN first (GitHub Actions), trimmed', () => {
    expect(readToken({ JARVIS_GITHUB_TOKEN: '  github_pat_x\n' })).toBe('github_pat_x')
  })
  it('in GitHub Actions, a missing token names the repo secret, not the Mac Keychain', () => {
    const m = noTokenHelp({ GITHUB_ACTIONS: 'true' })
    expect(m).toMatch(/JARVIS_GITHUB_TOKEN secret/)
    expect(m).toMatch(/Secrets and variables → Actions/)
    expect(m).not.toMatch(/security add-generic-password/)
  })
  it('on the Mac it gives the Keychain step', () => {
    expect(noTokenHelp({})).toBe(NO_TOKEN)
    expect(NO_TOKEN).toMatch(/security add-generic-password -s jarvis-mcp -a github/)
  })
})
