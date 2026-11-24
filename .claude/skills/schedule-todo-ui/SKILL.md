---
name: schedule-todo-ui
description: Build the to-do list, habits and week schedule screens of the Jarvis dashboard (Todoist-like tasks, Google-Calendar-like week view with FullCalendar, Today strip with a now-line). Use for anything in the To-do, Habits, Schedule or Today parts of app/.
---

# Schedule and to-do UI

Goal: as quick as Todoist and Google Calendar, in Sahaj's look (tokens in
docs/spec/phase-1.md). He uses it on an iPhone 12 Pro Max and an M3 MacBook Air.

## To-do (Todoist-like)
- Tabs: Important (all P1, any date), Today (today + overdue), All.
- Row: round checkbox, title, due label ("Today 4pm", "due Fri", red "Overdue 2d"),
  category chips (a task can have several), priority flag. P1 uses the down/red
  colour, P2 the accent orange, P3 a muted blue, P4 no flag; never colour alone.
- Quick add at the top: Enter saves; `p1`–`p4` and `#School` style tokens set
  priority and category. Full editor opens on click.
- Tick: optimistic update, gentle check animation, 5-second "Undo" toast.
- iPhone: swipe right to complete, swipe left to reschedule; 44px touch targets.
- Desktop shortcuts: `q` quick add, `e` edit, `Delete` delete, arrows to move.

## Habits
Days-of-week pills, tick today, streak count, a 7-day grid with filled/empty dots.
A habit is only "missed" on its scheduled days.

## Week schedule (FullCalendar)
- `timeGridWeek` default, `timeGridDay` on phones, `timeZone: 'Australia/Perth'`,
  `firstDay: 1`, `slotMinTime: '06:00'`, `slotMaxTime: '23:00'`, `nowIndicator: true`,
  `editable: true`, `selectable: true`, snap 15 min.
- Blocks coloured by category from `schedule/categories.json`; text must stay
  readable on the colour (check contrast).
- Drag/resize saves straight away with an Undo toast. Deleting asks first.
- Theme FullCalendar with CSS variables from our tokens (no default blue).

## Today strip (home)
06:00–23:00 vertical strip, red now-line moving each minute, auto-scroll so "now" is
in view, the current block highlighted with "until 15:05".

## Data and sync
- Write to `jarvis-data` with re-read before write, item-level merge, newest wins.
- Offline: queue writes and show a small "Saved offline" badge until synced.
- Dates: store ISO with offset; "today" means today in Perth.

## Before finishing
Playwright screenshots at 390px and 1440px; check the now-line position, tabs,
and that a P1 task due Friday shows "due Fri" in Important.
