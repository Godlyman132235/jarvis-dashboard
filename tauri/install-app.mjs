// Puts the app that was just built into Applications, always as ONE app (npm run mac:install).
// On 17 Dec 2026 Sahaj's Jarvis.app had become "Dashboard.app" and his Dock followed it, while every later install made a
// second, newer Jarvis.app: his Dock kept opening the old one, without the China tab and the insider trades. So the new app
// takes the place of the one he has, under the name it has, and any second copy goes to ~/Archive/Apps as a zip (a zip can't
// be opened by mistake, and nothing is deleted).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const NAMES = ['Dashboard', 'Jarvis'] // the name his Dock has first
const ID = 'dev.jarvis.dashboard'

/** Which app the new one replaces, and which other copies are put away. here: the names found that are really this app. */
export function plan(here) {
  const mine = NAMES.filter((n) => here.includes(n))
  return { target: mine[0] ?? 'Jarvis', putAway: mine.slice(1) }
}

const idOf = (app) => {
  try { return execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleIdentifier', `${app}/Contents/Info.plist`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return null }
}
const running = (apps) => apps.some((a) => { try { execFileSync('pgrep', ['-f', `${a}/Contents/MacOS/`]); return true } catch { return false } })

async function main() {
  const built = fileURLToPath(new URL('./src-tauri/target/release/bundle/macos/Jarvis.app', import.meta.url))
  if (idOf(built) !== ID) throw new Error(`No built app at ${built}`)
  const at = (n) => `/Applications/${n}.app`
  const { target, putAway } = plan(NAMES.filter((n) => existsSync(at(n)) && idOf(at(n)) === ID)) // somebody else's Dashboard.app is left alone
  const apps = [target, ...putAway].map(at)
  if (running(apps)) {
    try { execFileSync('osascript', ['-e', `tell application id "${ID}" to quit`], { stdio: 'ignore', timeout: 10_000 }) } catch { /* checked below */ }
    for (let i = 0; i < 20 && running(apps); i++) await new Promise((r) => setTimeout(r, 500))
    if (running(apps)) throw new Error('The app is still open. Quit it from its menu bar icon, then run this again. Nothing was changed.')
  }
  // Copied next to its place first, so a copy that fails leaves the app he has as it was.
  const fresh = `/Applications/.${target}.new.app`
  rmSync(fresh, { recursive: true, force: true })
  execFileSync('ditto', [built, fresh])
  rmSync(at(target), { recursive: true, force: true })
  renameSync(fresh, at(target))
  const archive = path.join(os.homedir(), 'Archive', 'Apps')
  for (const n of putAway) {
    mkdirSync(archive, { recursive: true })
    const zip = path.join(archive, `${n} (second copy, ${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}).zip`)
    execFileSync('ditto', ['-c', '-k', '--keepParent', at(n), zip])
    execFileSync('unzip', ['-tq', zip], { stdio: 'ignore' }) // only put away once the zip reads back whole
    rmSync(at(n), { recursive: true, force: true })
    console.log(`Second copy put away: ${zip}`)
  }
  execFileSync('touch', [at(target)])
  execFileSync('open', [at(target)])
  console.log(`Installed and opened ${at(target)}`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exit(1) })
