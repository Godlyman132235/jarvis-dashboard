// Tests for scripts/context-check.mjs. Only pure helpers plus throwaway temp folders:
// no network, no real home folders (this runs on GitHub CI too).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ageInDays,
  diskWarnings,
  extractPathTokens,
  findMissingPaths,
  formatReport,
  formatStart,
  logBehindWarning,
  nowNoteWarnings,
  parseFreeGb,
  parseUpdated,
  parseWorktrees,
  runChecks,
  stopDecision,
  stripFrontmatter,
} from '../scripts/context-check.mjs';

const DAY = 86_400_000;
const NOW_MS = Date.UTC(2026, 11, 18, 12, 0, 0); // 18 Dec 2026

test('parseUpdated reads the updated: date from the top of a note', () => {
  const note = '---\ntype: status\nupdated: 2026-12-18\n---\n# NOW\n';
  assert.equal(parseUpdated(note).toISOString().slice(0, 10), '2026-12-18');
  assert.equal(parseUpdated('---\nupdated: "2026-01-02"\n---\n').toISOString().slice(0, 10), '2026-01-02');
  assert.equal(parseUpdated('# no frontmatter\nupdated: 2026-12-18'), null);
  assert.equal(parseUpdated('---\ntype: status\n---\n'), null);
});

test('stripFrontmatter removes only the header block', () => {
  assert.equal(stripFrontmatter('---\na: 1\n---\n# Title\nbody'), '# Title\nbody');
  assert.equal(stripFrontmatter('# Title\n---\nnot front'), '# Title\n---\nnot front');
});

test('NOW.md warnings: fresh, old, and undated', () => {
  assert.deepEqual(nowNoteWarnings('---\nupdated: 2026-12-18\n---\n', NOW_MS), []);
  assert.deepEqual(nowNoteWarnings('---\nupdated: 2026-12-11\n---\n', NOW_MS), []); // exactly 7 days is still fine
  const old = nowNoteWarnings('---\nupdated: 2026-12-01\n---\n', NOW_MS);
  assert.equal(old.length, 1);
  assert.match(old[0], /17 days ago/);
  assert.match(nowNoteWarnings('# nothing', NOW_MS)[0], /no 'updated:' date/);
  assert.equal(ageInDays(new Date(Date.UTC(2026, 11, 8)), NOW_MS), 10);
});

const SAMPLE = [
  '# Project',
  'Read `docs/spec/00-core.md` and `docs/spec/phase-<current>.md` (not `docs/*.md`).',
  '| App shell | `app/src/App.tsx`, `index.css`, `main.tsx` |',
  '| A page | `app/src/` + `finance/`, `news/` |',
  'Run `npm run secrets` and `npm test`. Link `https://example.com/a/b`. Skip `node_modules/`, `.jobs/`, `.git`.',
  'Guides: `docs/mac-app.md`, `deploy.md`, `plan to fix Jarvis.md`, `~/Developer/jarvis-data/`, `/start-phase`, `$HOME/x.md`.',
  'Same again: `docs/mac-app.md`.',
  '```',
  '`inside/fence.md`',
  '```',
].join('\n');

test('extractPathTokens keeps path-like tokens and drops commands, URLs, placeholders and wildcards', () => {
  assert.deepEqual(extractPathTokens(SAMPLE), [
    'docs/spec/00-core.md',
    'app/src/App.tsx',
    'index.css',
    'main.tsx',
    'app/src/',
    'finance/',
    'news/',
    'docs/mac-app.md',
    'deploy.md',
    '~/Developer/jarvis-data/',
  ]);
});

test('findMissingPaths accepts repo root, app/src and docs, and reports the rest', () => {
  const present = new Set([
    '/r/docs/spec/00-core.md',
    '/r/app/src/App.tsx',
    '/r/app/src/index.css',
    '/r/app/src/finance',
    '/r/docs/deploy.md',
    '/r/docs/mac-app.md',
    '/h/Developer',
  ].flatMap((p) => [p, `${p}/`]));
  const exists = (p) => present.has(p);
  const missing = findMissingPaths(SAMPLE, { repoRoot: '/r', home: '/h', exists });
  assert.deepEqual(missing, ['main.tsx', 'app/src/', 'news/', '~/Developer/jarvis-data/']);
});

test('findMissingPaths skips ~ paths when that area is not on this machine', () => {
  const missing = findMissingPaths('See `~/Developer/jarvis-data/`.', { repoRoot: '/r', home: '/h', exists: () => false });
  assert.deepEqual(missing, []);
});

test('parseWorktrees counts the folders', () => {
  const out = 'worktree /a/main\nHEAD abc\nbranch refs/heads/main\n\nworktree /tmp/wt\nHEAD def\ndetached\n';
  assert.deepEqual(parseWorktrees(out), ['/a/main', '/tmp/wt']);
  assert.deepEqual(parseWorktrees(''), []);
});

test('disk space reading and warning', () => {
  const mac = 'Filesystem   1024-blocks      Used Available Capacity iused ifree %iused Mounted on\n/dev/disk3s1s1  239362496  13440276  14498124    49%  486811 144981240    0%   /\n';
  const linux = 'Filesystem     1K-blocks     Used Available Use% Mounted on\n/dev/root       30000000 29000000   2097152  94% /\n';
  assert.ok(Math.abs(parseFreeGb(mac) - 13.83) < 0.05);
  assert.ok(Math.abs(parseFreeGb(linux) - 2) < 0.01);
  assert.equal(parseFreeGb('garbage'), null);
  assert.deepEqual(diskWarnings(13.8), []);
  assert.match(diskWarnings(2)[0], /Only 2\.0 GB/);
  assert.deepEqual(diskWarnings(null), []);
});

test('log freshness: warns only when the newest commit is over a day newer than the log', () => {
  const commitSec = NOW_MS / 1000;
  assert.deepEqual(logBehindWarning('jarvis-dashboard', commitSec, NOW_MS - 2 * 3_600_000, 'docs/BUILD_LOG.md'), []);
  assert.deepEqual(logBehindWarning('jarvis-dashboard', commitSec, NOW_MS - DAY, 'docs/BUILD_LOG.md'), []);
  const w = logBehindWarning('jarvis-dashboard', commitSec, NOW_MS - 3 * DAY, 'docs/BUILD_LOG.md');
  assert.equal(w.length, 1);
  assert.match(w[0], /build log is behind/);
  assert.deepEqual(logBehindWarning('x', null, NOW_MS, 'l.md'), []);
});

test('stop hook: blocks only when work was committed recently and NOW.md is older', () => {
  const base = { nowMs: NOW_MS, nowPath: '/vault/NOW.md', stopHookActive: false };
  const hourAgo = (NOW_MS - 3_600_000) / 1000;
  const twoHoursAgoMs = NOW_MS - 2 * 3_600_000;

  const blocked = stopDecision({ ...base, lastCommitSec: hourAgo, nowMtimeMs: twoHoursAgoMs });
  assert.equal(blocked.decision, 'block');
  assert.match(blocked.reason, /NOW\.md wasn't updated/);
  assert.match(blocked.reason, /\/vault\/NOW\.md/);

  // NOW.md missing counts as not updated
  assert.equal(stopDecision({ ...base, lastCommitSec: hourAgo, nowMtimeMs: null }).decision, 'block');
  // NOW.md touched after the commit
  assert.equal(stopDecision({ ...base, lastCommitSec: hourAgo, nowMtimeMs: NOW_MS - 60_000 }), null);
  // commit older than 12 hours
  assert.equal(stopDecision({ ...base, lastCommitSec: (NOW_MS - 13 * 3_600_000) / 1000, nowMtimeMs: 0 }), null);
  // already continuing because of this hook: never block twice
  assert.equal(stopDecision({ ...base, stopHookActive: true, lastCommitSec: hourAgo, nowMtimeMs: 0 }), null);
  // no commits at all
  assert.equal(stopDecision({ ...base, lastCommitSec: null, nowMtimeMs: 0 }), null);
  // a commit made before this session started is not this session's work
  assert.equal(stopDecision({ ...base, lastCommitSec: hourAgo, nowMtimeMs: 0, sessionStartMs: NOW_MS - 30 * 60_000 }), null);
  assert.equal(stopDecision({ ...base, lastCommitSec: hourAgo, nowMtimeMs: 0, sessionStartMs: NOW_MS - 2 * 3_600_000 }).decision, 'block');
});

test('start and report text', () => {
  const now = '---\nupdated: 2026-12-18\n---\n# NOW\nFocus: fixes';
  const clear = formatStart(now, [], '/v/NOW.md');
  assert.match(clear, /^## NOW\.md \(read first\)\n# NOW\nFocus: fixes\n\n## Context check\n- All clear\.\n$/);
  assert.ok(!clear.includes('updated:'));
  const some = formatStart(now, ['one', 'two', 'three'], '/v/NOW.md', 2);
  assert.match(some, /- one\n- two\n- ...and 1 more/);
  assert.match(formatStart(null, [], '/v/NOW.md'), /NOW\.md was not found at \/v\/NOW\.md/);

  assert.deepEqual(formatReport([]), { text: 'Context check: all clear.\n', code: 0 });
  const rep = formatReport(['a', 'b']);
  assert.equal(rep.code, 1);
  assert.equal(rep.text, 'Context check: 2 things to look at.\n- a\n- b\n');
});

// ---- a few checks against real throwaway folders ----

const git = (cwd, ...args) => execFileSync(
  'git',
  ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
  { cwd, stdio: 'pipe', encoding: 'utf8' },
);

test('runChecks finds unsaved commits, extra worktrees, missing paths and broken shortcuts', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'ctx-check-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const remote = join(root, 'remote.git');
  const repo = join(root, 'proj');
  const start = join(root, 'start');
  const vault = join(root, 'vault');
  mkdirSync(remote);
  mkdirSync(repo);
  mkdirSync(start);
  mkdirSync(vault);
  git(remote, 'init', '--bare');
  git(repo, 'init');
  writeFileSync(join(repo, 'CLAUDE.md'), 'Files: `docs/real.md`, `docs/gone.md`.\n');
  mkdirSync(join(repo, 'docs'));
  writeFileSync(join(repo, 'docs', 'real.md'), 'x\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-m', 'first');
  git(repo, 'remote', 'add', 'origin', remote);
  git(repo, 'push', 'origin', 'HEAD:refs/heads/main');
  git(repo, 'worktree', 'add', join(root, 'extra'), '-b', 'side');
  writeFileSync(join(root, 'extra', 'new.txt'), 'y\n');
  git(join(root, 'extra'), 'add', '.');
  git(join(root, 'extra'), 'commit', '-m', 'only here');
  symlinkSync(join(root, 'nowhere.md'), join(start, 'broken.md'));
  writeFileSync(join(vault, 'NOW.md'), '---\nupdated: 2020-01-01\n---\n# old\n');

  const cfg = { home: root, nowPath: join(vault, 'NOW.md'), repos: [repo], startDir: start, maxNowAgeDays: 7, minFreeGb: 0 };
  const warnings = runChecks(cfg, Date.now());
  const all = warnings.join('\n');
  assert.match(all, /NOW\.md was last updated/);
  assert.match(all, /proj: 1 saved change is not backed up on GitHub yet\./);
  assert.match(all, /proj has 1 extra working copy open/);
  assert.match(all, /proj\/CLAUDE\.md lists a path that is missing: docs\/gone\.md/);
  assert.ok(!all.includes('docs/real.md'));
  assert.match(all, /Broken shortcut in start: broken\.md/);
});

test('runChecks says nothing for folders that do not exist (like on CI)', () => {
  const cfg = {
    home: '/nope', nowPath: '/nope/vault/NOW.md', repos: ['/nope/a', '/nope/b'], startDir: '/nope/start',
    maxNowAgeDays: 7, minFreeGb: 0,
  };
  assert.deepEqual(runChecks(cfg, Date.now()), []);
});
