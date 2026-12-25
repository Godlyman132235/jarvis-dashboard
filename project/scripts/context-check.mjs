#!/usr/bin/env node
// Keeps Claude Code pointed at the right files.
//   --start   (SessionStart hook) prints NOW.md and any problems into Claude's context
//   --stop    (Stop hook) asks Claude to update NOW.md if work was committed but NOW.md is old
//   --report  (default; `npm run context-check`) lists problems, exit code 1 if any
// Node built-ins only. Hooks never crash a session: on any error they say nothing and exit 0.

import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DAY_MS = 86_400_000;
const GIT_TIMEOUT_MS = 1500;
const MAX_START_WARNINGS = 12;

// Each repo's own "what happened" log (checked against its newest commit).
const BUILD_LOGS = {
  'jarvis-dashboard': 'docs/BUILD_LOG.md',
  'roamies-jarvis': 'docs/sahaj/plan/LOG.md',
};

// Built or tool folders that CLAUDE.md tells Claude to skip; they may not exist.
const IGNORED_TOP = new Set([
  'node_modules', 'dist', 'target', 'build', '.jobs', '.agents', '.aider-desk', '.impeccable',
  '.playwright-mcp', '.wrangler', '.git', '.vercel', '.next',
  'backup', 'loop', // GitHub backup and loop branch names, not folders
]);
const FILE_EXT = /\.(md|ts|tsx|js|mjs|cjs|json|css|yml|yaml|txt|sh|html)$/i;

// ---------------------------------------------------------------------------
// Settings (every path can be overridden with an environment variable for tests)
// ---------------------------------------------------------------------------

export function defaultConfig(env = process.env, home = homedir()) {
  const h = env.CONTEXT_HOME || home;
  return {
    home: h,
    nowPath: env.CONTEXT_NOW
      || join(h, 'Obsidian Vault', 'Obsidian notes', '2026-27 summer holidays', 'My personal AI assistant projects', 'NOW.md'),
    repos: env.CONTEXT_REPOS
      ? env.CONTEXT_REPOS.split(':').filter(Boolean)
      : [join(h, 'Developer', 'jarvis-dashboard'), join(h, 'Developer', 'roamies-jarvis')],
    startDir: env.CONTEXT_START || join(h, 'Developer', '00 Start here'),
    maxNowAgeDays: 7,
    minFreeGb: 10,
  };
}

// ---------------------------------------------------------------------------
// Pure helpers (these are what the tests call)
// ---------------------------------------------------------------------------

const plural = (n, one, many) => (n === 1 ? one : many);

export function stripFrontmatter(text) {
  const m = /^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/.exec(String(text));
  return m ? String(text).slice(m[0].length) : String(text);
}

// Returns the `updated:` date from the top of a note as a Date (UTC midnight), or null.
export function parseUpdated(text) {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(String(text));
  if (!fm) return null;
  const line = /^updated:\s*["']?(\d{4})-(\d{2})-(\d{2})/m.exec(fm[1]);
  if (!line) return null;
  const [y, mo, d] = [Number(line[1]), Number(line[2]), Number(line[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function ageInDays(date, nowMs) {
  return Math.floor((nowMs - date.getTime()) / DAY_MS);
}

export function nowNoteWarnings(text, nowMs, maxAgeDays = 7) {
  const updated = parseUpdated(text);
  if (!updated) return ["NOW.md has no 'updated:' date at the top."];
  const age = ageInDays(updated, nowMs);
  if (age > maxAgeDays) return [`NOW.md was last updated ${age} days ago (keep it within ${maxAgeDays}).`];
  return [];
}

// Backticked things in CLAUDE.md that look like file or folder paths.
export function extractPathTokens(markdown) {
  const text = String(markdown).replace(/```[\s\S]*?```/g, '');
  const seen = new Set();
  const out = [];
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    let tok = m[1].trim().replace(/#.*$/, '').replace(/:\d+(:\d+)?$/, '');
    if (!tok || /\s/.test(tok)) continue;
    if (/[<>*$|?{}()=!@]/.test(tok)) continue;
    if (/^(https?:|\/|\.\.?\/?$)/.test(tok) || tok.includes('://')) continue;
    if (tok.startsWith('~') && !tok.startsWith('~/')) continue;
    if (!(tok.includes('/') || FILE_EXT.test(tok))) continue;
    if (!tok.startsWith('~/') && IGNORED_TOP.has(tok.split('/')[0])) continue; // built/tool folders
    if (seen.has(tok)) continue;
    seen.add(tok);
    out.push(tok);
  }
  return out;
}

// Which of the paths CLAUDE.md names do not exist? `exists` is injected so tests need no disk.
// A path counts as present if it exists at the repo root, under app/src, app/src/lib, docs,
// api, or any extra folder given (the notes vault, the START HERE folder, docs/sahaj).
export function findMissingPaths(markdown, { repoRoot, home, exists, extraBases = [] }) {
  const bases = [
    repoRoot,
    join(repoRoot, 'app', 'src'),
    join(repoRoot, 'app', 'src', 'lib'),
    join(repoRoot, 'docs'),
    join(repoRoot, 'api'),
    ...extraBases,
  ];
  const missing = [];
  for (const tok of extractPathTokens(markdown)) {
    if (tok.startsWith('~/')) {
      const rel = tok.slice(2);
      const top = join(home, rel.split('/')[0]);
      if (!exists(top)) continue; // that whole area is not on this machine: nothing to compare
      if (!exists(join(home, rel))) missing.push(tok);
      continue;
    }
    if (!bases.some((b) => exists(join(b, tok)))) missing.push(tok);
  }
  return missing;
}

// `git worktree list --porcelain` -> list of worktree folders (first is the main one).
export function parseWorktrees(porcelain) {
  return String(porcelain)
    .split('\n')
    .filter((l) => l.startsWith('worktree '))
    .map((l) => l.slice('worktree '.length).trim());
}

// `df -k /` -> free space in GB, or null if it can't be read.
export function parseFreeGb(dfOutput) {
  const m = /\s(\d+)\s+(\d+)\s+(\d+)\s+\d+%/.exec(String(dfOutput));
  if (!m) return null;
  return Number(m[3]) / (1024 * 1024);
}

export function diskWarnings(freeGb, minGb = 10) {
  if (freeGb === null || freeGb === undefined) return [];
  if (freeGb < minGb) return [`Only ${freeGb.toFixed(1)} GB of disk space is free (keep at least ${minGb} GB).`];
  return [];
}

// Newest commit is more than a day newer than the log file -> the log was not updated.
export function logBehindWarning(repoName, lastCommitSec, logMtimeMs, logRel) {
  if (lastCommitSec == null || logMtimeMs == null) return [];
  const gap = lastCommitSec * 1000 - logMtimeMs;
  if (gap > DAY_MS) {
    return [`${repoName}: build log is behind (${logRel} is ${Math.floor(gap / DAY_MS)} days older than the newest commit).`];
  }
  return [];
}

// Stop hook: should Claude be asked to update NOW.md before stopping?
export function stopDecision({ stopHookActive, nowMs, nowMtimeMs, lastCommitSec, nowPath, sessionStartMs = null, windowHours = 12 }) {
  if (stopHookActive === true) return null;
  if (lastCommitSec == null || Number.isNaN(Number(lastCommitSec))) return null;
  const commitMs = Number(lastCommitSec) * 1000;
  if (nowMs - commitMs > windowHours * 3_600_000) return null; // no recent work
  if (sessionStartMs != null && commitMs < sessionStartMs) return null; // committed before this session
  if (nowMtimeMs != null && nowMtimeMs >= commitMs) return null; // NOW.md already updated since
  return {
    decision: 'block',
    reason: `You committed work this session but NOW.md wasn't updated. Update NOW.md (${nowPath}) in a few lines: what changed, what's next. Then stop.`,
  };
}

// Text printed by --start.
export function formatStart(nowText, warnings, nowPath, maxWarnings = MAX_START_WARNINGS) {
  const lines = ['## NOW.md (read first)'];
  if (nowText === null || nowText === undefined) {
    lines.push(`NOW.md was not found at ${nowPath}.`);
  } else {
    const body = stripFrontmatter(nowText).trim().split('\n');
    lines.push(...(body.length > 80 ? [...body.slice(0, 80), '(NOW.md is longer than 80 lines: shorten it)'] : body));
  }
  lines.push('', '## Context check');
  if (warnings.length === 0) {
    lines.push('- All clear.');
  } else {
    lines.push(...warnings.slice(0, maxWarnings).map((w) => `- ${w}`));
    if (warnings.length > maxWarnings) {
      lines.push(`- ...and ${warnings.length - maxWarnings} more (run: npm run context-check).`);
    }
  }
  return `${lines.join('\n')}\n`;
}

// Text and exit code for --report.
export function formatReport(warnings) {
  if (warnings.length === 0) return { text: 'Context check: all clear.\n', code: 0 };
  const head = `Context check: ${warnings.length} ${plural(warnings.length, 'thing', 'things')} to look at.`;
  return { text: `${[head, ...warnings.map((w) => `- ${w}`)].join('\n')}\n`, code: 1 };
}

// ---------------------------------------------------------------------------
// Checks that touch the machine
// ---------------------------------------------------------------------------

function makeGit(deadlineMs) {
  return (repo, args) => {
    if (Date.now() > deadlineMs) return null;
    try {
      return execFileSync('git', ['-C', repo, ...args], {
        encoding: 'utf8',
        timeout: GIT_TIMEOUT_MS,
        stdio: ['ignore', 'pipe', 'ignore'],
        env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
      }).trim();
    } catch {
      return null;
    }
  };
}

const tilde = (p, home) => (home && p.startsWith(`${home}/`) ? `~${p.slice(home.length)}` : p);
const isRepo = (repo) => existsSync(join(repo, '.git'));

function safe(fn) {
  try { return fn() || []; } catch { return []; }
}

function checkNow(cfg, nowMs) {
  if (!existsSync(dirname(cfg.nowPath))) return [];
  if (!existsSync(cfg.nowPath)) return [`NOW.md is missing (it should be at ${tilde(cfg.nowPath, cfg.home)}).`];
  return nowNoteWarnings(readFileSync(cfg.nowPath, 'utf8'), nowMs, cfg.maxNowAgeDays);
}

function checkUnpushed(repo, git) {
  const name = basename(repo);
  if (!git(repo, ['remote'])) return []; // no remote: nothing to compare against
  const out = git(repo, ['log', '--branches', '--not', '--remotes', '--oneline']);
  const n = out ? out.split('\n').filter(Boolean).length : 0;
  if (n === 0) return [];
  return [`${name}: ${n} saved ${plural(n, 'change is', 'changes are')} not backed up on GitHub yet.`];
}

function checkWorktrees(repo, git, home) {
  const name = basename(repo);
  const list = parseWorktrees(git(repo, ['worktree', 'list', '--porcelain']) || '');
  // The loop's copy and the app installer's build copy are meant to be there.
  const extra = list.slice(1).filter((p) => !/\/loop-copies\/|\/Library\/Caches\/roamies-build$/.test(p));
  if (!extra.length) return [];
  const shown = extra.slice(0, 3).map((p) => tilde(p, home)).join(', ');
  const more = extra.length > 3 ? ` and ${extra.length - 3} more` : '';
  return [`${name} has ${extra.length} extra working ${plural(extra.length, 'copy', 'copies')} open (git worktree): ${shown}${more}.`];
}

function checkClaudeMd(repo, cfg) {
  const file = join(repo, 'CLAUDE.md');
  if (!existsSync(file)) return [];
  const vaultProject = dirname(cfg.nowPath);
  const missing = findMissingPaths(readFileSync(file, 'utf8'), {
    repoRoot: repo,
    home: cfg.home,
    exists: existsSync,
    extraBases: [
      vaultProject, join(vaultProject, 'Jarvis app'), cfg.startDir, join(repo, 'docs', 'sahaj'),
      ...cfg.repos.filter((r) => r !== repo), // a map may point into the sibling repo (e.g. docs/sahaj/)
    ],
  });
  return missing.map((tok) => `${basename(repo)}/CLAUDE.md lists a path that is missing: ${tok}`);
}

function findBrokenLinks(dir, depth = 0) {
  const broken = [];
  if (depth > 4) return broken;
  let entries = [];
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return broken; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isSymbolicLink()) {
      if (!existsSync(p)) broken.push(p); // existsSync follows the link
    } else if (e.isDirectory()) {
      broken.push(...findBrokenLinks(p, depth + 1));
    }
  }
  return broken;
}

function checkStartShortcuts(cfg) {
  if (!existsSync(cfg.startDir)) return [];
  return findBrokenLinks(cfg.startDir).map(
    (p) => `Broken shortcut in ${basename(cfg.startDir)}: ${p.slice(cfg.startDir.length + 1)}`,
  );
}

function checkDisk(cfg) {
  const out = execFileSync('df', ['-k', '/'], { encoding: 'utf8', timeout: GIT_TIMEOUT_MS, stdio: ['ignore', 'pipe', 'ignore'] });
  return diskWarnings(parseFreeGb(out), cfg.minFreeGb);
}

function checkLog(repo, git) {
  const name = basename(repo);
  const rel = BUILD_LOGS[name];
  if (!rel) return [];
  const logFile = join(repo, rel);
  if (!existsSync(logFile)) return [];
  const sec = git(repo, ['log', '-1', '--format=%ct', 'HEAD']);
  if (!sec) return [];
  return logBehindWarning(name, Number(sec), statSync(logFile).mtimeMs, rel);
}

export function runChecks(cfg = defaultConfig(), nowMs = Date.now(), budgetMs = 2400) {
  const git = makeGit(Date.now() + budgetMs);
  const warnings = [];
  warnings.push(...safe(() => checkNow(cfg, nowMs)));
  for (const repo of cfg.repos) {
    if (!existsSync(repo)) continue;
    if (isRepo(repo)) {
      warnings.push(...safe(() => checkUnpushed(repo, git)));
      warnings.push(...safe(() => checkWorktrees(repo, git, cfg.home)));
    }
    warnings.push(...safe(() => checkClaudeMd(repo, cfg)));
    if (isRepo(repo)) warnings.push(...safe(() => checkLog(repo, git)));
  }
  warnings.push(...safe(() => checkStartShortcuts(cfg)));
  warnings.push(...safe(() => checkDisk(cfg)));
  return warnings;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

async function readStdin(timeoutMs = 800) {
  if (process.stdin.isTTY) return {};
  return new Promise((resolve) => {
    let data = '';
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); }
    };
    const timer = setTimeout(finish, timeoutMs);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => { data += d; });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
  });
}

function isMain() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

// When this session began: the transcript file is created at session start.
function sessionStart(transcriptPath) {
  try {
    if (typeof transcriptPath !== 'string' || !existsSync(transcriptPath)) return null;
    const st = statSync(transcriptPath);
    return st.birthtimeMs > 0 ? st.birthtimeMs : null;
  } catch { return null; }
}

function runStop(cfg, input) {
  if (input.stop_hook_active === true) return;
  if (!existsSync(dirname(cfg.nowPath))) return;
  const git = makeGit(Date.now() + 2000);
  const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
  if (!git(cwd, ['rev-parse', '--show-toplevel'])) return;
  const sec = git(cwd, ['log', '-1', '--format=%ct', 'HEAD']);
  const decision = stopDecision({
    stopHookActive: input.stop_hook_active,
    nowMs: Date.now(),
    nowMtimeMs: existsSync(cfg.nowPath) ? statSync(cfg.nowPath).mtimeMs : null,
    lastCommitSec: sec ? Number(sec) : null,
    nowPath: cfg.nowPath,
    sessionStartMs: sessionStart(input.transcript_path),
  });
  if (decision) process.stdout.write(`${JSON.stringify(decision)}\n`);
}

async function main() {
  if (process.env.CLAUDE_LOOP && !process.argv.includes('--report')) return; // loop runs get their context from the step card
  const mode = process.argv.includes('--start') ? 'start' : process.argv.includes('--stop') ? 'stop' : 'report';
  const cfg = defaultConfig();

  if (mode === 'stop') {
    runStop(cfg, await readStdin());
    return;
  }
  if (mode === 'start') {
    await readStdin(300);
    let nowText = null;
    try { nowText = existsSync(cfg.nowPath) ? readFileSync(cfg.nowPath, 'utf8') : null; } catch { /* shown as not found */ }
    process.stdout.write(formatStart(nowText, runChecks(cfg), cfg.nowPath));
    return;
  }
  const { text, code } = formatReport(runChecks(cfg));
  process.stdout.write(text);
  process.exitCode = code;
}

if (isMain()) {
  const hookMode = process.argv.includes('--start') || process.argv.includes('--stop');
  main()
    .catch((err) => {
      try { process.stderr.write(`context-check: could not finish (${err && err.message})\n`); } catch { /* ignore */ }
      if (!hookMode) process.exitCode = 1;
    })
    .finally(() => process.exit(hookMode ? 0 : (process.exitCode ?? 0)));
}
