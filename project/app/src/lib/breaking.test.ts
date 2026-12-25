// Breaking-news pings (breaking.ts): candidates, first run, run and day caps, quiet-hour hold and release, settings, snooze, jump, message text.
import { describe, expect, it } from 'vitest'
import type { AlertSettings } from './alerts'
import { PER_DAY, PER_RUN, breakingMessage, breakingSettings, candidates, decideBreaking, type BreakingState } from './breaking'
import { quietState } from './quiet'
import type { Badge, Outlet, Region, Story, Topic } from '../news/core'

const H = 3600_000
// Perth is UTC+8 all year (no daylight saving): a Perth wall-clock time, as epoch ms, built from a UTC string
const pth = (date: string, hm: string) => Date.parse(`${date}T${hm}:00Z`) - 8 * H
const iso = (t: number) => new Date(t).toISOString()

const outlet = (id: string, name: string, lean: number | null, extra: Partial<Outlet> = {}): Outlet => ({
  id, name, url: `https://${id}.example`, feed: `https://${id}.example/rss`, via: 'rss', country: 'AU', region: 'AU', desk: 'general',
  lean, rater: 'test', raterLabel: 'Test rater', raterUrl: null, raterUpdated: null, factual: null, questionable: false, checked: '2026-12-01', ...extra,
})
const OUT = new Map<string, Outlet>([
  ['o1', outlet('o1', 'Alpha Daily', -0.3)],
  ['o2', outlet('o2', 'Beta Times', 0.2)],
  ['o3', outlet('o3', 'Gamma Wire', 0.7, { region: 'US' })],
  ['o4', outlet('o4', 'Delta Post', -0.8, { region: 'IN' })],
  ['o5', outlet('o5', 'Epsilon News', 0, { region: 'US' })],
  ['o6', outlet('o6', 'Zeta Global', null, { region: 'INTL' })],
  ['o7', outlet('o7', 'Eta Herald', -0.5)],
  ['o8', outlet('o8', 'Theta Tribune', 0.9)],
  ['o9', outlet('o9', 'Iota Desk', 0.3)],
  ['o10', outlet('o10', 'Kappa Press', -0.1)],
  ['cn1', outlet('cn1', 'Xinhua', 0.1, { region: 'CN', stateMedia: 'Chinese state media' })],
])

interface Opt { ids?: string[]; regions?: Region[]; topic?: Topic; newestH?: number; last?: number; badges?: Badge[]; title?: string }
/** A politics story about AU from three outlets, newest article 1 h before `now` unless told otherwise. */
function story(id: string, now: number, o: Opt = {}): Story {
  const ids = o.ids ?? ['o1', 'o2', 'o3']
  const newest = o.last ?? now - (o.newestH ?? 1) * H
  const title = o.title ?? `Headline ${id}`
  const articles = ids.map((outletId, i) => ({ outlet: outletId, url: `https://${outletId}.example/${id}/${i}`, time: iso(newest - i * H), headline: title }))
  return { id, title, section: 'world', regions: o.regions ?? ['AU'], topic: o.topic ?? 'politics', articles, badges: o.badges ?? [], tickers: [], first: articles[articles.length - 1].time, last: articles[0].time, score: 5 }
}
const st = (o: Partial<BreakingState> = {}): BreakingState => ({ sent: {}, seen: {}, held: [], day: '2026-12-16', today: 0, updated: '', ...o })
const run = (stories: Story[], s: BreakingState | null, now: number, settings: AlertSettings | null = null) =>
  decideBreaking({ stories, outlets: OUT, state: s, now, quiet: quietState(now, []), settings })
const ids = (picks: { story: Story }[]) => picks.map((p) => p.story.id)
const bs = breakingSettings(null)
const NOW = pth('2026-12-16', '18:00') // Wed 18:00 Perth: free

describe('candidates', () => {
  it('sport never pings, even when a word makes it look serious (real 18 Dec case)', () => {
    const cfp = story('S', NOW, { topic: 'courts', regions: ['US'], title: 'CFP warns Texas Tech it will forfeit its playoff game if QB plays' })
    expect(ids(candidates([cfp], OUT, null, NOW, bs))).toEqual([])
  })
  it('a politics story about AU with 3 outlets and a newest article 1 h old qualifies', () => {
    expect(ids(candidates([story('A', NOW)], OUT, null, NOW, bs))).toEqual(['A'])
  })
  it('does not qualify: 2 outlets, state media counted out, topic other, Opinion, China only, newest 7 h old', () => {
    const cases: [string, Story][] = [
      ['2 outlets', story('B', NOW, { ids: ['o1', 'o2'] })],
      ['3 outlets but one is state media (2 counted)', story('C', NOW, { ids: ['o1', 'o2', 'cn1'] })],
      ['topic other', story('D', NOW, { topic: 'other' })],
      ['Opinion badge', story('E', NOW, { badges: ['Opinion'] })],
      ['region CN only', story('F', NOW, { regions: ['CN'] })],
      ['newest article 7 h old (FRESH_H is 6)', story('G', NOW, { newestH: 7 })],
    ]
    for (const [why, s] of cases) expect(ids(candidates([s], OUT, null, NOW, bs)), why).toEqual([])
  })
  it('a story already in state.sent, or already held, is not a candidate', () => {
    const A = story('A', NOW)
    expect(candidates([A], OUT, st({ sent: { A: iso(NOW - H) } }), NOW, bs)).toEqual([])
    expect(candidates([A], OUT, st({ held: ['A'] }), NOW, bs)).toEqual([])
  })
  it('sorted by outlet count, most first', () => {
    const X = story('X', NOW, { ids: ['o1', 'o2', 'o3', 'o4', 'o5'] })
    const Y = story('Y', NOW, { ids: ['o1', 'o2', 'o3'] })
    const Z = story('Z', NOW, { ids: ['o1', 'o2', 'o3', 'o4'] })
    expect(ids(candidates([Y, X, Z], OUT, null, NOW, bs))).toEqual(['X', 'Z', 'Y'])
  })
})

describe('first run and caps', () => {
  it('the first run ever posts nothing, remembers the counts and says so', () => {
    const A = story('A', NOW)
    const B = story('B', NOW, { ids: ['o1', 'o2'] })
    const C = story('C', NOW, { ids: ['o1', 'o2', 'cn1'] })
    const r = run([A, B, C], null, NOW)
    expect(r.post).toEqual([])
    expect(r.next.seen).toEqual({ A: 3, B: 2, C: 2 })
    expect(r.next.sent).toEqual({})
    expect(r.report[0]).toMatch(/first run/)
  })
  it('free time: 3 a run, 5 a Perth day, each story once; the count resets on the next Perth day', () => {
    const c = ['c1', 'c2', 'c3', 'c4', 'c5'].map((x) => story(x, NOW))
    const r1 = run(c, st(), NOW)
    expect(r1.post).toHaveLength(PER_RUN)
    expect(r1.next.today).toBe(PER_RUN)
    expect(Object.keys(r1.next.sent).sort()).toEqual(ids(r1.post).sort())

    const t2 = pth('2026-12-16', '19:00')
    const d = ['d1', 'd2', 'd3', 'd4'].map((x) => story(x, t2))
    const r2 = run([...c, ...d], r1.next, t2)
    expect(r2.post).toHaveLength(PER_DAY - PER_RUN)
    expect(r2.next.today).toBe(PER_DAY)
    expect(ids(r2.post).some((id) => r1.next.sent[id])).toBe(false)

    const r3 = run([...c, ...d], r2.next, pth('2026-12-16', '20:00'))
    expect(r3.post).toHaveLength(0)

    const t4 = pth('2026-12-17', '12:00')
    const e = ['e1', 'e2', 'e3', 'e4'].map((x) => story(x, t4))
    const r4 = run(e, r3.next, t4)
    expect(r4.post).toHaveLength(PER_RUN)
    expect(r4.next.today).toBe(PER_RUN)
    expect(r4.next.day).toBe('2026-12-17')
  })
})

describe('quiet hours: hold, release as one catch-up, drop stale', () => {
  const t1 = pth('2026-12-16', '21:59')
  const t2 = pth('2026-12-16', '22:00')
  const S1 = story('S1', t1)
  const S2 = story('S2', t2, { last: pth('2026-12-16', '21:00') })
  const S3 = story('S3', t2, { last: pth('2026-12-16', '18:45') }) // 13 h old at 07:45 Thu

  it('21:59 Wed is free, so the story posts', () => {
    expect(quietState(t1, []).kind).toBe('free')
    const r = run([S1], st(), t1)
    expect(ids(r.post)).toEqual(['S1'])
    expect(r.catchUp).toBe(false)
  })
  it('22:00 Wed is sleep: nothing posts and the stories are held', () => {
    expect(quietState(t2, []).kind).toBe('sleep')
    const r1 = run([S1], st(), t1)
    const r = run([S1, S2, S3], r1.next, t2)
    expect(r.post).toEqual([])
    expect(r.next.held.slice().sort()).toEqual(['S2', 'S3'])
    expect(r.next.sent).not.toHaveProperty('S2')
  })
  it('07:44 Thu is still sleep: S2 stays held', () => {
    const r1 = run([S1], st(), t1)
    const r2 = run([S1, S2, S3], r1.next, t2)
    const t3 = pth('2026-12-17', '07:44')
    expect(quietState(t3, []).kind).toBe('sleep')
    const r3 = run([S1, S2, S3], r2.next, t3)
    expect(r3.post).toEqual([])
    expect(r3.next.held).toContain('S2')
  })
  it('07:45 Thu is free: held stories post with catchUp, held empties; the 13 h old one is dropped', () => {
    const r1 = run([S1], st(), t1)
    const r2 = run([S1, S2, S3], r1.next, t2)
    const t4 = pth('2026-12-17', '07:45')
    expect(quietState(t4, []).kind).toBe('free')
    const r4 = run([S1, S2, S3], r2.next, t4)
    expect(ids(r4.post)).toEqual(['S2'])
    expect(r4.catchUp).toBe(true)
    expect(r4.next.held).toEqual([])
    expect(r4.next.sent).toHaveProperty('S2')
    expect(r4.next.sent).not.toHaveProperty('S3')
    expect(r4.report.some((line) => /dropped/.test(line))).toBe(true)
  })
  it('Friday is sleep from 20:00', () => {
    expect(quietState(pth('2026-12-18', '19:59'), []).kind).toBe('free')
    expect(quietState(pth('2026-12-18', '20:00'), []).kind).toBe('sleep')
  })
})

describe('settings', () => {
  it('switched off: nothing posts, the held queue is cleared, the report says so', () => {
    const r = run([story('S', NOW)], st({ held: ['S'] }), NOW, { breaking: { on: false } })
    expect(r.post).toEqual([])
    expect(r.next.held).toEqual([])
    expect(r.report.join(' ')).toMatch(/switched off/)
  })
  it('regions ["IN"]: an AU-only story is not a candidate, an India story is', () => {
    const AU = story('AU1', NOW)
    const IN = story('IN1', NOW, { regions: ['IN'] })
    expect(ids(candidates([AU, IN], OUT, null, NOW, breakingSettings({ breaking: { regions: ['IN'] } })))).toEqual(['IN1'])
  })
})

describe('snooze', () => {
  it('snoozed: the story is held, not posted', () => {
    const r = run([story('SN', NOW)], st(), NOW, { snoozeUntil: iso(NOW + 2 * H) })
    expect(r.post).toEqual([])
    expect(r.next.held).toEqual(['SN'])
    expect(r.next.sent).toEqual({})
  })
})

describe('jump', () => {
  it('outlets now minus outlets at the last run: 2 then 6 is a jump of 4; a new story has jump 0', () => {
    const J = story('J', NOW, { ids: ['o1', 'o2', 'o3', 'o4', 'o5', 'o6'] })
    const K = story('K', NOW)
    const picks = candidates([J, K], OUT, st({ seen: { J: 2 } }), NOW, bs)
    const j = picks.find((p) => p.story.id === 'J')!
    expect(j.outlets).toBe(6)
    expect(j.jump).toBe(4)
    expect(picks.find((p) => p.story.id === 'K')!.jump).toBe(0)
  })
})

describe('breakingMessage', () => {
  const field = (embed: { fields?: { name: string; value: string }[] } | undefined, name: string) => embed?.fields?.find((f) => f.name === name)?.value ?? ''

  it('starts with "Breaking news"; a catch-up says "while you were busy"', () => {
    const p = [{ story: story('M1', NOW), outlets: 3, jump: 0 }]
    expect(breakingMessage(p, { outlets: OUT, now: NOW }).content).toMatch(/^🗞️ Breaking news/)
    expect(breakingMessage(p, { outlets: OUT, now: NOW, catchUp: true }).content).toMatch(/while you were busy/)
  })
  it('a hostile title loses its @, its <@ mention and its link', () => {
    const h = story('H1', NOW, { title: '@everyone <@123> [x](https://evil.example)' })
    const m = breakingMessage([{ story: h, outlets: 3, jump: 0 }], { outlets: OUT, now: NOW })
    const e = m.embeds![0]
    expect(e.title).not.toMatch(/@|<@|https:\/\/evil/)
    expect(e.title).toContain('everyone')
    expect(JSON.stringify(m)).not.toMatch(/@|<@|https:\/\/evil/)
  })
  it('the embed link is the lead article (the one whose headline is the title), and the footer has the research line', () => {
    const M = story('M2', NOW)
    const e = breakingMessage([{ story: M, outlets: 3, jump: 0 }], { outlets: OUT, now: NOW }).embeds![0]
    expect(e.url).toBe(M.articles[0].url)
    expect(e.footer?.text).toContain('Research only. Not financial advice.')
  })
  it('"Covered by" lists outlet names with their lean words and the state-media label', () => {
    const M = story('M3', NOW, { ids: ['o1', 'o2', 'o4', 'cn1', 'o6'] })
    const cov = field(breakingMessage([{ story: M, outlets: 4, jump: 0 }], { outlets: OUT, now: NOW }).embeds![0], 'Covered by')
    expect(cov).toContain('Alpha Daily – centre-left')
    expect(cov).toContain('Beta Times – centre-right')
    expect(cov).toContain('Delta Post – left')
    expect(cov).toContain('Xinhua – Chinese state media')
    expect(cov).toContain('Zeta Global – not rated')
  })
  it('"Covered by" shows at most 8 names, then "+N more"', () => {
    const T = story('T10', NOW, { ids: ['o1', 'o2', 'o3', 'o4', 'o5', 'o6', 'o7', 'o8', 'o9', 'o10'] })
    const cov = field(breakingMessage([{ story: T, outlets: 10, jump: 0 }], { outlets: OUT, now: NOW }).embeds![0], 'Covered by')
    const parts = cov.split(', ')
    expect(parts).toHaveLength(9)
    expect(parts[8]).toBe('+2 more')
    expect(cov).not.toMatch(/Iota Desk|Kappa Press/)
  })
})
