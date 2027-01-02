#!/usr/bin/env node
// Keeps the Roamies plan folder up to date by itself (roamies-jarvis/docs/sahaj/plan/).
//   --hook   (Claude Code Stop hook) runs after every reply; may ask Claude to fill in the status part
//   --start  (Claude Code SessionStart hook) same refresh, never asks anything
//   (none)   `npm run plan-log`: refresh now and say what changed
// What it does: 1. copies Sahaj's Obsidian note into the folder when he has changed it (one way);
//               2. adds every new commit in Roamies and Jarvis to the history table in LOG.md.
// Node built-ins only, never deletes anything, never commits. A hook must not break a session: errors = say nothing.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLAN_REL = 'docs/sahaj/plan/';
const LOG_REL = `${PLAN_REL}LOG.md`;
const NOTES_ONLY = [PLAN_REL, 'docs/sahaj/handoffs/']; // commits that only touch these are notes, not work
const START = /<!-- history:start since=(\S+) -->/;
const END = '<!-- history:end -->';
const TABLE_HEAD = '| When | App | Save | What changed |\n|---|---|---|---|';

export function defaultConfig(home = homedir()) {
  const dev = join(home, 'Developer');
  const roamies = join(dev, 'roamies-jarvis');
  return {
    logPath: join(roamies, LOG_REL),
    notePath: join(home, 'Obsidian Vault', 'Obsidian notes', '2026-27 summer holidays',
      'My personal AI assistant projects', 'Roamies', 'Improvements for personalised AI assistant.md'),
    noteCopy: join(roamies, PLAN_REL, '1-improvements.md'),
    repos: [{ name: 'Roamies', path: roamies }, { name: 'Jarvis', path: join(dev, 'jarvis-dashboard') }],
  };
}

// `git log` text (see gitLog) -> commits. Commits that only touch the plan or handoff folder are left out, or the log would log itself.
export function parseCommits(text, app) {
  return String(text).split('\x1e').map((c) => c.trim()).filter(Boolean).map((c) => {
    const [head, ...files] = c.split('\n');
    const [hash, authored, committed, ...subject] = head.split('\x1f');
    return { app, hash, authored: Number(authored), committed: Number(committed), subject: subject.join(' '), files: files.filter(Boolean) };
  }).filter((c) => !(c.files.length && c.files.every((f) => NOTES_ONLY.some((d) => f.startsWith(d)))));
}

export function perthTime(sec) {
  return new Date((sec + 8 * 3600) * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

const cell = (s) => s.replace(/\s+/g, ' ').replace(/\|/g, '/').replace(/<!--|-->/g, '').trim();
const row = (c) => `| ${perthTime(c.authored)} | ${c.app} | ${c.hash} | ${cell(c.subject)} |`;
// The same commit after an amend or a rebase has a new hash but the same author time and words.
const sameWork = (line) => line.split('|').filter((_, i) => i !== 3).join('|');

// Adds the missing rows, newest first. Everything outside the two markers stays exactly as written.
export function addHistory(log, commits) {
  const m = START.exec(log);
  const end = log.indexOf(END);
  if (!m || end < m.index) return { log, added: [] };
  const from = m.index + m[0].length;
  const rows = log.slice(from, end).split('\n').filter((l) => /^\| \d{4}-/.test(l));
  const hashes = new Set(rows.map((r) => r.split('|')[3].trim()));
  const seen = new Set(rows.map(sameWork));
  const added = [];
  for (const c of commits) {
    if (hashes.has(c.hash) || seen.has(sameWork(row(c)))) continue;
    seen.add(sameWork(row(c)));
    added.push(c);
  }
  if (!added.length) return { log, added };
  const all = [...rows, ...added.map(row)].sort((a, b) => (a.slice(0, 18) < b.slice(0, 18) ? 1 : a.slice(0, 18) > b.slice(0, 18) ? -1 : 0));
  return { log: `${log.slice(0, from)}\n${TABLE_HEAD}\n${all.join('\n')}\n${log.slice(end)}`, added };
}

// Commits whose status part nobody has written up yet: LOG.md was neither in the commit nor changed after it.
export function needsStatus(commits, logMtimeMs) {
  return commits.filter((c) => !c.files.includes(LOG_REL) && logMtimeMs < c.committed * 1000);
}

export function noteWithHeader(note) {
  return `> Copy of Sahaj's Obsidian note "Improvements for personalised AI assistant". Edit the note in Obsidian, not here:\n> this copy refreshes by itself.\n\n${note}`;
}

function git(repo, args) {
  try {
    return execFileSync('git', ['-C', repo, ...args], {
      encoding: 'utf8', timeout: 4000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
    });
  } catch { return ''; }
}

const gitLog = (repo, since) => git(repo, ['-c', 'core.quotePath=false', 'log', '--exclude=backup/*', '--branches', '--no-merges',
  `--since=${since}`, '--name-only', '--format=%x1e%h%x1f%at%x1f%ct%x1f%s']);

function save(path, text) {
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

export function refresh(cfg = defaultConfig()) {
  const done = { note: false, added: [], unwritten: [] };
  if (!existsSync(cfg.logPath)) return done;
  if (existsSync(cfg.notePath)) {
    const note = readFileSync(cfg.notePath, 'utf8');
    const want = noteWithHeader(note);
    if (note.trim() && (!existsSync(cfg.noteCopy) || readFileSync(cfg.noteCopy, 'utf8') !== want)) {
      save(cfg.noteCopy, want);
      done.note = true;
    }
  }
  const log = readFileSync(cfg.logPath, 'utf8');
  const since = START.exec(log)?.[1];
  if (!since) return done;
  const mtime = statSync(cfg.logPath).mtimeMs;
  const commits = cfg.repos.flatMap((r) => parseCommits(gitLog(r.path, since), r.name));
  const res = addHistory(log, commits);
  if (res.added.length) save(cfg.logPath, res.log);
  done.added = res.added;
  done.unwritten = needsStatus(res.added, mtime);
  return done;
}

export function stopAnswer(done, input, cfg) {
  if (input.stop_hook_active === true) return null;
  const cwd = `${typeof input.cwd === 'string' ? input.cwd : ''}${sep}`;
  const here = cfg.repos.find((r) => cwd.startsWith(`${r.path}${sep}`));
  const mine = here ? done.unwritten.filter((c) => c.app === here.name) : [];
  if (!mine.length) return null;
  return {
    decision: 'block',
    reason: `The plan log added ${mine.map((c) => c.hash).join(', ')} to its history. If this work belongs to the Roamies plan, `
      + `update the top of ${cfg.logPath} ("Where we're up to" and the step table: what's done, how it was checked, what's next, what's waiting on Sahaj), `
      + 'then save only that folder: ROAMIES_NO_INSTALL=1 git -C ~/Developer/roamies-jarvis commit -m "Plan log: <step>" -- docs/sahaj/plan. '
      + 'If it does not belong to the plan, just stop.',
  };
}

async function readStdin(timeoutMs = 800) {
  if (process.stdin.isTTY) return {};
  return new Promise((resolve) => {
    let data = '';
    const finish = () => { clearTimeout(timer); try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } };
    const timer = setTimeout(finish, timeoutMs);
    process.stdin.setEncoding('utf8').on('data', (d) => { data += d; }).on('end', finish).on('error', finish);
  });
}

async function main() {
  if (process.env.CLAUDE_LOOP) return; // the loop keeps its own log
  const cfg = defaultConfig();
  const hook = process.argv.includes('--hook');
  const input = hook ? await readStdin() : {};
  const done = refresh(cfg);
  if (hook) {
    const answer = stopAnswer(done, input, cfg);
    if (answer) process.stdout.write(`${JSON.stringify(answer)}\n`);
  } else if (!process.argv.includes('--start')) {
    process.stdout.write(`Plan log: ${done.added.length} new line(s) in the history; Obsidian note ${done.note ? 'copied again' : 'already up to date'}.\n`);
  }
}

let isMain = false;
try { isMain = realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { /* imported */ }
if (isMain) {
  const quiet = process.argv.includes('--hook') || process.argv.includes('--start');
  main().catch((e) => { if (!quiet) { process.stderr.write(`plan-log: ${e.message}\n`); process.exitCode = 1; } })
    .finally(() => process.exit(process.exitCode ?? 0));
}
