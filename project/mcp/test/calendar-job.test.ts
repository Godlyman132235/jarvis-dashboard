// The day-before ping end to end: fake GitHub, fake Discord (no live calls, no real webhook).
import { describe, expect, it, vi } from 'vitest'
import { runAlerts } from '../../jobs/alerts'
import { runCalendarPings } from '../../jobs/calendar'
import { DataClient } from '../src/github'
import { FakeGithub } from './fakeGithub'

const WEBHOOK = 'https://discord.com/api/webhooks/123456789012345678/SECRETtoken_abc-123'
const BANKS = { checked: '2027-02-01', banks: {}, meetings: [] }
const at = (perth: string) => new Date(`${perth}+08:00`)

function setup(reportDate = '2027-02-24', status = 204) {
  const gh = new FakeGithub()
  gh.set('holdings/lots.json', [])
  gh.set('watchlist.json', [{ ticker: 'NVDA', name: 'NVIDIA', industry: 'ai', listed: true, tier: 'major', note: '' }])
  gh.set('market/top20.json', [{ ticker: 'AAPL', name: 'Apple', index: 'S&P 500', rank: 1, source: 's', asOf: '2027-01-01' }])
  const move = (date: string) => gh.set('research/stocks.json', {
    built: '2027-02-01T00:00:00Z', avDate: '2027-02-01', avCalls: 1, note: null,
    names: {
      NVDA: { earnings: { fetched: '2027-02-01T00:00:00Z', source: 'Alpha Vantage earnings calendar', reportDate: date, fiscalDateEnding: '2027-01-31', estimate: null, currency: 'USD', time: 'after-close' } },
      AAPL: { earnings: { fetched: '2027-02-01T00:00:00Z', source: 'Alpha Vantage earnings calendar', reportDate: date, fiscalDateEnding: null, estimate: null, currency: 'USD' } },
    },
  })
  move(reportDate)
  const posts: { content: string; embeds: { description: string }[]; allowed_mentions: { parse: string[] } }[] = []
  const fetch = vi.fn(async (_url: unknown, init?: RequestInit) => {
    posts.push(JSON.parse(String(init?.body)))
    return new Response(null, { status })
  }) as unknown as typeof globalThis.fetch
  const data = new DataClient({ token: 't', fetch: gh.fetch })
  const run = (perth: string) => runCalendarPings(data, { now: at(perth), webhook: WEBHOOK, fetch, banks: BANKS, log: () => {} })
  return { gh, data, posts, run, move, fetch }
}

describe('coming-date pings', () => {
  it('one message the day before the Perth date, never a second, and only for holdings and watchlist', async () => {
    const { gh, posts, run } = setup()
    await run('2027-02-23T16:07:00') // two days before the Perth date
    expect(posts).toHaveLength(0)
    await run('2027-02-24T16:07:00')
    await run('2027-02-24T18:07:00')
    expect(posts).toHaveLength(1)
    expect(posts[0].content).toBe('Tomorrow, Thu 25 Feb (Perth): 1 date')
    expect(posts[0].embeds[0].description).toContain('NVDA results')
    expect(posts[0].embeds[0].description).not.toContain('AAPL')
    expect(posts[0].allowed_mentions).toEqual({ parse: [] })
    expect(gh.json<{ sent: object }>('alerts/calendar.json').sent).toEqual({ 'results|NVDA|2027-01-31': ['2027-02-25'] })
  })

  it('goes out from the alerts job, which has the #alerts address', async () => {
    const { data, posts, fetch } = setup()
    // no banks override here: the real list, with nothing due on 25 Feb
    await runAlerts(data, { now: at('2027-02-24T15:07:00'), webhook: WEBHOOK, fetch, log: () => {} })
    expect(posts.map((p) => p.content)).toEqual(['Tomorrow, Thu 25 Feb (Perth): 1 date'])
  })

  it('a moved date replaces the old one', async () => {
    const { posts, run, move } = setup()
    move('2027-03-03') // moved before any ping
    await run('2027-02-24T16:07:00')
    expect(posts).toHaveLength(0)
    await run('2027-03-03T16:07:00')
    expect(posts).toHaveLength(1)
    expect(posts[0].content).toContain('Thu 4 Mar')
  })

  it('waits through quiet hours and pause, then sends', async () => {
    const { gh, posts, run } = setup()
    await run('2027-02-24T06:07:00') // asleep
    await run('2027-02-24T10:07:00') // school (in term: no terms file = term time from 2 Feb 2027)
    gh.set('alerts/settings.json', { snoozeUntil: '2027-02-24T16:00:00+08:00' })
    await run('2027-02-24T15:30:00') // paused
    expect(posts).toHaveLength(0)
    expect(gh.writes).toBe(0)
    await run('2027-02-24T16:07:00')
    expect(posts).toHaveLength(1)
  })

  it('a failed send is not marked, so the next run tries again; no webhook sends nothing', async () => {
    const { gh, data, run, fetch } = setup('2027-02-24', 500)
    await expect(run('2027-02-24T16:07:00')).rejects.toThrow(/not sent/)
    expect(gh.files.has('alerts/calendar.json')).toBe(false)
    expect(await runCalendarPings(data, { now: at('2027-02-24T16:07:00'), webhook: '', fetch, log: () => {} })).toContain('no DISCORD_WEBHOOK_URL')
  })
})
