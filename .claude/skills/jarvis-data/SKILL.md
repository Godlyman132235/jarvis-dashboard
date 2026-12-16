---
name: jarvis-data
description: Rules for reading and writing Sahaj's private jarvis-data store (to-dos, habits, schedule, holdings, news, requests, snapshot). Use whenever code in app/, mcp/, jobs/ or worker/ reads or writes a jarvis-data file, adds a field, or changes sync/offline behaviour.
---

# jarvis-data

The app, jarvis-mcp (Jarvis) and the GitHub Actions jobs all share one private repo,
`jarvis-data`. If they disagree about a file, Sahaj sees a wrong list or loses a tick.
These rules keep all three in step.

## Source of truth
- File layout and shapes: `docs/spec/00-core.md` B3. Exact rules: `schemas/*.schema.json`.
- **A schema change comes first:** edit the schema, then `npm run validate-data`, then the code.
  Never add a field in code only. New optional fields only; never rename or remove a
  field without a one-off migration script in `jobs/` and a BUILD_LOG line.
- Categories are an enum in `todos.items` (School, AI, Finance, Muay Thai, Personal,
  Other). Sahaj can add his own in Settings (B8.6), so when that lands, move them to a
  `todos/categories.json` file and drop the enum, in the same change.

## Writing safely (every writer: app, Jarvis, jobs)
1. Re-read the file (GitHub REST `GET`, keep its `sha`) right before writing.
2. Merge **per item by `id`**: for each item, keep the one with the newer `updated`.
   Never overwrite the whole file with a stale copy.
3. Set `updated` (ISO, with offset) on every changed item; `created` only once.
4. `PUT` with the `sha`. On 409/422 (someone wrote first): re-read, re-merge, retry up to 3x.
5. Validate against the schema before writing; refuse and report if invalid.
- Deletes are a soft flag first (`deleted: true`, purge after 30 days) so a phone that was
  offline cannot bring an item back. Add that field to the schema when first needed.
- Ids: short random strings (`crypto.randomUUID().slice(0,8)`), never array positions.

## Offline (app)
Queue writes in IndexedDB, show "Saved offline", replay in order when back online using
the same merge. Never drop a queued write silently.

## Time
- Every date and "today" is **Australia/Perth** (UTC+8, no daylight saving).
- Store date-times as ISO with offset (`2026-11-25T16:00:00+08:00`); dates as `YYYY-MM-DD`.

## Secrets
GitHub fine-grained token per device (repo `jarvis-data` only, contents read/write).
Never in the repo, prompts, logs or snapshot.md.

## snapshot.md (Jarvis's one-page context)
Built by `jobs/snapshot` (plain code, no Claude). At most ~60 lines, in this order:
date and time (Perth), now/next block, Important + Today to-dos (title, due, categories),
today's habits ticked/unticked, open `requests/`, then later phases add holdings and day
moves. No ids except in a short `ref:` suffix Jarvis needs for edits.

## Tests
For each new writer: two writers editing different items both survive; same item, newer
`updated` wins; an invalid item is refused; Perth date rolls over at midnight Perth, not UTC.
