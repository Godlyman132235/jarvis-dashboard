# Phase 1 — Look, home, To-do, habits

## Design tokens (UI upgrade stage 2, 3 Dec 2026; full rules in DESIGN.md)
bg night `#04080C` with a drifting cyan haze, a 22px dot grid that fades to the edges, a cursor
light (420px, mouse only) and at most 60 particles (ui/Backdrop.tsx); cyan family ice `#E4FBFF` /
hot `#67E8FF` / arc `#1CCBE8` / teal `#0E7F92` / dim-arc `#0A2A35`; text `#E4F4F8` / `#93ADB8` /
faint `#6E8B98`; up `#2BB673`, down `#E5484D`, warn (stale, errors) `#FF8A3D`. Cards: frosted glass,
14px corners, slate `#0A141C` at 55% with a 14px blur, a 1px cyan edge (18%→4%) that lights near
the cursor, a 2px scan line along the top every 8–12 s. Fonts: Rajdhani 600 capitals for titles and
big numbers, Schibsted Grotesk for reading, IBM Plex Mono only for tiny labels. Data colours
(map layers, categories, priorities) keep their own hues. Source of truth: app/src/index.css.
**Build a style sample page first; Sahaj approves before anything else.**

## Home grid (desktop >=1200px: 4 columns ~18/32/32/18%)
```
┌──────────┬────────────────────────┬────────────────────────┬──────────┐
│ TO-DO    │ PORTFOLIO TODAY        │ WORLD MAP              │ TODAY    │
│ today's  │ one chart: holdings +  │ layers you pick        │ schedule │
│ tasks    │ Nasdaq, S&P, ASX 200   │                        │ strip    │
│          ├────────────────────────┼────────────────────────┤ with a   │
│ habits   │ FINANCE & ECONOMY NEWS │ POLITICS, WAR & WORLD  │ red "now"│
│          │ (linked to the chart)  │ NEWS (linked to map)   │ line     │
│ ⚙ Settings│                        │                        │          │
└──────────┴────────────────────────┴────────────────────────┴──────────┘
```
Phone / tablet order (B7, decided): **Now strip → To-do → Portfolio → Finance news →
Map preview → World news.**
Placeholders for sections not yet built. Section title → full page with a shared-element
transition; Esc / back / swipe returns.

## To-do (Todoist-like)
Tabs at the top of the To-do section, in this order (B7, overrides the old 7/3-day
windows):
1. **Important** — all P1 tasks, any due date, sorted by due date, each showing its real
   due label ("due Fri").
2. **Today** — due today + overdue.
3. **All**.

Sort within a list: overdue, due today by time, then upcoming by due date, then priority.
Multi-category chips (School, AI, Finance, Muay Thai, Personal, Other). Full page: big
descriptions, inline edit everything, filter by category.
**Fully customisable (B8):** Settings → To-do lets Sahaj add/rename/recolour/delete
categories and labels, rename priorities, set repeat rules ("every Mon"), sections,
subtasks and saved filters. Skill: schedule-todo-ui.

## Habits (under To-do)
Add/edit, days of the week, tick today, streak, weekly grid.

## Also in this phase
- One-off Todoist import (Todoist connector, run once by Claude Code with Sahaj present).
- PWA install, offline cache, queued writes.

**Checks (Sahaj):**
- [ ] style sample approved
- [ ] a P1 task due Friday shows in Important with "due Fri"
- [ ] tick on iPhone → Mac within a minute
- [ ] habit streak goes up
- [ ] Todoist tasks all present
- [ ] make a new category with my own colour; a repeating task comes back after ticking
