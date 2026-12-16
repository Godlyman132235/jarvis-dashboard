// News building blocks: the far-left ↔ far-right bar, the bearish ↔ bullish bar, badges, cards.
// Neutral colours on purpose (no red/blue team colours); every dot names its outlet and rater.
import { memo, useRef, useState } from 'react'
import { leanLabel, leanPoints, nearDots, nextTap, sentimentLabel, type Tap, type LeanPoint, type Outlet, type Read, type Story } from './core'
import { asOfLabel } from '../lib/market'
import { noScoreWhy, useClaudeByUrl, useNewsMeta, useReads, useSummary } from './data'
import { IS_JARVIS } from '../edition'
import { wordScore } from './wordScore'

export const TOPIC_LABEL: Record<Story['topic'], string> = {
  politics: 'Politics & policy', elections: 'Elections', conflict: 'Conflict & geopolitics', disaster: 'Disasters', economy: 'Economy', health: 'Public health', courts: 'Courts', other: 'Other',
}

const perth = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Perth', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
export function ago(iso: string, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - Date.parse(iso)) / 60000))
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  return perth.format(new Date(iso)).replace(/\s(am|pm)/i, '$1')
}

const leanWord = (l: number) => (l <= -0.85 ? 'Far left' : l <= -0.5 ? 'Left' : l < 0 ? 'Lean left' : l === 0 ? 'Centre' : l < 0.5 ? 'Lean right' : l < 0.85 ? 'Right' : 'Far right')

export function raterLine(o: Outlet): string {
  if (o.lean === null) return `${o.name}: ${o.raterLabel}`
  const upd = o.raterUpdated ? `, page updated ${new Date(o.raterUpdated).toLocaleDateString('en-AU', { month: 'short', year: 'numeric' })}` : ''
  return `${o.name}: ${o.raterLabel} (${leanWord(o.lean)}) · ${o.rater}${upd}${o.factual ? ` · factual reporting ${o.factual}` : ''}${o.questionable ? ' · listed as a questionable source' : ''}`
}

/** Dots at the same spot stack upwards (at most 3 high; the bar's label lists every outlet). */
function stack(values: number[], step = 0.06): number[] {
  const rows: number[] = []
  const placed: { v: number; r: number }[] = []
  for (const v of values) {
    let r = 0
    while (r < 2 && placed.some((p) => p.r === r && Math.abs(p.v - v) < step)) r++
    placed.push({ v, r })
    rows.push(r)
  }
  return rows
}

const BASIS_TEXT: Record<Read['basis'], string> = { page: 'the full article', text: 'the headline and description', headline: 'the headline only' }
const signed = (x: number) => `${x < 0 ? '−' : x > 0 ? '+' : ''}${Math.abs(x).toFixed(2)}`

/** Which dot is described, and "2 of 5 here · tap again for the next" when dots cover each other. */
function useDotTaps(dots: { key: string; value: number }[]) {
  const [tap, setTap] = useState<Tap | null>(null)
  const spot = useRef({ x: -99, y: -99 })
  const ring = tap ? nearDots(dots, tap.anchor) : []
  const i = tap ? ring.indexOf(tap.at) : -1
  return {
    tapped: i < 0 ? null : tap!.at,
    onTap: (key: string, e: { detail: number; clientX: number; clientY: number }) => {
      // a finger on the same spot means "the next one", whichever dot of the pile is on top now (detail 0 = keyboard)
      const same = !!tap && e.detail > 0 && Math.hypot(e.clientX - spot.current.x, e.clientY - spot.current.y) < 8
      spot.current = { x: e.clientX, y: e.clientY }
      setTap(nextTap(dots, tap, same ? tap.anchor : key))
    },
    more: ring.length > 1 && i >= 0 ? `${i + 1} of ${ring.length} here${i + 1 < ring.length ? ', tap again for the next' : ''} · ` : '',
  }
}

/** What a tapped dot says: where the article sits, why, and what Claude read. */
export function readLine(o: Outlet, r: Read): string {
  return `${o.name}: ${leanLabel(r.lean)} (${signed(r.lean)}) · ${r.leanWhy.replace(/[.\s]+$/, '')} · Claude’s read of ${BASIS_TEXT[r.basis]}${o.questionable ? ' · outlet listed as a questionable source' : ''}`
}

/**
 * Far left ↔ far right: where each ARTICLE sits, by Claude's read of it (cyan). An article not read yet
 * shows as a faded dot at its outlet's usual position, and says so. Unrated outlets go in a chip.
 * The friend's Dashboard has no reads (nothing Claude writes is shared): its dots stay the outlets' ratings.
 */
export const LeanBar = memo(function LeanBar({ story, outlets, size = 'sm' }: { story: Pick<Story, 'articles'>; outlets: Map<string, Outlet>; size?: 'sm' | 'lg' }) {
  const reads = useReads()
  const { points, unrated } = leanPoints(story, outlets, reads)
  const { tapped, onTap, more } = useDotTaps(points)
  const text = (p: LeanPoint) => (p.read ? readLine(p.outlet, p.read) : `${raterLine(p.outlet)}${IS_JARVIS ? ' · article not read yet, so this is the outlet’s usual position' : ''}`)
  const sorted = [...points].sort((a, b) => a.value - b.value)
  const rows = stack(sorted.map((d) => d.value))
  const lg = size === 'lg'
  const h = lg ? 10 + Math.max(0, ...rows) * 9 : 4 + Math.max(0, ...rows) * 6
  const nRead = points.filter((p) => p.read).length
  const raters = [...new Set(sorted.filter((p) => !p.read).map((d) => d.outlet.rater))].join(', ')
  const shown = sorted.find((p) => p.key === tapped)
  const caption = !IS_JARVIS
    ? `Rated by ${raters || 'no rater'} · tap a dot for its rating`
    : nRead && nRead === points.length
      ? 'Claude’s read of each article · tap a dot for why'
      : nRead
        ? 'Cyan = Claude’s read of the article, faded = outlet’s usual position, not read yet · tap a dot'
        : points.length
          ? `Not read yet: faded dots are each outlet’s usual position (${raters}) · tap a dot`
          : 'Not read yet, and no rating for this outlet'
  return (
    <div className="flex flex-col gap-0.5">
    <div className="flex items-center gap-2" aria-label={`Left or right: ${sorted.map(text).join('; ')}${unrated.length ? `; not rated: ${unrated.map((u) => u.name).join(', ')}` : ''}`}>
      <span className={`shrink-0 text-faint ${lg ? 'text-[11px]' : 'text-[10px]'}`}>Far left</span>
      <div className="relative flex-1" style={{ height: h + (lg ? 10 : 6) }}>
        <span className="absolute inset-x-0 bottom-[3px] h-[3px] rounded-full bg-gradient-to-r from-white/[0.10] via-white/[0.04] to-white/[0.10]" />
        <span className="absolute bottom-0 left-1/2 h-[9px] w-px -translate-x-1/2 bg-white/25" aria-hidden />
        {sorted.map((d, i) => (
          <button
            type="button"
            key={d.key}
            title={text(d)}
            aria-label={text(d)}
            onClick={(e) => { e.stopPropagation(); onTap(d.key, e) }}
            className={`absolute -translate-x-1/2 rounded-full border p-0 ${d.read ? `${tapped === d.key ? '' : 'z-[1]'} border-night bg-arc-hot` : d.outlet.questionable ? 'border-mute bg-transparent' : 'border-night bg-[#c9cad4]'} ${!d.read && IS_JARVIS && tapped !== d.key ? 'opacity-45' : ''} ${tapped === d.key ? 'z-[2] ring-2 ring-ink' : ''} ${lg ? 'h-[9px] w-[9px]' : 'h-[7px] w-[7px]'} pointer-coarse:after:absolute pointer-coarse:after:-inset-2 pointer-coarse:after:content-['']`}
            style={{ left: `${((d.value + 1) / 2) * 100}%`, bottom: (lg ? 0 : 1) + rows[i] * (lg ? 9 : 6) }}
          />
        ))}
      </div>
      <span className={`shrink-0 text-faint ${lg ? 'text-[11px]' : 'text-[10px]'}`}>Far right</span>
      {unrated.length > 0 && (
        <span className="shrink-0 rounded-full border border-rule-2 px-1.5 text-[10px] leading-4 text-faint" title={unrated.map((u) => `${u.name}: ${u.raterLabel}`).join('\n')}>
          Not rated {unrated.length}
        </span>
      )}
    </div>
    <p className="m-0 text-[10px] leading-snug text-faint">{shown ? more + text(shown) : caption}</p>
    </div>
  )
})

/**
 * Bearish ↔ bullish: one dot per article, each saying who scored it. Alpha Vantage's scores when it
 * has them; otherwise Claude's read of the article (cyan) and, for every article Claude has not
 * scored, the plain-code word check (grey), so a story is never left without dots between
 * Claude's reads (7:00am and 1:30pm). Mixed scorers are said in the chip and caption, never silently.
 */
export const SentimentBar = memo(function SentimentBar({ story, outlets, claude, size = 'sm' }: { story: Pick<Story, 'articles'>; outlets: Map<string, Outlet>; claude?: { score: number; reason?: string | null } | null; size?: 'sm' | 'lg' }) {
  const meta = useNewsMeta()
  const perUrl = useClaudeByUrl()
  const reads = useReads()
  const av = story.articles.filter((a) => a.sentimentBy === 'alphavantage' && typeof a.sentiment === 'number')
  const lg = size === 'lg'
  const name = (id: string) => outlets.get(id)?.name ?? id
  type Pt = { k: string; v: number; t: string; who: 'av' | 'claude' | 'words' }
  const pts: Pt[] = av.length
    ? av.map((a) => ({ k: a.url, v: a.sentiment as number, who: 'av', t: `${name(a.outlet)}: ${a.sentimentLabel ?? sentimentLabel(a.sentiment as number)} (${(a.sentiment as number).toFixed(2)}) · scored by Alpha Vantage` }))
    : story.articles.map((a): Pt => {
        const r = reads.get(a.url)
        if (r && typeof r.sentiment === 'number') return { k: a.url, v: r.sentiment, who: 'claude', t: `${name(a.outlet)}: ${sentimentLabel(r.sentiment)} (${signed(r.sentiment)})${r.sentimentWhy ? ` · ${r.sentimentWhy.replace(/[.\s]+$/, '')}` : ''} · Claude’s read of ${BASIS_TEXT[r.basis]}` }
        const c = perUrl.get(a.url) // older files: scores inside the summary
        if (c) return { k: a.url, v: c.score, who: 'claude', t: `${name(a.outlet)}: ${sentimentLabel(c.score)} (${c.score.toFixed(2)}) · Claude’s read of this article` }
        const w = wordScore(a.headline, a.description)
        const words = [w.up.length ? `up: ${w.up.join(', ')}` : '', w.down.length ? `down: ${w.down.join(', ')}` : ''].filter(Boolean).join('; ')
        return { k: a.url, v: w.score, who: 'words', t: `${name(a.outlet)}: ${sentimentLabel(w.score)} (${w.score.toFixed(2)}) · word check (${words || 'no clear market words'})` }
      })
  // Claude's one read of the whole story, when it did not score the articles one by one
  if (!av.length && claude && !pts.some((p) => p.who === 'claude')) pts.unshift({ k: 'claude', v: claude.score, who: 'claude', t: `Claude's read: ${sentimentLabel(claude.score)} (${claude.score.toFixed(2)})${claude.reason ? ` · ${claude.reason}` : ''}` })
  const { tapped, onTap, more } = useDotTaps(pts.map((p) => ({ key: p.k, value: p.v })))
  const hasClaude = pts.some((p) => p.who === 'claude')
  const hasWords = pts.some((p) => p.who === 'words')
  const by = av.length ? 'Alpha Vantage' : hasClaude && hasWords ? 'Claude + word check' : hasClaude ? 'Claude’s read' : hasWords ? 'Word check' : null
  const rows = stack(pts.map((p) => p.v))
  const h = (lg ? 10 : 4) + Math.max(0, ...rows) * (lg ? 9 : 6)
  const shown = pts.find((p) => p.k === tapped)
  return (
    <div className="flex flex-col gap-0.5">
    <div className="flex items-center gap-2" aria-label={pts.length ? `Market tone by source: ${pts.map((p) => p.t).join('; ')}` : undefined}>
      <span className={`shrink-0 text-faint ${lg ? 'text-[11px]' : 'text-[10px]'}`}>Bearish</span>
      <div className="relative flex-1" style={{ height: h + (lg ? 10 : 6) }}>
        <span className="absolute inset-x-0 bottom-[3px] h-[3px] rounded-full bg-gradient-to-r from-white/[0.10] via-white/[0.04] to-white/[0.10]" />
        <span className="absolute bottom-0 left-1/2 h-[9px] w-px -translate-x-1/2 bg-white/25" aria-hidden />
        {pts.map((p, i) => (
          <button
            type="button"
            key={`${p.k}-${i}`}
            title={p.t}
            aria-label={p.t}
            aria-pressed={tapped === p.k}
            onClick={(e) => { e.stopPropagation(); onTap(p.k, e) }}
            className={`absolute -translate-x-1/2 rounded-full border border-night p-0 ${p.who === 'claude' ? 'bg-arc-hot' : 'bg-[#c9cad4]'} ${tapped === p.k ? 'z-[2] ring-2 ring-ink' : ''} ${lg ? 'h-[9px] w-[9px]' : 'h-[7px] w-[7px]'} pointer-coarse:after:absolute pointer-coarse:after:-inset-2 pointer-coarse:after:content-['']`}
            style={{ left: `${((p.v + 1) / 2) * 100}%`, bottom: (lg ? 0 : 1) + rows[i] * (lg ? 9 : 6) }}
          />
        ))}
      </div>
      <span className={`shrink-0 text-faint ${lg ? 'text-[11px]' : 'text-[10px]'}`}>Bullish</span>
      <span className="shrink-0 rounded-full border border-rule-2 px-1.5 text-[10px] leading-4 text-faint" title={by ? `Scored by ${by}` : noScoreWhy(meta, (iso) => asOfLabel(iso))}>
        {by ?? 'No score yet'}
      </span>
    </div>
    {pts.length > 0 && (
      <p className="m-0 text-[10px] leading-snug text-faint">
        {shown ? more + shown.t : `${hasClaude && hasWords ? 'Cyan = Claude’s read, grey = word check' : `Scored by ${by}`} · tap a dot for its source`}
      </p>
    )}
    </div>
  )
})

const BADGE_HELP: Record<string, string> = {
  Confirmed: '3 or more outlets, including outlets on both sides of centre (questionable sources and opinion pieces not counted)',
  'Single-source': 'Only one outlet so far: treat it as a claim, not a fact',
  'Blind-spot': '80% or more of the rated outlets covering it are on one side',
  Opinion: 'Opinion or editorial pieces only',
}

export function Badges({ story }: { story: Story }) {
  if (!story.badges.length) return null
  return (
    <span className="inline-flex flex-wrap gap-1">
      {story.badges.map((b) => (
        <span key={b} title={BADGE_HELP[b]} className={`rounded-full px-1.5 text-[10px] leading-[16px] ${b === 'Confirmed' ? 'border border-ink/30 text-ink' : 'border border-rule-2 text-mute'}`}>
          {b === 'Confirmed' ? '✓ Confirmed' : b === 'Blind-spot' ? `Blind spot: ${story.blindSide === 'left' ? 'mostly left' : 'mostly right'}` : b}
        </span>
      ))}
    </span>
  )
}

export function outletCount(s: Story): number {
  return new Set(s.articles.map((a) => a.outlet)).size
}

/** Apple News-style card: title, short summary (or the feed's own description), time, outlet count, bar. */
export const StoryCard = memo(function StoryCard({ story, outlets, onOpen, lead = false, compact = false }: { story: Story; outlets: Map<string, Outlet>; onOpen: (id: string) => void; lead?: boolean; compact?: boolean }) {
  const sum = useSummary(story.id)
  const desc = sum?.short ?? story.articles.find((a) => a.description)?.description ?? null
  const n = outletCount(story)
  const claude = sum && typeof sum.sentiment === 'number' ? { score: sum.sentiment, reason: sum.sentimentReason } : null
  return (
    <article className={`group relative flex flex-col gap-1.5 ${compact ? 'py-2.5' : 'rounded-[12px] border border-rule bg-white/[0.015] p-3.5 hover:border-rule-2'} `}>
      <button onClick={() => onOpen(story.id)} className="text-left">
        <h3 className={`m-0 font-medium tracking-[-0.01em] text-ink group-hover:text-white ${lead ? 'text-[20px] leading-[1.25]' : compact ? 'text-[13.5px] leading-snug' : 'text-[15px] leading-snug'}`}>{story.title}</h3>
      </button>
      {desc && !compact && <p className={`m-0 text-mute ${lead ? 'text-[14px] leading-relaxed' : 'line-clamp-3 text-[12.5px] leading-relaxed'}`}>{desc}{!sum && <span className="text-faint"> · from the feed</span>}</p>}
      <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-faint ${lead ? 'mt-auto pt-2' : ''}`}>
        <span>{ago(story.last)}</span>
        <span aria-hidden>·</span>
        <span>{n} outlet{n === 1 ? '' : 's'}</span>
        {story.tickers.length > 0 && <span className="num text-mute">{story.tickers.map((t) => t.replace(/\.AX$/, '')).join(' ')}</span>}
        <Badges story={story} />
      </div>
      {story.section === 'finance' ? <SentimentBar story={story} outlets={outlets} claude={claude} /> : <LeanBar story={story} outlets={outlets} />}
    </article>
  )
})
