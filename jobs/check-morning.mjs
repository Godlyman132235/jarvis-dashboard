// Checks morning/latest.json before Claude's morning routine saves it (step J051). Plain Node, no packages:
//   node ../jarvis-dashboard/jobs/check-morning.mjs morning/latest.json
// Prints "ok" and exits 0, or lists every problem and exits 1. It never repeats the text it refused.
// The timer that sends the message checks the file again with the same rules (jobs/morning-rules.mjs).
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { MAX, morningProblems } from './morning-rules.mjs'

const perthDay = (now) => new Date(now + 8 * 3600_000).toISOString().slice(0, 10)

/** Problems in the file's text; `now` decides which day it must be for. */
export function checkMorning(text, now = Date.now()) {
  if (Buffer.byteLength(text) > MAX.bytes) return ['the file is too big: only sender and topic belong in it']
  let file
  try {
    file = JSON.parse(text)
  } catch {
    return ['the file is not valid JSON']
  }
  const problems = morningProblems(file)
  if (file?.day !== perthDay(now)) problems.push(`day must be today in Perth (${perthDay(now)})`)
  return problems
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let problems
  try {
    problems = checkMorning(readFileSync(process.argv[2] ?? 'morning/latest.json', 'utf8'))
  } catch {
    problems = ['the file could not be opened']
  }
  console.log(problems.length ? problems.join('\n') : 'ok')
  process.exit(problems.length ? 1 : 0)
}
