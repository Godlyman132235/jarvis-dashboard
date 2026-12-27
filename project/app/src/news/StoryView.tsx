// Story page: long summary, how each side frames it, the full source bar with rater names,
// and every outlet's headline linking to the original. Opens over whatever page is showing.
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useSyncExternalStore } from 'react'
import { Close } from '../ui/icons'
import { useReducedMotionSafe } from '../ui/motion'
import { usePopupOpen } from '../ui/popup'
import { leanLabel, placeOf, sentimentLabel, sideless, unclear, type Outlet, type Story } from './core'
import { useNews, useReads, useSummary } from './data'
import { isPaywalled } from './paywall'
import { placeLabel } from './where'
import { ago, Badges, LeanBar, outletCount, raterLine, readLine, SentimentBar, TOPIC_LABEL } from './ui'
import { flyTo } from '../map/data'
import { IS_JARVIS } from '../edition'
import { AskButton } from '../chat/AskButton'

let openId: string | null = null
const ls = new Set<() => void>()
/** Opening a story adds a history entry, so the phone's Back gesture closes the story (not the page behind). */
export function openStory(id: string | null) {
  if (id && !openId) history.pushState({ ...(history.state ?? {}), story: id }, '', location.href)
  if (!id && openId && history.state?.story) {
    history.back()
    return
  }
  openId = id
  ls.forEach((l) => l())
}
if (typeof window !== 'undefined')
  window.addEventListener('popstate', () => {
    if (openId && !history.state?.story) {
      openId = null
      ls.forEach((l) => l())
    }
  })
function useOpen() {
  return useSyncExternalStore((l) => (ls.add(l), () => ls.delete(l)), () => openId)
}

const REGION: Record<string, string> = { IN: 'India', AU: 'Australia', US: 'USA', WORLD: 'World' }
/** Feeds are outside data: only web links become clickable. */
const webUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : undefined)
const leanText = (o: Outlet | undefined) => (!o ? 'not rated' : o.lean === null ? 'not rated' : leanLabel(o.lean))

function Body({ story, outlets }: { story: Story; outlets: Map<string, Outlet> }) {
  const sum = useSummary(story.id)
  const reads = useReads()
  const claude = sum && typeof sum.sentiment === 'number' ? { score: sum.sentiment, reason: sum.sentimentReason } : null
  // paid articles were already taken out when the news loaded (freeStories in data.ts)
  // where the article stands on the bar, or its outlet's usual position until Claude has read it
  const place = (a: (typeof story.articles)[number]) => {
    const r = reads.get(a.url)
    return r ? placeOf(r, outlets.get(a.outlet)) : outlets.get(a.outlet)?.lean ?? 9
  }
  const arts = [...story.articles].sort((a, b) => {
    const la = place(a)
    const lb = place(b)
    return la - lb || (a.time < b.time ? 1 : -1)
  })
  const desc = arts.find((a) => a.description)?.description ?? null
  const n = outletCount(story)
  return (
    <div className="mx-auto max-w-[760px] space-y-6 px-5 pt-5 pb-16 lg:px-8">
      <header className="space-y-2">
        <p className="m-0 text-[12px] text-faint">
          {story.regions.map((r) => REGION[r]).join(' · ')} · {TOPIC_LABEL[story.topic]} · {n} outlet{n === 1 ? '' : 's'} · first seen {ago(story.first)}, latest {ago(story.last)}
        </p>
        <h2 id="story-title" className="m-0 text-[26px] leading-[1.2] font-semibold tracking-[-0.02em]">{story.title}</h2>
        <div className="flex flex-wrap items-center gap-2">
          <Badges story={story} />
          <AskButton make={(a) => a.aboutStory(story, outlets, sum)} before={() => openStory(null)} className="rounded-full border border-arc/50 px-2 py-0.5 text-[11px] text-arc-hot hover:bg-arc/10 pointer-coarse:min-h-10 pointer-coarse:px-3" />
          {story.geo && (
            <button className="rounded-full border border-rule-2 px-2 py-0.5 text-[11px] text-mute hover:text-ink" onClick={() => {
              flyTo(story.geo!.lon, story.geo!.lat, story.geo!.precision === 'country' ? 3.5 : 5)
              openStory(null)
              window.setTimeout(() => (location.hash = '#/map'), 50)
            }} title={story.geo.why ? `Placed by: ${story.geo.why}` : undefined}>Show on map · {placeLabel(story.geo)}</button>
          )}
        </div>
      </header>

      <section aria-label="Summary" className="space-y-3">
        {sum?.long ? (
          <div className="space-y-3 text-[15px] leading-[1.65] text-ink/90">{sum.long.split(/\n{2,}/).map((p, i) => <p key={i} className="m-0">{p}</p>)}</div>
        ) : sum?.short ? (
          <p className="m-0 text-[15px] leading-[1.65] text-ink/90">{sum.short}</p>
        ) : (
          <>
            {desc && <p className="m-0 text-[15px] leading-[1.65] text-ink/90">{desc}</p>}
            <p className="m-0 text-[12px] text-faint">{desc ? 'This is the first outlet’s own description. ' : ''}{IS_JARVIS ? 'A neutral summary arrives after the next run (about 7am, 1:30pm, 5:15pm or 9:15pm).' : 'Open the outlets below to read the full story.'}</p>
          </>
        )}
        {sum?.written && <p className="m-0 text-[11px] text-faint">Summary written {ago(sum.written)} from the outlets listed below. Claims stay attributed (“according to”, “said”).</p>}
      </section>

      {(sum?.framing?.left || sum?.framing?.right) && (
        <section aria-label="How each side covers it" className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-[10px] border border-rule p-3">
            <p className="m-0 mb-1 text-[11px] text-faint">How the left covers it</p>
            <p className="m-0 text-[13.5px] leading-relaxed text-mute">{sum.framing.left ?? 'Little coverage from the left.'}</p>
          </div>
          <div className="rounded-[10px] border border-rule p-3">
            <p className="m-0 mb-1 text-[11px] text-faint">How the right covers it</p>
            <p className="m-0 text-[13.5px] leading-relaxed text-mute">{sum.framing.right ?? 'Little coverage from the right.'}</p>
          </div>
        </section>
      )}

      <section aria-label="Who covered it" className="space-y-2 rounded-[12px] border border-rule bg-white/[0.015] p-4">
        <p className="m-0 text-[12px] text-mute">{story.section === 'finance' ? 'Market tone' : 'Who covered it'}</p>
        {story.section === 'finance' ? <SentimentBar story={story} outlets={outlets} claude={claude} size="lg" /> : <LeanBar story={story} outlets={outlets} size="lg" />}
        {story.section === 'finance' && (
          <>
            <LeanBar story={story} outlets={outlets} />
            <p className="m-0 text-[11px] text-faint">Tone: Alpha Vantage scores (bands: ≤−0.35 bearish … ≥0.35 bullish){claude ? `; Claude’s read: ${sentimentLabel(claude.score)}${claude.reason ? ` (${claude.reason})` : ''}` : ''}. Research only. Not financial advice.</p>
          </>
        )}
        <p className="m-0 text-[11px] text-faint">
          {IS_JARVIS
            ? 'Cyan dots are articles: a mix of Claude’s read of what each one says, on a fixed traditional left and right scale, and its outlet’s usual position. The more of the article Claude read, the more it counts. It is a judgement, not a measurement. A grey dot is an article Claude read but found no clear lean in, so it stands where its outlet usually does (Media Bias/Fact Check, averaged with Ad Fontes Media where it rates them too). An empty dot in the middle has no political side. Articles not read yet are counted under the bar. Confirmed and Blind spot use the outlets’ ratings; near-centre outlets count as neither side.'
            : 'Dots are outlets, placed by Media Bias/Fact Check ratings, averaged with Ad Fontes Media where it rates them too (hover for the rating and date).'}{' '}
          Tap a dot for its exact score. Questionable sources and state media never count toward “Confirmed”.
        </p>
      </section>

      <section aria-label="Headlines" className="space-y-1">
        <p className="m-0 mb-1 text-[12px] text-mute">Headlines, left to right</p>
        <ul className="m-0 divide-y divide-rule/70 p-0">
          {arts.map((a) => {
            const o = outlets.get(a.outlet)
            const r = reads.get(a.url)
            return (
              <li key={a.url} className="list-none py-2.5">
                <div className="flex flex-wrap items-baseline gap-x-2 text-[11px] text-faint">
                  <span className="font-medium text-mute" title={o ? raterLine(o) : undefined}>{o?.name ?? a.outlet}</span>
                  {r && o ? <span title={readLine(o, r)}>{sideless(r) ? 'No political side' : unclear(r) ? `No clear lean${o.lean === null ? '' : `, outlet usually ${leanLabel(o.lean)}`}` : leanLabel(placeOf(r, o))} · Claude’s read</span> : <span>{leanText(o)}{o?.lean !== null && o ? ` · the outlet’s rating${IS_JARVIS ? ', article not read yet' : ''}` : ''}</span>}
                  {o?.questionable && <span className="text-arc-hot">questionable source (MBFC)</span>}
                  {o?.stateMedia && <span className="text-arc-hot">{o.stateMedia}</span>}
                  {a.opinion && <span className="rounded-full border border-rule-2 px-1.5">Opinion</span>}
                  {typeof a.sentiment === 'number' && <span>{a.sentimentLabel} · {a.sentimentBy === 'alphavantage' ? 'Alpha Vantage' : 'Claude’s read'}</span>}
                  <span className="ml-auto">{ago(a.time)}</span>
                </div>
                <a href={webUrl(a.url)} target="_blank" rel="noreferrer noopener" className="mt-0.5 block text-[14.5px] leading-snug text-ink hover:text-arc-hot">{a.headline}</a>
                {r && <p className="m-0 mt-0.5 text-[12px] leading-snug text-mute">{r.leanWhy}{r.sentimentWhy ? ` · Market: ${r.sentimentWhy}` : ''}</p>}
              </li>
            )
          })}
        </ul>
      </section>
      {sum?.sources?.some((x) => !isPaywalled(x.url)) ? (
        <p className="m-0 text-[11px] text-faint">
          Summary sources:{' '}
          {sum.sources.filter((x) => !isPaywalled(x.url)).map((s, i) => {
            const href = webUrl(s.url)
            return (
              <span key={`${s.url}-${i}`}>
                {i ? ', ' : ''}
                {href ? <a href={href} target="_blank" rel="noreferrer noopener" className="text-mute underline decoration-rule-2 underline-offset-2 hover:text-arc-hot">{s.outlet}</a> : s.outlet}
              </span>
            )
          })}
          .
        </p>
      ) : null}
    </div>
  )
}

export function StoryHost() {
  const id = useOpen()
  const { stories, outlets } = useNews()
  const story = id ? stories.find((s) => s.id === id) : null
  const m = useReducedMotionSafe()
  usePopupOpen(!!story)
  // keyed on the story being on screen: if a news refresh drops the open story, the popup goes and
  // so does the inert lock (keyed on the id alone, the app stayed unclickable with no popup)
  const shown = story ? id : null
  useEffect(() => {
    if (!shown) return
    // everything behind the story is inert (no focus, no clicks, no "q" shortcut); focus returns after
    const back = document.activeElement as HTMLElement | null
    const behind = [...document.querySelectorAll<HTMLElement>('#root > * > *')].filter((el) => !el.closest('[data-story]'))
    behind.forEach((el) => el.setAttribute('inert', ''))
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        openStory(null)
      }
    }
    window.addEventListener('keydown', k, true)
    return () => {
      window.removeEventListener('keydown', k, true)
      behind.forEach((el) => el.removeAttribute('inert'))
      back?.focus?.()
    }
  }, [shown])
  return (
    <AnimatePresence>
      {story && (
        <motion.div data-story className="fixed inset-0 z-[60]">
          <motion.div className="scrim absolute inset-0" {...m.scrim} onClick={() => openStory(null)} />
          <motion.section role="dialog" aria-modal="true" aria-labelledby="story-title"
            className="sheet scroll-quiet absolute inset-x-0 top-0 bottom-0 overflow-y-auto overscroll-contain sm:inset-x-[max(12px,calc(50%-440px))] sm:top-6 sm:bottom-6 sm:rounded-[16px] sm:border"
            {...m.popup}>
            <div className="sticky top-0 z-10 flex justify-end bg-gradient-to-b from-sheet via-sheet/80 to-transparent px-3 pt-[max(10px,env(safe-area-inset-top))] pb-2">
              <button className="btn btn-quiet btn-icon" onClick={() => openStory(null)} aria-label="Close story" autoFocus><Close /></button>
            </div>
            <Body story={story} outlets={outlets} />
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
