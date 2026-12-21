---
name: JARVIS
description: A living cyan heads-up display for one person's day, with frosted glass on near-black.
colors:
  night: "#04080c"
  slate: "#0a141c"
  slate-2: "#08111a"
  sheet: "#071019"
  rule: "#12303d"
  rule-2: "#1b4252"
  ice: "#e4fbff"
  arc-hot: "#67e8ff"
  arc: "#1ccbe8"
  teal: "#0e7f92"
  dim-arc: "#0a2a35"
  ink: "#e4f4f8"
  mute: "#93adb8"
  faint: "#6e8b98"
  up: "#2bb673"
  down: "#e5484d"
  warn: "#ff8a3d"
typography:
  display-number:
    fontFamily: "Rajdhani, ui-sans-serif, system-ui, sans-serif"
    fontSize: "40px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.01em"
  page-title:
    fontFamily: "Rajdhani, ui-sans-serif, system-ui, sans-serif"
    fontSize: "26px"
    fontWeight: 600
    lineHeight: 1.1
    letterSpacing: "0.08em"
  panel-title:
    fontFamily: "Rajdhani, ui-sans-serif, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0.12em"
  body:
    fontFamily: "Schibsted Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.45
    letterSpacing: "0em"
  body-small:
    fontFamily: "Schibsted Grotesk Variable, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0em"
  readout:
    fontFamily: "IBM Plex Mono, ui-monospace, Menlo, monospace"
    fontSize: "10.5px"
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "0.14em"
rounded:
  sm: "6px"
  md: "10px"
  card: "14px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "16px"
  lg: "20px"
  xl: "24px"
components:
  card:
    backgroundColor: "{colors.slate}"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "16px"
  button-primary:
    backgroundColor: "{colors.arc}"
    textColor: "{colors.night}"
    typography: "{typography.panel-title}"
    rounded: "{rounded.sm}"
    padding: "8px 14px"
  button-primary-hover:
    backgroundColor: "{colors.arc-hot}"
    textColor: "{colors.night}"
  button-ghost:
    backgroundColor: "{colors.dim-arc}"
    textColor: "{colors.arc-hot}"
    rounded: "{rounded.sm}"
    padding: "8px 14px"
  chip:
    backgroundColor: "{colors.dim-arc}"
    textColor: "{colors.ink}"
    typography: "{typography.body-small}"
    rounded: "{rounded.pill}"
    padding: "2px 8px"
  input:
    backgroundColor: "{colors.slate-2}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  ask-bar:
    backgroundColor: "{colors.slate}"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    height: "52px"
---

# Design System: JARVIS

> **Status (2 Dec 2026):** this is the *target* system from Sahaj's final decisions in
> `docs/archive/ui-upgrade-plan.md` (sections 1 and 3). The code in `app/src/index.css` still has
> the previous square HUD cards with corner brackets. Stages 2–8 of the plan move the app onto
> this file. Where the code and this file disagree, this file is the goal. Colour names match
> the `@theme` names in `index.css` (`ice` and `teal` are new) so nothing breaks.
>
> **Approved mock-up (Stage 1, 3 Dec 2026):** Desktop **B, "more alive"**, plus the phone mock-up
> and icon **A, "Dial core"**. The pictures and the HTML source are in
> `~/Desktop/jarvis-look/`, not the repo. B's strengths are the targets:
> - haze about 16%, dots about 22% and cursor light about 20%, 420px wide;
> - the lit card edge goes up to 95% cyan nearest the cursor, with a 28px outer glow at 35%;
> - the scan line is 2px.
>
> The Today "now" line is Arc Hot (cyan), not red, because red means a price going down.

## Overview

**Creative North Star: "The Living Core"**

JARVIS is a heads-up display that is awake. It's one cyan energy, from ice-white down to deep
teal, glowing through frosted glass over a near-black, blue-tinted night. The screen breathes:
- a core pulses at rest and spins up while Jarvis thinks;
- a faint haze of particles drifts;
- light follows the cursor and catches the card edges nearest to it.

It feels like looking through a pilot's visor. It never feels like a neon sign.

It's a tool Sahaj keeps open all day, so the life stays at the edges. Text and numbers are
always crisp and calm. Glow belongs to edges, big numbers, charts and the core, never to
sentences. Motion is gentle, stops completely with Reduce motion, and pauses when the window
is hidden. The layout is frozen: this is a restyle of the existing home grid and pages, not a
re-layout.

**Key Characteristics:**
- Cyan only. Green and red mean price up and down, and amber means a warning. Nothing else
  gets colour, except data colours (map layers, to-do categories, priorities).
- Rounded frosted-glass cards (14px corners) with a thin glowing edge.
- Rajdhani for headings and big numbers, Schibsted Grotesk for reading, and Plex Mono only for
  tiny readout labels.
- Big, confident numbers with small muted labels under them.
- Glowing line charts with a soft fade under the line, and rings filled with an arc-to-hot
  gradient.
- Tiny edge readouts (`SYS · ONLINE`, `PERTH 4:18PM`, `SYNC OK`) and thin corner brackets at
  the screen edges, not on every card.

## Colors

### Primary
- **Arc** `#1ccbe8`: the accent. Used for links, active tabs, focus rings, chart lines, the
  core ring and primary buttons.
- **Arc Hot** `#67e8ff`: hover and active states, the bright end of every gradient, and live
  points on charts.
- **Ice** `#e4fbff`: the white-hot centre of the core and the brightest glints. Use it rarely.

### Secondary
- **Teal** `#0e7f92`: the deep end of the cyan family, for ring tracks, quiet fills and
  inactive chart areas. It's never used for text (too low contrast).
- **Dim Arc** `#0a2a35`: tinted fills behind chips, ghost buttons and selected rows.

### Neutral
- **Night** `#04080c`: the page background (near-black, blue-tinted).
- **Slate** `#0a141c`: the base of glass cards, shown at about 55% opacity.
- **Slate 2** `#08111a` and **Sheet** `#071019`: inputs, popups, stories and full pages, one
  step under the cards.
- **Rule** `#12303d` and **Rule 2** `#1b4252`: dividers inside cards and table lines.
- **Ink** `#e4f4f8`, **Mute** `#93adb8` and **Faint** `#6e8b98`: text, from main to quiet.
  Faint is the lowest text colour allowed (≥4.5:1 on the cards).

### Signal
- **Up** `#2bb673` and **Down** `#e5484d`: price up and down only.
- **Warn** `#ff8a3d`: stale data, errors, and anything not counted. It's never decoration.

### Named Rules
**The One Energy Rule.** Every glow, gradient and accent comes from the cyan family. Charts and
rings use the gradient from Arc to Arc Hot, never a second hue. There are no gold, violet or
orange glows.

**The Signal Rule.** Green, red and amber carry meaning (up, down, warning) and appear only
where that meaning is true.

**The Reading Rule.** Body text keeps WCAG AA contrast on glass. When glow and readability
clash, readability wins (PRODUCT.md, principle 1).

## Typography

**Display font:** Rajdhani 500/600 (`@fontsource/rajdhani`, OFL, free. Ask Sahaj before
installing it.)
**Body font:** Schibsted Grotesk Variable (already installed)
**Label font:** IBM Plex Mono 400/500 (already installed)

**Character:** Rajdhani's squared, engineered letters give headings and numbers a flight-deck
voice. Schibsted keeps every sentence plain and readable. Plex Mono is the quiet instrument
voice of tiny readouts.

### Hierarchy
- **Display number** (Rajdhani 600, 40px, line height 1, tabular digits): the portfolio value,
  the clock and other hero figures. A small muted Readout or Body Small label sits under each
  one.
- **Page title** (Rajdhani 600, 26px, uppercase, 0.08em spacing): titles of full pages.
- **Panel title** (Rajdhani 600, 15px, uppercase, 0.12em spacing): card headings. These
  replace today's mono capital titles.
- **Body** (Schibsted 400, 14px, line height 1.45): task titles, news headlines, summaries,
  everything you read.
- **Body small** (Schibsted 400, 12px): meta lines, due labels and sources with times.
- **Readout** (Plex Mono 500, 10–11px, uppercase, 0.14em spacing, faint cyan): edge readouts,
  axis labels and tiny status tags only.

### Named Rules
**The Mono Is For Machines Rule.** Plex Mono only labels things. Sentences such as "Clear for
today." and empty-state notes use Schibsted.

**The Same-Width Digits Rule.** Every number that updates uses `font-variant-numeric:
tabular-nums`, so live values roll without jitter.

## Layout

- **Frozen.** Panels stay where they are today (the phase-1 home grid: 4 columns at ≥1200px,
  about 18/32/32/18%, with `minmax(0,…)` columns). Phone order: Now strip, To-do, Portfolio,
  Finance news, Map preview, World news. Keep the recent fit fixes. Check at 1470x895 and at
  390px.
- **Gaps:** 16px between cards (20px at xl). Inside a card, 16px across and about 10px at the
  top.
- **Breakpoints:** 768px (lighter motion below this) and 1200px (4-column home).
- **Edge furniture:** thin corner brackets at the four screen corners and Readout labels along
  the edges (status, Perth time, sync). These sit in the page margin and never cover cards.
- **Full pages:** a thin scroll-progress line runs down the right edge.

## Elevation & Depth

Depth comes from layers of light, not from heavy shadows. From back to front:
1. **Night** background.
2. **Haze:** a slowly drifting cyan glow a few percent bright, plus one `<canvas>` of at most
   60 particles (sharpness capped at 2x, paused when hidden). It moves at 0.2x the scroll
   speed.
3. **Dot grid:** fine dots that fade out towards the edges. They move at 0.5x the scroll
   speed.
4. **Cursor light:** a soft glow about 600px wide follows the pointer, behind the cards.
5. **Glass cards:** `backdrop-filter: blur(14px)` over Slate at about 55%. They have a 1px
   edge from cyan at 18% to 4% and an inner top highlight.
6. **Popups and sheets:** Sheet colour with the pop shadow, floating above the cards.

### Shadow Vocabulary
- **card:** `inset 0 1px 0 rgb(103 232 255 / 0.06), 0 18px 36px -24px rgb(0 0 0 / 0.85)`,
  a top highlight and a low drop.
- **pop:** `inset 0 1px 0 rgb(255 255 255 / 0.045), 0 0 0 1px rgb(0 0 0 / 0.35), 0 28px 70px -16px rgb(0 0 0 / 0.75)`.
- **glow:** `0 0 24px rgb(28 203 232 / 0.25–0.45)`, scaled by the Settings → Look `--glow`
  strength. Use it only on edges, big numbers and the core.

### Named Rules
**The Glass Only On Cards Rule.** Blur the cards only, never a full-screen layer (it keeps the
Mac app smooth). If the frame rate drops, fall back to solid glass.

**The Soft Glow Rule.** Glow strength stays between 0.25 and 0.45. It's never a solid neon
outline.

## Shapes

- Cards have 14px corners. Inputs and segmented controls have 10px. Buttons and small controls
  have 6px. Chips, the Ask bar and toggles are pills.
- Card edges are a 1px gradient line. The part nearest the cursor brightens, using the
  existing `--mx` and `--my` hooks.
- The core is circles and ticks only: three thin rings (one broken like a dial), a bright
  centre, and ticks at 12, 3, 6 and 9 o'clock.
- Corner brackets live at the screen corners. They're no longer on each card.

## Components

### Cards / Containers
- **Glass card** (`app/src/ui/Panel.tsx`): rounded 14px, Slate at about 55% with a 14px blur,
  a 1px cyan gradient edge, and the card shadow. A Panel title sits in the header, with an
  expand mark that opens the full page through a shared-element transition.
- **At rest:** a scan line sweeps along the edge every 8–12s, at a different time for each
  card.
- **With a mouse only:** the card tilts at most 2° and the edge lights near the pointer.

### Buttons
- **Primary:** Arc fill, Night text, 6px corners. Hover turns it Arc Hot with a soft glow.
- **Ghost:** Dim Arc fill and Arc Hot text. Hover brightens the edge.
- **Focus:** a 2px Arc ring with a 2px offset, on every interactive element.

### Chips
- Pills with a tinted fill. Category chips keep their own data colour (as a dot or tint) on
  Dim Arc.

### Inputs / Fields
- Slate 2 fill, 10px corners and a Rule 2 edge. On focus the edge turns Arc with a faint glow.

### Navigation
- **Tabs** (To-do, news): text tabs with a sliding Arc underline.
- **Header brand:** the 22px core beside the word JARVIS in Rajdhani, with Readout status
  labels to the right.

### Signature: The Living Core (`app/src/ui/Core.tsx`)
- An SVG drawing (v2, 4 Dec 2026): three thin rings turning at different speeds: the outer
  dial with a travelling spark, the middle ring with a comet arc (Ice head, fading tail) turning
  the other way, a notched inner ring; an Ice centre and four ticks. Each ring is its own layer
  turned by a Web Animation (graphics chip, no per-frame script). An answer sends one ripple out.
- **When it moves:** all ambient motion (core, haze, particles, scan lines, stock ticker) keeps going while
  another window or screen is in use, and stops only when the window is hidden (`useAmbient` in ui/motion.ts).
  The lights that follow the mouse (cursor light, card edge) go out when the mouse leaves the window or
  another window is in use (`onPointerGone`).
- **Sizes:** 28px in the Ask bar, 22px in the header, and a static version for the app icon,
  the menu-bar icon, the Glance window and the widget.
- **States:**
  - `idle`: breathes on a 4s cycle while the rings turn slowly.
  - `thinking`: spins up while Jarvis is working.
  - `answered`: settles back down.
- It turns slightly towards the cursor (with a mouse only).

### Signature: Data
- **Line charts:** an Arc-to-Arc Hot line with a soft glow, a fade under the line, and bright
  dots on the live points.
- **Rings:** progress rings filled with the Arc-to-Arc Hot gradient over a Teal track.
- **Big numbers:** Display number plus a muted label. A change pulses the number once, then it
  rolls to the new value.
- **Stock ticker** (top of the Portfolio page, and a slimmer row at the top of the home Portfolio card): benchmarks, then holdings, then AUD/USD, right to left at 20px a
  second in a seamless loop. Holds still under the pointer or a finger; has a Pause button; keeps
  moving while another window or screen is in use, and stops only when hidden; with Reduce motion it is a row to swipe. Numbers fade out over the last 24px at each end.
- Every figure shows its source and time. Missing values show `[NO DATA: reason]` and stale
  ones show a Warn tag.

### Signature: Map
- Cyan country borders draw in over about 1.2s on open.
- Event dots get a soft pulsing outer ring.
- A faint grid overlay, plus corner readouts: `LAT/LON`, layer count and last update.
- It still opens on Australia.

### Motion
This uses `motion` 14 through `app/src/ui/motion.ts`. There's no other animation package.
- **At rest:** the core breathes, the haze drifts, card scan lines sweep, and live numbers roll.
- **On load:** panels rise 12px, go from blurred to sharp and fade in, starting 40ms apart.
- **On scroll:** only the background layers move (parallax). Content never fades, blurs or
  moves while scrolling, and nothing inside a page traps the scroll: charts zoom only after
  **Zoom** is pressed, long lists use "Show all", and fresh news waits behind a button.
- **Phone edges:** below 1280px the top bar and the Ask bar are solid Night with a Rule line, and
  only the part between them scrolls, so iOS adds no blur or fade at the top or bottom.
- **On cursor:** the cursor light follows, card edges brighten, cards tilt (mouse only) and the
  core turns.
- **When something happens:** the core spins while Jarvis thinks, a price change pulses its
  number once, new news rows slide in, and the map borders draw in.
- **Rules:**
  - Animate transform, opacity and filter only.
  - Hold 60fps in the Mac app.
  - `prefers-reduced-motion` stops everything and leaves a still, fully readable screen.
  - Motion is lighter under 768px.

## Do's and Don'ts

### Do:
- **Do** keep every glow, gradient and accent in the cyan family. Arc to Arc Hot is the only
  gradient.
- **Do** use Rajdhani for headings and big numbers, Schibsted for everything you read, and
  Plex Mono only for tiny labels.
- **Do** keep body text at WCAG AA on glass. Readability beats glow.
- **Do** put a source and time on every figure, and mark stale or missing data in Warn.
- **Do** pause all ambient motion when the window is hidden and stop it with Reduce motion.
- **Do** keep the current layout and fit fixes, and check at 1470x895 and 390px.

### Don't:
- **Don't** use gold, violet, orange or any second accent hue for glow or decoration.
- **Don't** blur a full-screen layer. Blur only the cards.
- **Don't** set sentences or empty states in mono.
- **Don't** use solid neon outlines or glow stronger than 0.45.
- **Don't** animate layout properties (width, height, top, left). Use transform, opacity and
  filter.
- **Don't** tilt or use hover effects on touch.
- **Don't** add full-screen video scenes or a scroll-driven story. It's a dashboard kept open
  all day.
- **Don't** move panels or redo the layout as part of the restyle.
- **Don't** put Sahaj's reference stills in the repo (they're copyrighted).
