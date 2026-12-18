// Breaking-news pings for Discord #breaking-news (Sahaj, 18 Dec 2026). Plain code, no model, no advice words.
// Runs inside the news job (every 2 h, 06:07–22:07 Perth) right after news/stories.json is written.
// A story pings when it is serious (politics, elections, economy, conflict, courts, disaster, health) and about
// India, Australia or the USA, and 3+ different outlets cover it (state media not counted). At most
// PER_RUN a run and PER_DAY a Perth day, each story once. Quiet hours (quiet.ts) hold them for one catch-up
// message at the next free time; held stories older than HOLD_MAX_H are dropped. The first run ever only
// remembers what is there, so it never floods the channel with yesterday's news.
import { cleanText, safeUrl, isSnoozed, type AlertSettings } from './alerts'
import { todayPerth } from './dates'
import type { Embed, WebhookMessage } from './discord'
import { perthLabel, type Quiet } from './quiet'
import { SPORT_CELEB, type Outlet, type Region, type Story, type Topic } from '../news/core'

export const MIN_OUTLETS = 3
export const PER_RUN = 3
export const PER_DAY = 5
/** a story counts only while its newest article is this fresh */
export const FRESH_H = 6
/** a held story is dropped when its newest article is older than this at release */
export const HOLD_MAX_H = 12
const SERIOUS: Topic[] = ['politics', 'elections', 'economy', 'conflict', 'courts', 'disaster', 'health']
export const BREAKING_REGIONS = ['IN', 'AU', 'US'] as const
export type BreakingRegion = (typeof BREAKING_REGIONS)[number]
const REGION_NAME: Record<BreakingRegion, string> = { IN: 'India', AU: 'Australia', US: 'USA' }

/** alerts/settings.json → breaking (missing = on, all three regions) */
export interface BreakingSettings {
  on: boolean
  regions: BreakingRegion[]
}
export const breakingSettings = (s: AlertSettings | null | undefined): BreakingSettings => ({
  on: s?.breaking?.on ?? true,
  regions: (s?.breaking?.regions ?? [...BREAKING_REGIONS]).filter((r): r is BreakingRegion => (BREAKING_REGIONS as readonly string[]).includes(r)),
})

/** alerts/breaking.json, written by the news job only */
export interface BreakingState {
  /** story id → when it was pinged (kept 3 days) */
  sent: Record<string, string>
  /** story id → outlets counted at the last run (for "gaining traction") */
  seen: Record<string, number>
  /** found in quiet time: story ids, sent at the next free time */
  held: string[]
  /** Perth day of `today` */
  day: string
  /** pings already sent that Perth day */
  today: number
  updated: string
}

export interface Pick {
  story: Story
  outlets: number
  /** outlets added since the last run (0 for a story not seen before) */
  jump: number
}

const H = 3600_000
const counted = (s: Story, outlets: Map<string, Outlet>) => new Set(s.articles.filter((a) => !outlets.get(a.outlet)?.stateMedia).map((a) => a.outlet)).size

/** Stories that would ping now, best first (more outlets, then a bigger jump, then newer). */
export function candidates(stories: Story[], outlets: Map<string, Outlet>, state: BreakingState | null, now: number, settings: BreakingSettings): Pick[] {
  const sent = state?.sent ?? {}
  const seen = state?.seen ?? {}
  const out: Pick[] = []
  for (const s of stories) {
    if (sent[s.id] || (state?.held ?? []).includes(s.id)) continue
    if (!SERIOUS.includes(s.topic) || s.badges.includes('Opinion')) continue
    // sport and celebrity never ping, even when a word like "forfeit" or "court" makes it look serious
    if (s.articles.filter((a) => SPORT_CELEB.test(a.headline)).length * 2 >= s.articles.length || SPORT_CELEB.test(s.title)) continue
    if (!s.regions.some((r: Region) => (settings.regions as string[]).includes(r))) continue
    if (now - Date.parse(s.last) > FRESH_H * H) continue
    const n = counted(s, outlets)
    if (n < MIN_OUTLETS) continue
    out.push({ story: s, outlets: n, jump: seen[s.id] === undefined ? 0 : Math.max(0, n - seen[s.id]) })
  }
  return out.sort((a, b) => b.outlets - a.outlets || b.jump - a.jump || (a.story.last < b.story.last ? 1 : -1))
}

export interface Decision {
  /** stories to post now (fresh ones and released held ones), best first */
  post: Pick[]
  /** true when `post` includes stories that waited through quiet time */
  catchUp: boolean
  next: BreakingState
  report: string[]
}

/** What to send, hold or drop this run. `quiet` is quietState(now). */
export function decideBreaking(o: { stories: Story[]; outlets: Map<string, Outlet>; state: BreakingState | null; now: number; quiet: Quiet; settings: AlertSettings | null }): Decision {
  const { stories, outlets, now, quiet } = o
  // every field may be missing in a hand-made or older file
  const state: BreakingState | null = o.state ? { sent: {}, seen: {}, held: [], day: '', today: 0, updated: '', ...(o.state as Partial<BreakingState>) } : null
  const nowIso = new Date(now).toISOString()
  const day = todayPerth(new Date(now))
  const bs = breakingSettings(o.settings)
  const report: string[] = []
  const seen = Object.fromEntries(stories.map((s) => [s.id, counted(s, outlets)]))
  const keepSent = Object.fromEntries(Object.entries(state?.sent ?? {}).filter(([, t]) => now - Date.parse(t) < 72 * H))
  const base = { sent: keepSent, seen, day, today: state?.day === day ? state.today : 0, updated: nowIso }

  // the first run ever: remember, do not send
  if (!state) return { post: [], catchUp: false, next: { ...base, held: [] }, report: ['first run: remembered the current stories, sent nothing'] }
  if (!bs.on || !bs.regions.length) return { post: [], catchUp: false, next: { ...base, held: [] }, report: ['breaking news is switched off in Settings → Alerts'] }

  const byId = new Map(stories.map((s) => [s.id, s]))
  const fresh = candidates(stories, outlets, state, now, bs)
  const heldStill: Pick[] = []
  for (const id of state.held) {
    const s = byId.get(id)
    if (!s) report.push(`held ${id}: no longer in the news`)
    else if (now - Date.parse(s.last) > HOLD_MAX_H * H) report.push(`held "${s.title.slice(0, 60)}": older than ${HOLD_MAX_H} h, dropped`)
    else heldStill.push({ story: s, outlets: seen[id] ?? 0, jump: 0 })
  }

  const snoozed = isSnoozed(o.settings, now)
  if (quiet.kind !== 'free' || snoozed) {
    const held = [...heldStill, ...fresh].map((p) => p.story.id)
    if (fresh.length) report.push(`${fresh.length} found while ${snoozed ? 'snoozed' : quiet.kind}: held until ${perthLabel(quiet.until)}`)
    return { post: [], catchUp: false, next: { ...base, held }, report }
  }

  const room = Math.max(0, Math.min(PER_RUN + (heldStill.length ? PER_DAY : 0), PER_DAY - base.today))
  const all = [...heldStill, ...fresh].sort((a, b) => b.outlets - a.outlets || b.jump - a.jump)
  const post = all.slice(0, room)
  for (const p of all.slice(room)) report.push(`"${p.story.title.slice(0, 60)}": not sent (${base.today + post.length >= PER_DAY ? `${PER_DAY} a day reached` : `${PER_RUN} a run`})`)
  const sent = { ...keepSent, ...Object.fromEntries(post.map((p) => [p.story.id, nowIso])) }
  return { post, catchUp: post.some((p) => state.held.includes(p.story.id)), next: { ...base, sent, held: [], today: base.today + post.length }, report }
}

const leanWord = (l: number | null | undefined) => (l === null || l === undefined ? 'not rated' : Math.abs(l) < 0.15 ? 'centre' : `${Math.abs(l) >= 0.5 ? '' : 'centre-'}${l < 0 ? 'left' : 'right'}`)

/** One message: a line on top, one embed per story. Feed text is cleaned (no mentions, links or markup). */
export function breakingMessage(post: Pick[], o: { outlets: Map<string, Outlet>; summary?: (id: string) => string | null | undefined; catchUp?: boolean; now: number }): WebhookMessage {
  const embeds: Embed[] = post.map((p) => {
    const s = p.story
    const names = [...new Set(s.articles.map((a) => a.outlet))].map((id) => o.outlets.get(id)).filter((x): x is Outlet => !!x)
    const lead = s.articles.find((a) => a.headline === s.title) ?? s.articles[s.articles.length - 1]
    const desc = o.summary?.(s.id) ?? s.articles.find((a) => a.description)?.description ?? null
    const regions = s.regions.filter((r): r is BreakingRegion => (BREAKING_REGIONS as readonly string[]).includes(r)).map((r) => REGION_NAME[r])
    return {
      title: cleanText(s.title, 250),
      ...(safeUrl(lead?.url) ? { url: safeUrl(lead?.url)! } : {}),
      ...(desc ? { description: cleanText(desc, 600) } : {}),
      fields: [
        { name: 'Where', value: regions.join(', ') || 'World', inline: true },
        { name: 'Outlets', value: `${p.outlets}${p.jump >= 3 ? ` (▲${p.jump} since the last check)` : ''}`, inline: true },
        { name: 'Covered by', value: cleanText(names.slice(0, 8).map((x) => `${x.name} – ${x.stateMedia ? x.stateMedia : leanWord(x.lean)}`).join(', ') + (names.length > 8 ? `, +${names.length - 8} more` : ''), 1000) },
      ],
      footer: { text: `First seen ${perthLabel(Date.parse(s.first))} Perth · Research only. Not financial advice.` },
    }
  })
  const n = post.length
  return { content: o.catchUp ? `🗞️ Breaking news while you were busy (${n})` : `🗞️ Breaking news${n > 1 ? ` (${n})` : ''}`, embeds }
}
