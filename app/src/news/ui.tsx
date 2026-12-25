// News building blocks: the far-left ↔ far-right bar, the bearish ↔ bullish bar, badges, cards.
// Neutral colours on purpose (no red/blue team colours); every dot names its outlet and rater.
import { memo, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { dotColumns, leanLabel, leanPoints, marketless, nearDots, nextTap, placeOf, sentimentLabel, sideless, slotOf, slotsFor, unclear, type Tap, type LeanPoint, type Outlet, type Read, type Story } from './core'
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

export function raterLine(o: Outlet): string {
  if (o.lean === null) return `${o.name}: ${o.raterLabel}`
  const upd = o.raterUpdated ? `, page updated ${new Date(o.raterUpdated).toLocaleDateString('en-AU', { month: 'short', year: 'numeric' })}` : ''
  return `${o.name}: ${o.raterLabel} (${leanLabel(o.lean)} ${signed(o.lean)}) · ${o.rater}${upd}${o.factual ? ` · factual reporting ${o.factual}` : ''}${o.questionable ? ' · listed as a questionable source' : ''}${o.stateMedia ? ` · ${o.stateMedia}, never counted toward Confirmed` : ''}`
}

interface BarDot {
  key: string
  value: number
  text: string
  /** colours and fading */
  look: string
}

/**
 * The scale both bars share: evenly spaced places with a small mark each (21 on a narrow phone, up to 81,
 * slotsFor). Dots at the same place stand in one straight column and the bar grows as tall as its tallest
 * column, so every dot is whole and none is hidden.
 */
function DotScale({ ends, label, dots, tapped, onTap, lg }: { ends: [string, string]; label?: string; dots: BarDot[]; tapped: string | null; onTap: (key: string, e: { detail: number; clientX: number; clientY: number }) => void; lg: boolean }) {
  const size = lg ? 9 : 7
  const track = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = track.current
    if (!el) return
    const fit = () => setWidth(el.clientWidth)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const SLOTS = slotsFor(width, size)
  const at = dotColumns(dots.map((d) => d.value), SLOTS)
  const step = size + 1
  const tallest = Math.max(1, ...at.map((p) => p.row + 1))
  const end = `shrink-0 leading-none text-faint ${lg ? 'text-[11px]' : 'text-[10px]'}`
  return (
    <div className="flex items-end gap-2" aria-label={label}>
      <span className={end}>{ends[0]}</span>
      <div className="relative flex-1" style={{ height: tallest * step + 2 }}>
        <div ref={track} className="absolute inset-y-0" style={{ left: size / 2, right: size / 2 }}>
          <span className="absolute -inset-x-1 h-[3px] rounded-full bg-gradient-to-r from-white/[0.10] via-white/[0.04] to-white/[0.10]" style={{ bottom: (size - 3) / 2 }} aria-hidden />
          <span
            className="absolute inset-x-0 h-[3px] border-r border-white/15"
            style={{ bottom: (size - 3) / 2, right: -0.5, left: -0.5, backgroundImage: 'linear-gradient(to right, rgb(255 255 255 / 0.15) 1px, transparent 1px)', backgroundSize: `${100 / (SLOTS - 1)}% 100%` }}
            aria-hidden
          />
          <span className="absolute bottom-0 left-1/2 w-px -translate-x-1/2 bg-white/25" style={{ height: size }} aria-hidden />
          {dots.map((d, i) => (
            <button
              type="button"
              key={`${d.key}-${i}`}
              title={d.text}
              aria-label={d.text}
              aria-pressed={tapped === d.key}
              onClick={(e) => { e.stopPropagation(); onTap(d.key, e) }}
              className={`absolute -translate-x-1/2 rounded-full border p-0 ${d.look} ${tapped === d.key ? 'z-[2] ring-2 ring-ink' : ''} ${lg ? 'h-[9px] w-[9px]' : 'h-[7px] w-[7px]'} pointer-coarse:after:absolute pointer-coarse:after:-inset-2 pointer-coarse:after:content-['']`}
              style={{ left: `${(at[i].slot / (SLOTS - 1)) * 100}%`, bottom: at[i].row * step }}
            />
          ))}
        </div>
      </div>
      <span className={end}>{ends[1]}</span>
    </div>
  )
}

/** A dot with nothing to place: it stands in the middle but is empty, so a solid dot there really means centre or neutral. */
const HOLLOW = 'border-mute bg-transparent'

/** The line under a bar: what a tapped dot says, and a chip at the end (kept off the bar so the dots have its full width). */
function BarNote({ children, chip, chipTitle }: { children: ReactNode; chip?: string | null; chipTitle?: string }) {
  return (
    <div className="flex items-start justify-between gap-2">
      <p className="m-0 text-[10px] leading-snug text-faint">{children}</p>
      {chip && <span className="shrink-0 rounded-full border border-rule-2 px-1.5 text-[10px] leading-4 text-faint" title={chipTitle}>{chip}</span>}
    </div>
  )
}

const BASIS_TEXT: Record<Read['basis'], string> = { page: 'the full article', opening: 'the opening and ending of the article', text: 'the headline and description', headline: 'the headline only' }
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

/** What a tapped dot says: where it stands, the article's own score and its outlet's, why, and what Claude read. */
export function readLine(o: Outlet, r: Read): string {
  const at = placeOf(r, o)
  const where = sideless(r)
    ? 'No political side'
    : unclear(r) && o.lean !== null
      ? `No clear lean in the article, so it stands where its outlet usually does: ${leanLabel(at)} (${signed(at)})`
      : `${leanLabel(at)} (${signed(at)})${o.lean === null ? '' : ` · article ${signed(r.lean)}, outlet usually ${signed(o.lean)}`}`
  return `${o.name}: ${where} · ${r.leanWhy.replace(/[.\s]+$/, '')} · Claude’s read of ${BASIS_TEXT[r.basis]}${o.questionable ? ' · outlet listed as a questionable source' : ''}${o.stateMedia ? ` · ${o.stateMedia}` : ''}`
}

/**
 * Far left ↔ far right: where each ARTICLE stands, by Claude's read of it mixed with its outlet's rating (cyan; hollow
 * when it has no political side; grey, at its outlet's usual position, when Claude read it and found no clear lean).
 * An article not read yet has no dot: the "Not read yet" chip counts it (Sahaj, 26 Dec 2026).
 * The friend's Dashboard has no reads (nothing Claude writes is shared): its dots stay the outlets' ratings.
 */
export const LeanBar = memo(function LeanBar({ story, outlets, size = 'sm' }: { story: Pick<Story, 'articles'>; outlets: Map<string, Outlet>; size?: 'sm' | 'lg' }) {
  const reads = useReads()
  const all = leanPoints(story, outlets, reads)
  const points = IS_JARVIS ? all.points.filter((p) => p.read) : all.points
  const unrated = IS_JARVIS ? [] : all.unrated
  const waiting = IS_JARVIS ? story.articles.filter((a) => !reads.has(a.url) && outlets.has(a.outlet)) : []
  const { tapped, onTap, more } = useDotTaps(points.map((p) => ({ key: p.key, value: slotOf(p.value) / 10 - 1 })))
  const text = (p: LeanPoint) => (p.read ? readLine(p.outlet, p.read) : raterLine(p.outlet))
  // left to right; in one column the articles with a clear lean stand at the bottom, then the grey ones
  const sorted = [...points].sort((a, b) => slotOf(a.value) - slotOf(b.value) || Number(a.grey) - Number(b.grey) || a.value - b.value)
  const raters = [...new Set(sorted.filter((p) => !p.read).flatMap((d) => d.outlet.rater.replace(/, averaged$/, '').split(' and ')))].join(' and ')
  const shown = sorted.find((p) => p.key === tapped)
  const caption = !IS_JARVIS
    ? `Rated by ${raters || 'no rater'} · tap a dot for its rating`
    : points.length
      ? `Cyan = Claude’s read of the article, mixed with its outlet’s usual position${points.some((p) => p.grey) ? ' · grey = read, no clear lean, so at its outlet’s usual position' : ''}${points.some((p) => p.hollow) ? ' · hollow = no political side' : ''} · tap a dot for why`
      : waiting.length
        ? 'Not read yet: Claude reads the news at about 7am, 1:30pm, 5:15pm and 9:15pm'
        : 'No outlet here can be placed'
  return (
    <div className="flex flex-col gap-1">
      <DotScale
        ends={['Far left', 'Far right']}
        label={`Left or right: ${sorted.map(text).join('; ')}${unrated.length ? `; not rated: ${unrated.map((u) => u.name).join(', ')}` : ''}${waiting.length ? `; not read yet: ${waiting.length}` : ''}`}
        dots={sorted.map((d) => ({
          key: d.key, value: d.value, text: text(d),
          look: d.hollow ? HOLLOW : d.read && !d.grey ? 'border-night bg-arc-hot' : !d.read && (d.outlet.questionable || d.outlet.stateMedia) ? HOLLOW : 'border-night bg-[#c9cad4]',
        }))}
        tapped={tapped}
        onTap={onTap}
        lg={size === 'lg'}
      />
      <BarNote
        chip={waiting.length ? `Not read yet ${waiting.length}` : unrated.length ? `Not rated ${unrated.length}` : null}
        chipTitle={waiting.length ? waiting.map((a) => `${outlets.get(a.outlet)?.name}: ${a.headline}`).join('\n') : unrated.map((u) => `${u.name}: ${u.raterLabel}`).join('\n')}
      >{shown ? more + text(shown) : caption}</BarNote>
    </div>
  )
})

/**
 * Bearish ↔ bullish: one dot per article, each saying who scored it. Alpha Vantage's scores when it
 * has them; otherwise Claude's read of the article (cyan) and, for every article Claude has not
 * scored, the plain-code word check (grey), so a story is never left without dots between
 * Claude's reads (about 7am, 1:30pm, 5:15pm and 9:15pm). Mixed scorers are said in the chip and caption, never silently.
 */
export const SentimentBar = memo(function SentimentBar({ story, outlets, claude, size = 'sm' }: { story: Pick<Story, 'articles'>; outlets: Map<string, Outlet>; claude?: { score: number; reason?: string | null } | null; size?: 'sm' | 'lg' }) {
  const meta = useNewsMeta()
  const perUrl = useClaudeByUrl()
  const reads = useReads()
  const av = story.articles.filter((a) => a.sentimentBy === 'alphavantage' && typeof a.sentiment === 'number')
  const name = (id: string) => outlets.get(id)?.name ?? id
  type Pt = { k: string; v: number; t: string; who: 'av' | 'claude' | 'words'; hollow?: boolean }
  const pts: Pt[] = av.length
    ? av.map((a) => ({ k: a.url, v: a.sentiment as number, who: 'av', t: `${name(a.outlet)}: ${a.sentimentLabel ?? sentimentLabel(a.sentiment as number)} (${(a.sentiment as number).toFixed(2)}) · scored by Alpha Vantage` }))
    : story.articles.map((a): Pt => {
        const r = reads.get(a.url)
        if (r && typeof r.sentiment === 'number') return { k: a.url, v: r.sentiment, who: 'claude', hollow: marketless(r), t: `${name(a.outlet)}: ${marketless(r) ? 'No market news in it' : `${sentimentLabel(r.sentiment)} (${signed(r.sentiment)})`}${r.sentimentWhy ? ` · ${r.sentimentWhy.replace(/[.\s]+$/, '')}` : ''} · Claude’s read of ${BASIS_TEXT[r.basis]}` }
        const c = perUrl.get(a.url) // older files: scores inside the summary
        if (c) return { k: a.url, v: c.score, who: 'claude', t: `${name(a.outlet)}: ${sentimentLabel(c.score)} (${c.score.toFixed(2)}) · Claude’s read of this article` }
        const w = wordScore(a.headline, a.description)
        const words = [w.up.length ? `up: ${w.up.join(', ')}` : '', w.down.length ? `down: ${w.down.join(', ')}` : ''].filter(Boolean).join('; ')
        if (!words) return { k: a.url, v: 0, who: 'words', hollow: true, t: `${name(a.outlet)}: Not read yet, and the word check found no clear market words` }
        return { k: a.url, v: w.score, who: 'words', t: `${name(a.outlet)}: ${sentimentLabel(w.score)} (${w.score.toFixed(2)}) · word check (${words})` }
      })
  // Claude's one read of the whole story, when it did not score the articles one by one
  if (!av.length && claude && !pts.some((p) => p.who === 'claude')) pts.unshift({ k: 'claude', v: claude.score, who: 'claude', t: `Claude's read: ${sentimentLabel(claude.score)} (${claude.score.toFixed(2)})${claude.reason ? ` · ${claude.reason}` : ''}` })
  const { tapped, onTap, more } = useDotTaps(pts.map((p) => ({ key: p.k, value: slotOf(p.v) / 10 - 1 })))
  const hasClaude = pts.some((p) => p.who === 'claude')
  const hasWords = pts.some((p) => p.who === 'words')
  const by = av.length ? 'Alpha Vantage' : hasClaude && hasWords ? 'Claude + word check' : hasClaude ? 'Claude’s read' : hasWords ? 'Word check' : null
  const shown = pts.find((p) => p.k === tapped)
  return (
    <div className="flex flex-col gap-1">
      <DotScale
        ends={['Bearish', 'Bullish']}
        label={pts.length ? `Market tone by source: ${pts.map((p) => p.t).join('; ')}` : undefined}
        dots={pts.map((p) => ({ key: p.k, value: p.v, text: p.t, look: p.hollow ? HOLLOW : `border-night ${p.who === 'claude' ? 'bg-arc-hot' : 'bg-[#c9cad4]'}` }))}
        tapped={tapped}
        onTap={onTap}
        lg={size === 'lg'}
      />
      <BarNote chip={by ?? 'No score yet'} chipTitle={by ? `Scored by ${by}` : noScoreWhy(meta, (iso) => asOfLabel(iso))}>
        {pts.length > 0 && (shown ? more + shown.t : `${hasClaude && hasWords ? 'Cyan = Claude’s read, grey = word check' : `Scored by ${by}`}${pts.some((p) => p.hollow) ? ', hollow = nothing to score' : ''} · tap a dot for its source`)}
      </BarNote>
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
