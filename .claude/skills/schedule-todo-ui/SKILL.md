---
name: schedule-todo-ui
description: Build the to-do list, habits and week schedule screens of the Jarvis dashboard - a fully customisable Todoist-like to-do list and a Google-Calendar-like schedule with colour coding and custom pins, plus the Today strip. Use for anything in the To-do, Habits, Schedule or Today parts of app/.
---

# Schedule and to-do UI

Goal: as quick as Todoist and Google Calendar, and more customisable, in Sahaj's look
(tokens in docs/spec/phase-1.md). Used on an iPhone 12 Pro Max and an M3 MacBook Air.

## To-do (Todoist-like, fully customisable)
- Tabs: Important (all P1, any date), Today (today + overdue), All. Plus **saved
  filters** Sahaj creates (e.g. "#School and due this week").
- **Everything editable in Settings → To-do:** categories (add, rename, recolour,
  reorder, delete), priority names and colours, default category, sort order.
- Task fields: title, description, due date/time, **repeat** ("every Mon", "every 2
  weeks"), priority P1–P4, several categories, labels, subtasks, sections inside a
  category, notes.
- Row: round checkbox, title, due label ("Today 4pm", "due Fri", red "Overdue 2d"),
  category chips, priority flag (never colour alone).
- Quick add: Enter saves; `p1`–`p4`, `#Category`, `@label`, "tomorrow 5pm",
  "every Mon" are parsed.
- Tick: optimistic, check animation, 5-second Undo. iPhone: swipe right complete,
  swipe left reschedule; 44px touch targets. Desktop: `q` add, `e` edit, arrows.

## Habits
Days-of-week pills, tick today, streak, 7-day dot grid. Missed only on scheduled days.

## Week schedule (Google-Calendar-like, FullCalendar)
- `timeGridWeek` default (day columns), `timeGridDay` on phones, plus a month view.
  `timeZone: 'Australia/Perth'`, `firstDay: 1`, `slotMinTime: '06:00'`,
  `slotMaxTime: '23:00'`, `nowIndicator: true`, `editable`, `selectable`, snap 15 min.
- Click/drag on empty time to add; drag to move; drag edge to resize; Undo toast.
- **Colour coding:** per category (editable) and an optional per-block override.
- **Repeating blocks** and "save this week as my standard week" templates.
- **Pins (custom markers Sahaj makes):** a pin has name, emoji/icon, colour and
  optional note. Attach to a block, a time on a day, or a whole day (pins appear in
  the day header). Filter the view by pin. Manage pins in Settings → Schedule.
- Theme FullCalendar with our CSS variables (no default blue).

## School timetable (repeats; in the app itself; docs/spec/phase-3.md wins on detail)
- Sahaj's timetable repeats, and he wants the **repeat feature in the app**, not a one-off
  import. Build a "Repeating timetable" in Settings → Schedule: a set of blocks with a
  cycle (**1-week or 2-week**, his choice; week A/B labels for 2-week), a start date and
  an end date, plus **term dates** with holiday gaps. Blocks are generated from it, marked
  `source:"routine"`, and editing one asks "just this one or all of them?".
- 2027 school starts **Mon 2 Feb 2027**. Term dates come from Sahaj (ask once, store them in
  `schedule/terms.json`); school quiet hours for alerts follow these terms (B1.5).
- Optional fill-in: Claude Code can read the Reconnect timetable with the Reconnect
  connector and pre-fill the repeating timetable for Sahaj to check. Never overwrite blocks
  he edited by hand.

## Today strip (home)
06:00–23:00, red now-line moving each minute, auto-scroll to now, current block
highlighted with "until 15:05", pins shown as small icons.

## Data and sync
- `schedule/pins.json` [{id,name,icon,color,note}] and blocks/tasks reference pin ids.
- Write to jarvis-data with re-read before write, item-level merge, newest wins.
- Offline: queue writes, show "Saved offline" until synced. "Today" = Perth date.

## Before finishing
Playwright screenshots at 390px and 1440px; check now-line, a pin on a block, a custom
category colour, and a repeating task.
