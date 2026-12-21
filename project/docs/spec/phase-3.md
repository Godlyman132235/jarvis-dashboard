# Phase 3 — Schedule

FullCalendar timeGrid week (default) and day; drag create/move/resize; category colours;
"save this week as my standard week" → `schedule/template.json`; apply a template to a new
week; hours-per-category bar chart.

**Customisable (B8):** category colours editable, per-block colour override, repeating
blocks, month view. **Pins:** Sahaj creates pins (name, icon, colour, note) in Settings →
Schedule and attaches them to a block, a time or a whole day; filter by pin. Skill:
schedule-todo-ui.

Home "Today" strip: 06:00–23:00, red now-line updating each minute, auto-scroll to now.

Routine blocks: sleep, Muay Thai, work. **Gym: Sahaj adds it himself — no routine data
needed (B7).**

Reconnect timetable import each term (Claude Code runs it with the Reconnect connector,
writes blocks with `source:"reconnect"`).

MCP: `list_blocks`, `add_block`, `move_block`, `delete_block` (confirm), `find_free_time`.
Snapshot adds today's blocks + "now".

**Checks (Sahaj):**
- [ ] drag a block, see it on iPhone
- [ ] now-line in the right place
- [ ] "fit 3 hours of economics before Thursday" uses only free time
- [ ] timetable correct for one week
- [ ] make a pin, attach it to a block and a day, filter by it
