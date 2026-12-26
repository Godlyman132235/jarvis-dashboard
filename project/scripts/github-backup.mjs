#!/usr/bin/env node
// Backs up Roamies and the Jarvis dashboard to GitHub without anyone having to remember.
//   --hook     (Stop + SessionStart hooks, in the background) backs up; tells Claude only about new problems
//   --start    (SessionStart hook) prints problems left over from the last backup
//   --now      `npm run backup`: back up and say what happened
//   --list     `npm run backup:list -- roamies-jarvis`: dated restore points
//   --restore <repo> <id>: put a restore point's files on a new branch (nothing is committed or lost)
//
// What it does for each repo:
//   1. Pushes new commits on working branches to the same branch. Never main, never forced.
//   2. Saves everything else (unfinished edits, unpushed main, rewritten commits) as one dated
//      commit on `backup/auto`. The project sits in `project/` there, so GitHub Actions and Vercel
//      ignore it. Uses its own temporary index: your files, branch and staged changes are untouched,
//      and no git hooks run (so Roamies does not reinstall).
//   3. Leaves out anything that looks like a password or key, and says so.
// Node built-ins only.

import { execFileSync } from 'node:child_process';
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync,
  statSync, utimesSync, writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_FILE_BYTES = 45 * 1024 * 1024; // GitHub refuses 100 MB and warns at 50
const LOCK_STALE_MS = 5 * 60_000;
const PROTECTED = new Set(['main', 'master']); // Sahaj approves these himself
const BACKUP_BRANCH = 'backup/auto';

export function defaultConfig(env = process.env, home = homedir()) {
  const dev = join(home, 'Developer');
  return {
    repos: [join(dev, 'jarvis-dashboard'), join(dev, 'roamies-jarvis')],
    // Files git does not carry in the repo itself, copied into `extras/` of each restore point.
    extras: {
      'jarvis-dashboard': [
        { from: join(dev, '00 Start here', 'MAP.md'), to: 'MAP.md' },
        { from: join(dev, 'My AI projects.code-workspace'), to: 'My AI projects.code-workspace' },
      ],
      'roamies-jarvis': [
        { from: join(dev, 'roamies-jarvis', '.claude', 'settings.json'), to: 'claude/settings.json' },
        { from: join(dev, 'roamies-jarvis', '.claude', 'skills'), to: 'claude/skills' },
      ],
    },
    // Hooks only act for sessions started in one of these folders.
    watched: [dev, join(home, 'Obsidian Vault', 'Obsidian notes', '2026-27 summer holidays', 'My personal AI assistant projects')],
    skipWorktrees: [join(home, 'Library', 'Caches')], // the Roamies auto-install build copy
    stateDir: env.BACKUP_STATE || join(home, '.claude', 'github-backup'),
  };
}

// ---------------------------------------------------------------------------
// Secrets
// ---------------------------------------------------------------------------

const SECRET_PATTERNS = [
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})/g],
  ['AI provider key', /\b(?:sk-(?:ant|or|proj)-[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{40,}|nvapi-[A-Za-z0-9_-]{30,})/g],
  ['Google key', /\bAIza[A-Za-z0-9_-]{35}/g],
  ['AWS key', /\bAKIA[A-Z0-9]{16}\b/g],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{20,}/g],
  ['Discord webhook', /discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d{15,}\/[A-Za-z0-9_-]{50,}/g],
  ['Discord bot token', /\b[MNO][A-Za-z0-9_-]{23,27}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,}/g],
  ['private key', /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----\s*(?:\\n)?[A-Za-z0-9+/=]{20,}/g],
];
const SECRET_FILE = /(^|\/)(\.env(\.(?!example$)[^/]*)?|\.dev\.vars|auth\.json|id_(rsa|ed25519)|[^/]+\.(p12|pfx|token))$/;

// Kinds of secret in the text. A line marked `not-a-secret` is ignored (for made-up test keys).
export function findSecrets(text, already = '') {
  const lines = String(text).split('\n').filter((l) => !l.includes('not-a-secret')).join('\n');
  const kinds = new Set();
  for (const [kind, re] of SECRET_PATTERNS) {
    for (const m of lines.matchAll(re)) if (!String(already).includes(m[0])) kinds.add(kind);
  }
  return [...kinds];
}

export const isSecretFile = (path) => SECRET_FILE.test(path);

// ---------------------------------------------------------------------------
// Git helpers
// ---------------------------------------------------------------------------

function run(cwd, args, { env = {}, input, timeout = 30_000, buffer = false } = {}) {
  const out = execFileSync('git', ['-C', cwd, '-c', 'core.quotepath=off', ...args], {
    input,
    timeout,
    maxBuffer: 512 * 1024 * 1024,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    env: { ...cleanEnv(), GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', ...env },
  });
  return buffer ? out : out.toString('utf8').replace(/\n$/, '');
}

// A hook started from inside git would pass on GIT_DIR and friends and point us at the wrong repo.
function cleanEnv() {
  return Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
}

const tryRun = (cwd, args, opts) => { try { return run(cwd, args, opts); } catch { return null; } };
const isAncestor = (cwd, a, b) => tryRun(cwd, ['merge-base', '--is-ancestor', a, b]) !== null;
const refSha = (cwd, ref) => tryRun(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]);

const PUSHED = ['--not', '--exclude=origin/backup/*', '--remotes=origin'];
const countNew = (cwd, tip, not) => Number(run(cwd, ['rev-list', '--count', tip, ...not]));

// 'rejected' = GitHub has something newer on that branch; 'failed' = offline, signed out, refused...
function push(cwd, spec) {
  try {
    run(cwd, ['push', '--quiet', 'origin', spec], { timeout: 60_000 });
    return { ok: true };
  } catch (err) {
    const text = String(err.stderr || err.message || '');
    if (/non-fast-forward|fetch first/i.test(text)) return { ok: false, why: 'rejected' };
    return { ok: false, why: 'failed', text: explainPushError(text) };
  }
}

export function explainPushError(text) {
  if (/could not resolve host|unable to access|timed out|ETIMEDOUT|network|connection/i.test(text) && !/40[13]/.test(text)) {
    return "couldn't reach GitHub (is the internet on?). It will try again after the next reply";
  }
  if (/authentication|could not read (username|password)|40[13]|permission/i.test(text)) {
    return 'GitHub did not accept the sign-in on this Mac. Fix: run `gh auth login`';
  }
  const line = text.split('\n').find((l) => /error|remote:|fatal/i.test(l)) || 'unknown reason';
  return `GitHub refused the upload (${line.trim().slice(0, 160)})`;
}

// ---------------------------------------------------------------------------
// Step 1: commits on working branches
// ---------------------------------------------------------------------------

// Kinds of secret in the commits GitHub does not have yet.
function secretsInCommits(cwd, tip) {
  const log = run(cwd, ['log', '-p', '-U0', '--no-color', '--no-ext-diff', '--format=', tip, ...PUSHED]);
  return findSecrets(log.split('\n').filter((l) => l.startsWith('+')).join('\n'));
}

// Returns tips that could not go to their own branch, to be kept by the restore point instead.
function pushBranches(repo, report) {
  const keep = [];
  const branches = run(repo, ['for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads']).split('\n').filter(Boolean);
  for (const b of branches) {
    const tip = `refs/heads/${b}`;
    if (b.startsWith('backup/') || countNew(repo, tip, PUSHED) === 0) continue;
    const secrets = secretsInCommits(repo, tip);
    if (secrets.length) {
      report.problems.push(`branch ${b} was not uploaded: its commits contain what looks like a ${secrets.join(' and a ')}`);
      continue;
    }
    const remote = refSha(repo, `refs/remotes/origin/${b}`);
    if (PROTECTED.has(b) || (remote && !isAncestor(repo, remote, tip))) { keep.push(refSha(repo, tip)); continue; }
    const res = push(repo, `${tip}:${tip}`);
    if (res.ok) report.done.push(`uploaded new commits on ${b}`);
    else {
      keep.push(refSha(repo, tip));
      if (res.why === 'failed') { report.problems.push(res.text); report.offline = true; return keep; }
    }
  }
  return keep;
}

// ---------------------------------------------------------------------------
// Step 2: the restore point
// ---------------------------------------------------------------------------

const README = `# Automatic backups

Made by \`scripts/github-backup.mjs\` in jarvis-dashboard. Each commit on this branch is one dated
restore point: \`project/\` is the whole project at that moment (unfinished edits included) and
\`extras/\` holds loose files that live outside the project.

Never merge this branch. To go back, ask Claude: "put this project back to how it was on <day>".
`;
// Tells Vercel to ignore this branch. (Actions finds no workflows because they sit under project/.)
const VERCEL = `${JSON.stringify({ git: { deploymentEnabled: false } }, null, 2)}\n`;

function listFiles(path) {
  let st;
  try { st = lstatSync(path); } catch { return []; }
  if (st.isFile()) return [path];
  if (!st.isDirectory()) return [];
  return readdirSync(path).sort().flatMap((n) => (n === '.DS_Store' ? [] : listFiles(join(path, n))));
}

// The project's files right now, minus secrets and giant files, as a git tree.
function projectTree(dir, tmp, baseline, report) {
  const env = { GIT_INDEX_FILE: join(tmp, 'project-index') };
  const index = run(dir, ['rev-parse', '--path-format=absolute', '--git-path', 'index']);
  if (existsSync(index)) {
    const { atime, mtime } = statSync(index);
    copyFileSync(index, env.GIT_INDEX_FILE);
    // Keep its time. Git re-reads a file changed in the same second as the index; a copy that looks newer
    // makes git trust the old size and time, and miss an edit of the same length.
    utimesSync(env.GIT_INDEX_FILE, atime, mtime);
  }
  const big = run(dir, ['ls-files', '-z', '-m', '-o', '--exclude-standard']).split('\0').filter((p) => {
    try { return p && lstatSync(join(dir, p)).size > MAX_FILE_BYTES; } catch { return false; }
  });
  run(dir, ['add', '-A', '--', '.', ...big.map((p) => `:(exclude,literal)${p}`)], { env, timeout: 60_000 });
  for (const p of big) report.problems.push(`${p} is too big for GitHub, so it is not backed up`);

  let tree = run(dir, ['write-tree'], { env });
  const changes = (from) => run(dir, ['diff-tree', '-r', '-z', '--no-renames', '--diff-filter=AMT', from, tree]).split('\0');
  const diff = changes(baseline);
  // Files identical to a commit GitHub already has are not news: skip them.
  const unsent = refSha(dir, 'HEAD') && countNew(dir, 'HEAD', PUSHED) === 0
    ? new Set(changes('HEAD').filter((_, i) => i % 2 === 1)) : null;
  let removed = false;
  for (let i = 0; i + 1 < diff.length; i += 2) {
    const [, mode, oldSha, newSha] = diff[i].split(' ');
    const path = diff[i + 1];
    if (unsent && !unsent.has(path)) continue;
    if (mode === '160000') continue; // a nested repo: git stores only a pointer
    const old = /^0+$/.test(oldSha) ? '' : run(dir, ['cat-file', 'blob', oldSha]);
    const kinds = isSecretFile(path) ? ['private settings file'] : findSecrets(run(dir, ['cat-file', 'blob', newSha]), old);
    if (!kinds.length) continue;
    report.problems.push(`${path} was left out: it looks like it contains a ${kinds.join(' and a ')}`);
    removed = true;
    if (/^0+$/.test(oldSha)) run(dir, ['update-index', '--force-remove', '--', path], { env });
    else run(dir, ['update-index', '--cacheinfo', `${mode},${oldSha},${path}`], { env });
  }
  if (removed) tree = run(dir, ['write-tree'], { env });
  return tree;
}

function wrapTree(dir, tmp, project, extras, report) {
  const env = { GIT_INDEX_FILE: join(tmp, 'outer-index') };
  const add = (path, buf) => {
    const sha = run(dir, ['hash-object', '-w', '--stdin'], { input: buf });
    run(dir, ['update-index', '--add', '--cacheinfo', `100644,${sha},${path}`], { env });
  };
  run(dir, ['read-tree', '--empty'], { env });
  run(dir, ['read-tree', '--prefix=project/', project], { env });
  add('README.md', README);
  add('vercel.json', VERCEL);
  for (const { from, to } of extras) {
    for (const file of listFiles(from)) {
      const buf = readFileSync(file);
      const inside = relative(from, file);
      if (isSecretFile(file) || findSecrets(buf.toString('utf8')).length) {
        report.problems.push(`${basename(file)} was left out: it looks like it contains a password or key`);
      } else add(`extras/${inside ? `${to}/${inside}` : to}`, buf);
    }
  }
  return run(dir, ['write-tree'], { env });
}

export function stamp(date) {
  const day = date.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  return `${day}, ${date.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}`;
}

function saveRestorePoint(dir, branch, extras, keep, report) {
  const pending = `refs/claude-backup/${branch}`; // survives being offline
  const tracking = `refs/remotes/origin/${branch}`;
  const tmp = mkdtempSync(join(tmpdir(), 'github-backup-'));
  try {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const local = refSha(dir, pending);
      const remote = refSha(dir, tracking);
      const prev = local && (!remote || !isAncestor(dir, local, remote)) ? local : remote;
      const head = refSha(dir, 'HEAD');
      const baseline = prev
        ? `${prev}:project`
        : tryRun(dir, ['merge-base', 'HEAD', 'refs/remotes/origin/main']) || run(dir, ['hash-object', '-t', 'tree', '/dev/null']);
      const seen = { ...report, problems: [] };
      const tree = wrapTree(dir, tmp, projectTree(dir, tmp, baseline, seen), extras, seen);
      if (attempt === 0) report.problems.push(...seen.problems);

      // Commits GitHub does not have yet travel as parents of the restore point.
      const known = ['--not', '--remotes=origin', ...(prev ? [prev] : [])];
      const orphans = keep.filter((sha) => countNew(dir, sha, known) > 0);
      const sameFiles = prev && run(dir, ['rev-parse', `${prev}^{tree}`]) === tree;
      let commit = prev;
      if (!sameFiles || orphans.length || (remote && prev !== remote && !isAncestor(dir, remote, prev))) {
        const parents = [...new Set([prev, remote, secretsInCommits(dir, head).length ? null : head, ...orphans].filter(Boolean))];
        const where = tryRun(dir, ['symbolic-ref', '--short', 'HEAD']) || 'no branch';
        commit = run(dir, ['commit-tree', tree, ...parents.flatMap((p) => ['-p', p]),
          '-m', `Backup ${stamp(new Date())} (${where})`, '-m', '[skip ci]']);
        run(dir, ['update-ref', pending, commit]);
      }
      if (commit === remote) return;
      if (report.offline) return; // kept on this Mac; the next run uploads it
      const res = push(dir, `${commit}:refs/heads/${branch}`);
      if (res.ok) { report.done.push(`saved restore point ${commit.slice(0, 7)}`); return; }
      if (res.why === 'rejected' && attempt === 0) {
        run(dir, ['fetch', '--quiet', 'origin', `+refs/heads/${branch}:${tracking}`], { timeout: 60_000 });
        continue;
      }
      report.problems.push(res.text || 'GitHub kept refusing the restore point');
      return;
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Whole run
// ---------------------------------------------------------------------------

const within = (path, folder) => path === folder || path.startsWith(`${folder}/`);

export function backupRepo(repo, cfg) {
  const report = { repo: basename(repo), problems: [], done: [], offline: false };
  try {
    if (!existsSync(join(repo, '.git'))) throw new Error(`${repo} was not found`);
    const keep = pushBranches(repo, report);
    saveRestorePoint(repo, BACKUP_BRANCH, cfg.extras[report.repo] || [], keep, report);
    // Extra working copies: only when they hold unfinished edits.
    const copies = run(repo, ['worktree', 'list', '--porcelain']).split('\n')
      .filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9)).slice(1);
    for (const dir of copies) {
      if (!existsSync(dir) || cfg.skipWorktrees.some((s) => within(dir, s))) continue;
      if (!run(dir, ['status', '--porcelain'])) continue;
      saveRestorePoint(dir, `${BACKUP_BRANCH}-${basename(dir).replace(/[^A-Za-z0-9-]+/g, '-')}`, [], [], report);
    }
  } catch (err) {
    const text = String(err.stderr || err.message || err).trim().split('\n')[0].slice(0, 200);
    report.problems.push(`the backup stopped early (${text})`);
  }
  report.problems = [...new Set(report.problems)];
  return report;
}

const stateFile = (cfg) => join(cfg.stateDir, 'state.json');
function readState(cfg) {
  try { return JSON.parse(readFileSync(stateFile(cfg), 'utf8')); } catch { return { problems: [] }; }
}

function ownerIsGone(lock) {
  try { process.kill(Number(readFileSync(join(lock, 'pid'), 'utf8')) || process.pid, 0); return false; } catch (err) {
    return err.code === 'ESRCH';
  }
}

function takeLock(cfg) {
  mkdirSync(cfg.stateDir, { recursive: true });
  const lock = join(cfg.stateDir, 'lock');
  for (let i = 0; i < 2; i += 1) {
    try {
      mkdirSync(lock);
      writeFileSync(join(lock, 'pid'), String(process.pid));
      return () => rmSync(lock, { recursive: true, force: true });
    } catch {
      let age = 0;
      try { age = Date.now() - statSync(lock).mtimeMs; } catch { continue; }
      if (age < LOCK_STALE_MS && !ownerIsGone(lock)) return null;
      rmSync(lock, { recursive: true, force: true });
    }
  }
  return null;
}

// Returns null when another backup is already running (the next reply catches anything it missed).
export function backupAll(cfg = defaultConfig()) {
  const unlock = takeLock(cfg);
  if (!unlock) return null;
  try {
    const before = readState(cfg).problems;
    const reports = cfg.repos.map((r) => backupRepo(r, cfg));
    const problems = reports.flatMap((r) => r.problems.map((p) => `${r.repo}: ${p}`));
    writeFileSync(stateFile(cfg), `${JSON.stringify({ at: new Date().toISOString(), problems }, null, 2)}\n`);
    return { reports, problems, fresh: problems.filter((p) => !before.includes(p)) };
  } finally {
    unlock();
  }
}

export function problemNote(problems) {
  if (!problems.length) return '';
  return [
    '## GitHub backup problem',
    'Tell Sahaj this in plain English, with one recommended fix. Never print a password or key.',
    ...problems.map((p) => `- ${p}.`),
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------

function findRepo(cfg, name) {
  const repo = cfg.repos.find((r) => basename(r) === name);
  if (!repo) throw new Error(`Choose one of: ${cfg.repos.map((r) => basename(r)).join(', ')}`);
  return repo;
}

export function listRestorePoints(cfg, name, count = 40) {
  const repo = findRepo(cfg, name);
  tryRun(repo, ['fetch', '--quiet', 'origin', `+refs/heads/${BACKUP_BRANCH}:refs/remotes/origin/${BACKUP_BRANCH}`], { timeout: 60_000 });
  return run(repo, ['log', '--first-parent', '--grep=^Backup ', `-${count}`, '--format=%h  %s', `refs/remotes/origin/${BACKUP_BRANCH}`]);
}

export function restore(cfg, name, id) {
  const repo = findRepo(cfg, name);
  const sha = refSha(repo, id);
  if (!sha || tryRun(repo, ['cat-file', '-t', `${sha}:project`]) !== 'tree') throw new Error(`${id} is not a restore point. Use --list.`);
  const safety = backupAll(cfg);
  if (!safety) throw new Error('A backup is running. Try again in a minute.');
  const bad = safety.problems.filter((p) => p.startsWith(`${name}: `));
  if (bad.length) throw new Error(`Nothing was changed: today's version could not be fully backed up first.\n${bad.join('\n')}`);
  const branch = `restore/${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}-${sha.slice(0, 7)}`;
  run(repo, ['switch', '--quiet', '-c', branch]);
  run(repo, ['restore', `--source=${sha}:project`, '--staged', '--worktree', '--', ':/'], { timeout: 60_000 });
  return branch;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

function hookInput() {
  if (process.stdin.isTTY) return {};
  try { return JSON.parse(readFileSync(0, 'utf8') || '{}'); } catch { return {}; }
}

// Runs the backup as its own process, so closing Claude straight after a reply does not cut it off.
// Claude stops every process it started, children included, so a shell starts the worker in the
// background and exits at once: the worker then belongs to macOS (`set -m` also gives it its own process group). Its pid comes back to wait on.
function startWorker() {
  const out = execFileSync('/bin/sh', ['-c', 'set -m; "$0" "$1" --worker >/dev/null 2>&1 </dev/null & echo $!',
    process.execPath, fileURLToPath(import.meta.url)], { encoding: 'utf8' });
  return Number(out);
}

const isRunning = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function main(argv) {
  const cfg = defaultConfig();
  const mode = argv[0];
  if (mode === '--start' || mode === '--hook') {
    const input = hookInput();
    const cwd = typeof input.cwd === 'string' && input.cwd ? input.cwd : process.cwd();
    if (!cfg.watched.some((w) => within(cwd, w))) return;
    if (mode === '--start') {
      const note = problemNote(readState(cfg).problems);
      if (note) console.log(note);
      return;
    }
    const before = readState(cfg).problems;
    const pid = startWorker();
    while (isRunning(pid)) await pause(500);
    const fresh = readState(cfg).problems.filter((p) => !before.includes(p));
    if (fresh.length) console.log(JSON.stringify({ systemMessage: problemNote(fresh) }));
    return;
  }
  if (mode === '--worker') { backupAll(cfg); return; }
  if (mode === '--now') {
    const result = backupAll(cfg);
    if (!result) { console.log('Another backup is already running.'); return; }
    for (const r of result.reports) {
      console.log(`${r.repo}: ${r.done.join('; ') || (r.problems.length ? 'see below' : 'already up to date on GitHub')}`);
    }
    if (result.problems.length) { console.log(result.problems.map((p) => `PROBLEM ${p}`).join('\n')); process.exitCode = 1; }
    return;
  }
  if (mode === '--list') { console.log(listRestorePoints(cfg, argv[1])); return; }
  if (mode === '--restore') {
    const branch = restore(cfg, argv[1], argv[2]);
    console.log(`Restored onto new branch ${branch}. Nothing is committed yet. Check it, then commit.`);
    return;
  }
  console.log('Use --now, --list <repo> or --restore <repo> <id>. Repos: jarvis-dashboard, roamies-jarvis.');
}

function isMain() {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
}

if (isMain()) {
  const hook = ['--hook', '--start'].includes(process.argv[2]);
  main(process.argv.slice(2)).catch((err) => {
    console.error(`github-backup: ${err.message}`);
    process.exitCode = hook ? 0 : 1;
  });
}
