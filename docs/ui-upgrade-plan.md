# Jarvis UI upgrade: plan and blueprint

Written 2 Dec 2026, from Sahaj's answers and three example files (see section 2).
Read this file, CLAUDE.md and `docs/spec/00-core.md`. No other planning notes are needed.
Follow the CLAUDE.md session rules: plan in 8 lines or fewer, wait for "go", build one
sub-step, test, commit, add a build-log line, then give Sahaj click-by-click checks.
Rebuild the Mac app after every UI stage (`npm run mac:install`).

## 1. Decisions (final; do not ask again)

| Topic | Decision |
|---|---|
| Direction | Further sci-fi: it should feel alive, not flat, while staying sleek and modern |
| Colour | **Cyan only**: a cyan family from ice-white to deep teal on near-black. Keep green and red for price up and down, and amber for warnings, as they work today. No gold, violet or orange glows. |
| Panels | **Rounded frosted-glass cards** (about 14px corners). Each has a thin glowing edge that brightens near the cursor. Replaces today's square panels with corner marks. |
| Layout | Same places as today. Restyle only; do not move panels or undo the recent fit fixes. |
| Lettering | Futuristic font for headings and big numbers. A clean font for everything you read. Typewriter (mono) font only for tiny readout labels. |
| Living core | One design, used in four places: the Ask bar, the top-left brand (core plus the word JARVIS), the app icon and the menu-bar icon. It has three states: idle (slow pulse), thinking (spins up) and answered (settles). |
| Motion at rest | Gentle and always on. Switched off when the Mac's Reduce motion setting is on. Paused when the window is hidden. |
| Motion on scroll | Panels and rows rise, sharpen and fade in. The background layers drift at different speeds (parallax). |
| Motion on cursor | A soft light follows the cursor across the background, the card edges light up near the cursor, and the core turns slightly towards the cursor. |
| Scope | Everything, in stages (section 6). Mac first, then phone. |
| Approval | Mock-up pictures first (stage 1). Sahaj approves before any code. He checks after every stage. |
| Not used | Scroll World: it's paid and built for advertising pages. Plays no part here. |

## 2. What the examples teach (level, not blueprint)

Sahaj's example files are on his Desktop. Keep them there: the film stills are copyrighted, so
they must never go into the repo.
- **The dashboard picture** (`da48225b2e229885571c84b9cd9ad5f7 2.jpg`)
  - Frosted-glass cards on a deep background, with large rounded corners and lots of breathing room.
  - Glowing line charts with a soft fade under the line and bright dots on the points.
  - Progress rings filled with a gradient.
  - Big, confident numbers (78%, 25:00), with small muted labels under them.
  - **Take:** the glass, the space, the big-number style and the glowing charts, all redone in cyan only.
- **The Iron Man scroll site** (`Screen Recording … 6.23.08 pm.mov`, 12s)
  - Scenes change smoothly as you scroll, and an image breaks apart into particles as you go.
  - Big bold headlines.
  - Tiny typewriter-style readout labels and thin corner brackets around the edges of the screen.
  - Small glass quote cards.
  - The light reacts to the cursor.
  - **Take:** the tiny edge labels (for example `SYS · ONLINE`, `PERTH 4:18PM`, `SYNC OK`), the
    particle haze, and the depth when scrolling. **Leave:** the full-screen video scenes, which
    are too heavy for a dashboard you keep open all day.
- **The world-map recording** (`Screen Recording … 6.25.38 pm.mov`, 3.5s)
  - A dark map with flickering glowing event dots.
  - Cyan country borders that draw themselves in.
  - Faint grid lines and small data boxes that flicker in.
  - **Take:** use all of it on the Jarvis map.

To look at the examples again cheaply (ffmpeg is installed), make one grid image per recording
instead of many frames:
`ffmpeg -i "<file>" -vf "fps=1,scale=560:-1,tile=4x3" -frames:v 1 grid.jpg`.
Use the Watch skill only if Sahaj adds a new YouTube link.

## 3. Look and feel spec (the targets each stage builds to)

**Colours.** Change these in `app/src/index.css` (`@theme`). Keep the existing names so nothing
breaks.
- Background: near-black with a blue tint (today's `--color-night`). Add two very faint layers
  on top:
  - a cyan haze, a few percent bright, that slowly drifts;
  - a grid of fine dots that fades out towards the edges.
- Cyan family: ice `#e4fbff`, hot `#67e8ff`, arc `#1ccbe8`, teal `#0e7f92`, deep `#0a2a35`.
  Charts and rings use a gradient from arc to hot, not a second colour.
- Glass card: background at about 55% of the slate colour with `backdrop-filter: blur(14px)`, a
  1px edge from cyan at 18% down to 4%, and an inner highlight along the top edge. Blur the
  cards only, never the whole page (keeps the Mac app smooth).
- Glow is a cyan shadow kept at 0.25–0.45 strength, never solid neon. Body text stays at the
  current contrast (WCAG AA).

**Lettering.**
- Headings and big numbers: **Rajdhani**, weights 500 and 600 (`@fontsource/rajdhani`, OFL,
  free). Headings are uppercase with slight letter spacing. Numbers use same-width digits.
- Body: keep **Schibsted Grotesk**. It's already installed, so no new package.
- Readout labels: keep **IBM Plex Mono** at 10–11px in faint cyan, and only for labels.
- Remove the typewriter font from sentences such as "Clear for today." and the empty-state notes.

**Motion.** Uses `motion` 14, which is already installed. Build on `app/src/ui/motion.ts`. No new
animation package.
- At rest:
  - The core breathes on a 4s cycle and its rings turn slowly.
  - Particle haze on one `<canvas>`: at most 60 dots, sharpness capped at 2x, paused when the
    page is hidden.
  - A scan line sweeps across each card's edge every 8–12s, at different times per card.
  - Live numbers roll to their new value instead of jumping.
- On scroll:
  - Panels and list rows rise 12px, go from blurred to sharp and fade in, starting 40ms apart
    (`whileInView`).
  - The background layers move at 0.2x and 0.5x the scroll speed (`useScroll`).
  - A thin progress line runs down the right edge of full pages.
- On cursor:
  - A soft glow about 600px wide follows the pointer behind the cards.
  - Card edges brighten nearest the pointer. The `--mx` and `--my` hooks already exist in
    `index.css`.
  - Cards tilt at most 2° and only with a mouse, never on touch.
- When something happens:
  - The core spins up while Jarvis thinks.
  - A price change pulses that number once.
  - New news rows slide in.
  - The map borders draw in when the map opens.
- Rules:
  - Animate only transform, opacity and filter.
  - `prefers-reduced-motion` turns all of it off and leaves the screen still and fully readable.
  - Hold 60fps on the Mac app (check with the animation-performance skill).

**Map** (from the map recording).
- Country borders draw in over about 1.2s on open, using the existing border layer.
- Event dots get a soft outer ring that pulses (a MapLibre circle layer with a timed radius and
  opacity).
- A faint grid overlay and corner readouts (`LAT/LON`, layer count, last update).
- It still opens on Australia: keep the fit in `app/src/map/MapView.tsx`.

**Living core** (new component `app/src/ui/Core.tsx`).
- Drawing: three thin rings turning at different speeds (one with gaps like a dial), a bright
  centre, and tick marks at 12, 3, 6 and 9 o'clock.
- Built as SVG for crisp edges, with motion for the states.
- Sizes: 28px in the Ask bar, 22px in the header, and a static version for icons.
- States: `idle`, `thinking` and `answered`, wired to the AskJarvis loading state
  (`app/src/ask/AskJarvis.tsx`).

## 4. Logo and icons

**Concept.** A glowing cyan core ring: one bright centre, two thin rings (the outer one has a dial
gap), on a dark navy rounded square with a faint cyan haze.
It replaces the orange ring-and-dot icon at `tauri/src-tauri/icons/icon.png`.

1. Make 4 concept pictures with Higgsfield (prompts in section 5). Sahaj picks one.
2. Redraw the chosen one by hand as a clean SVG (`app/public/icon.svg`), so it stays sharp at
   16px. Generated images go blurry when shrunk.
3. Export every size from the SVG:
   - `npm --prefix tauri run tauri icon ../app/public/icon.svg` makes the Mac app icons: `icon.icns`, 32px, 128px,
     256px and `icon.png`.
   - Re-export the phone and browser icons (`icon-180.png`, `icon-512.png`) from the same SVG.
   - Update `manifest.webmanifest` if the colours change.
4. Menu-bar icon (`tauri/src-tauri/icons/tray.png`): a one-colour template version, rings and
   centre only, at 18px and 36px. The tray loads it at
   `tauri/src-tauri/src/lib.rs:523` (`include_bytes!`), so keep the same file name and rebuild.
5. Glance window and iPhone widget: switch their header mark to the static core. They are
   covered by the mac-app-widgets skill.

## 5. Resources

### Skills (use without being asked)
| Stage work | Skill / agent |
|---|---|
| Design direction, DESIGN.md, critique, polish | `impeccable` (init, shape, critique, polish, audit) plus the `impeccable-*` agents |
| Motion: what, when, how | `animate`, `choreograph`, `animation-performance`, `emil-design-eng` |
| Overall look | `frontend-design`, plus the tokens in `docs/spec/phase-1.md` (update them in stage 2) |
| Finance charts and numbers | `trading-terminal-ui`, `dataviz` |
| To-do, habits, schedule | `schedule-todo-ui` |
| Map | `world-map`, `maplibre-cartography` |
| Icons, tray, Glance window, widget | `mac-app-widgets`, `tauri-v2` |
| Testing and checks | `webapp-testing` (one screenshot at 390px and one at 1440px), `design:accessibility-review`, `impeccable-motion-reviewer` |
| Ending each stage | `/finish-step` (it runs code review and security review) |
| Reference videos | `watch:watch` (only for new links) |

### Higgsfield (claude.ai connector, connected)
**3 Dec 2026: not used.** Every model needs a paid plan, even with the free credits. Stage 1 was
drawn as a throwaway HTML page instead (`~/Desktop/jarvis-look/source/`). Sahaj approved
Desktop B and icon A (see DESIGN.md). Stage 6 redraws icon A from `icons.html` there.
It only loads in a **new** Claude Code session. Start a fresh session before stage 1.
It spends Sahaj's Higgsfield credits once, for design work. The app itself stays free.
Budget: **at most 8 generations**. Stills only, no video.

Mock-up prompt (desktop home, 2 tries):
> Ultra-detailed UI mockup of a personal AI dashboard called JARVIS, dark near-black navy
> background, monochrome cyan palette only (ice white to deep teal), rounded frosted glass cards
> with thin glowing cyan edges, faint particle haze and dot grid, small monospace HUD readout
> labels at the screen edges, a glowing circular "core" logo top-left beside the word JARVIS.
> Layout: left column to-do list and habits; centre 2x2 cards (portfolio line chart with
> glowing line, dark world map with glowing dots and cyan borders, finance news list, world news
> list); right column day schedule timeline; bottom centre floating "Ask Jarvis" bar with the
> same glowing core. Sleek, modern, cinematic, Iron Man HUD inspired, highly legible text,
> 16:10, Dribbble-quality.

Phone mock-up (1 try): the same prompt with "iPhone portrait, single column: schedule strip,
to-do, habits, portfolio card, floating Ask bar".

Icon prompt (4 tries):
> macOS app icon, rounded square, deep navy-black background with subtle cyan haze, centred
> glowing cyan energy core: bright white-cyan centre, two thin concentric rings, outer ring with
> a small dial gap and four tick marks, soft bloom, minimal, flat-lit, no text, crisp at small
> sizes, Apple Big Sur icon style.

Save the results to `~/Desktop/jarvis-look/`, not the repo. Show Sahaj the pictures and ask him
to pick one.

### Packages
- New: `@fontsource/rajdhani` (npm, OFL, free). **Ask Sahaj first** (CLAUDE.md rule). One line
  why: "the futuristic heading font, stored inside the app so it works offline."
- Nothing else. `motion` 14, `maplibre-gl` 6, `lightweight-charts` 5 and FullCalendar 7 are already
  installed. Smooth scrolling uses motion's `useScroll`, not Lenis.
- ffmpeg is installed through Homebrew. It's used only to look at the example recordings.

### Files most likely to change
`app/src/index.css` (colours, glass, glow), `app/src/ui/Panel.tsx` (glass card),
`app/src/ui/motion.ts` (motion helpers), new `app/src/ui/Core.tsx` and
`app/src/ui/Backdrop.tsx` (haze, grid, cursor light), `app/src/ask/AskJarvis.tsx`,
`app/src/App.tsx` (header brand and edge readouts), `app/src/map/MapView.tsx` and `style.ts`,
the finance chart files, the icon files in section 4, and `docs/spec/phase-1.md` (tokens).

## 6. Stages (one sub-step per session; Sahaj checks after each)

| # | Stage | Done when |
|---|---|---|
| 0 | Fresh session; Higgsfield loads; `impeccable init` writes `DESIGN.md` from section 3 | DESIGN.md matches this plan |
| 1 | Mock-ups (desktop and phone) plus 4 icon concepts through Higgsfield | **Sahaj approves one mock-up and one icon** |
| 2 | Foundation: colours, Rajdhani, glass card in `Panel.tsx`, backdrop (haze, grid, cursor light), motion helpers, reduced-motion switch | Every panel is glass; reduced motion leaves it still |
| 3 | Living core plus header brand plus Ask bar states | Core breathes, spins while thinking, settles after |
| 4 | Home panels: big-number portfolio, glowing chart line, news rows, edge readouts, scroll and cursor effects | Home matches the approved mock-up at 1470x895 and 390 |
| 5a–f | Full pages, one per session: To-do/Habits, Schedule, Finance, News, Map (border draw-in, pulsing dots, grid), Settings | Each page matches home |
| 6 | Icon redrawn as SVG, Mac app icon set, menu-bar template icon, Glance window | New icon in the Dock and menu bar after reinstalling |
| 7 | iPhone widget plus PWA icons | Widget shows the new core |
| 8 | Final pass: impeccable audit, motion review, accessibility review, 60fps check, `/finish-step` | No open findings; Sahaj signs off |

Checks after every stage:
- typecheck and tests on the changed code;
- one Playwright screenshot each at 390px and 1440px, compared with the mock-up;
- the Playwright browser syncs real data, so **never** add test data there;
- `npm run mac:install`;
- click-by-click steps for Sahaj.

## 7. Saving tokens (how to run this cheaply)

- **One stage per session.** Use `/clear` between stages and start each one by reading only
  this file, CLAUDE.md and `00-core.md`.
- **Pick the model by the job:**
  - Opus: design decisions, the living core, the motion system, fixing anything that looks off.
  - Sonnet subagents: applying a finished style to each full page (stages 5a–f), wiring icons.
  - Haiku subagents: package lookups, file listings, icon export commands, build-log lines,
    screenshot runs.
- **Pictures cost the most.** One screenshot per size per stage (no screenshot loops). One grid
  image for videos, never single frames. Mock-ups at most 3 generations.
- Read files in parts (offset and limit), never whole large files.
- Check `/usage` at the start of each session. If more than 70% of the weekly limit is used,
  run only Sonnet and Haiku stages until it resets.

## 8. Risks

| Risk | Guard |
|---|---|
| Glow and glass make text harder to read | Keep body text contrast at AA; glow only on edges, numbers and the core |
| Mac app or battery strain from always-on motion | One canvas, at most 60 particles, pauses when hidden, transform and opacity only, 60fps check in stage 8 |
| Blur is slow inside the Mac app's browser | Blur only on cards, never on full-screen layers; fall back to solid glass if fps drops |
| Restyle breaks the recent fit fixes | Layout is frozen (section 1); check at 1470x895 every stage |
| Icon blurry in the menu bar | Hand-drawn SVG plus a one-colour template icon, not the generated picture |
