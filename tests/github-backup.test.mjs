// Tests for scripts/github-backup.mjs. Uses throwaway repos with a local folder standing in for GitHub:
// no network, no real home folders (this runs on GitHub CI too).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  backupAll, explainPushError, findSecrets, isSecretFile, listRestorePoints, problemNote, restore,
} from '../scripts/github-backup.mjs';

const FAKE_KEY = `ghp_${'a1B2'.repeat(9)}`; // built here so no key-shaped text sits in the repo

function setup(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'backup-test-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const hub = join(root, 'hub.git');
  const repo = join(root, 'app');
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const onHub = (...args) => execFileSync('git', ['-C', hub, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (p, s) => writeFileSync(join(repo, p), s);
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', hub]);
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  git('remote', 'add', 'origin', hub);
  write('a.md', 'one\n');
  write('.gitignore', 'ignored/\n');
  git('add', '-A');
  git('commit', '-qm', 'first');
  git('push', '-q', 'origin', 'main');
  git('switch', '-qc', 'work');
  writeFileSync(join(root, 'MAP.md'), 'map\n');
  const cfg = {
    repos: [repo], extras: { app: [{ from: join(root, 'MAP.md'), to: 'MAP.md' }] },
    watched: [root], skipWorktrees: [join(root, 'caches')], stateDir: join(root, 'state'),
  };
  const commit = (msg) => { git('add', '-A'); git('commit', '-qm', msg); return git('rev-parse', 'HEAD'); };
  return { root, hub, repo, git, onHub, write, cfg, commit };
}

test('uploads commits on a working branch and leaves main alone', (t) => {
  const { git, onHub, write, cfg, commit } = setup(t);
  const mainBefore = onHub('rev-parse', 'main');
  write('a.md', 'two\n');
  const sha = commit('second');
  git('switch', '-q', 'main');
  write('b.md', 'on main\n');
  const mainSha = commit('main commit');
  assert.deepEqual(backupAll(cfg).problems, []);
  assert.equal(onHub('rev-parse', 'work'), sha);
  assert.equal(onHub('rev-parse', 'main'), mainBefore);
  onHub('merge-base', '--is-ancestor', mainSha, 'backup/auto'); // throws if the commit is not kept
});

test('saves unfinished edits without touching files, staging or branch', (t) => {
  const { repo, git, onHub, write, cfg } = setup(t);
  write('a.md', 'staged\n');
  git('add', 'a.md');
  write('a.md', 'edited\n');
  write('new file é.md', 'new\n');
  mkdirSync(join(repo, 'ignored'));
  write('ignored/x', 'no\n');
  const before = [git('status', '--porcelain'), git('diff', '--cached'), git('rev-parse', 'HEAD'), git('branch', '--show-current')];
  assert.deepEqual(backupAll(cfg).problems, []);
  assert.deepEqual([git('status', '--porcelain'), git('diff', '--cached'), git('rev-parse', 'HEAD'), git('branch', '--show-current')], before);
  assert.equal(onHub('show', 'backup/auto:project/a.md'), 'edited');
  assert.equal(onHub('show', 'backup/auto:project/new file é.md'), 'new');
  assert.equal(onHub('show', 'backup/auto:extras/MAP.md'), 'map');
  assert.equal(JSON.parse(onHub('show', 'backup/auto:vercel.json')).git.deploymentEnabled, false);
  assert.throws(() => onHub('show', 'backup/auto:project/ignored/x'));
});

test('no change means no new restore point; every change adds one', (t) => {
  const { onHub, write, cfg } = setup(t);
  const count = () => Number(onHub('rev-list', '--count', '--grep=^Backup ', 'backup/auto'));
  backupAll(cfg);
  backupAll(cfg);
  assert.equal(count(), 1);
  write('a.md', 'two\n');
  backupAll(cfg);
  assert.equal(count(), 2);
});

test('an edit of the same length, in the same second as the last commit, is still saved', async (t) => {
  const { onHub, write, cfg, commit } = setup(t);
  await new Promise((done) => setTimeout(done, 1010 - (Date.now() % 1000))); // start of a second
  write('a.md', 'two\n');
  commit('second');
  write('a.md', 'six\n');
  await new Promise((done) => setTimeout(done, 1100)); // the backup runs a little later
  backupAll(cfg);
  assert.equal(onHub('show', 'backup/auto:project/a.md'), 'six');
});

test('a key in an unfinished file is left out; the rest is still saved', (t) => {
  const { onHub, write, cfg } = setup(t);
  write('a.md', `token ${FAKE_KEY}\n`);
  write('b.md', 'fine\n');
  write('.env', 'X=1\n');
  for (let i = 0; i < 2; i += 1) { // still caught on the second run
    const { problems } = backupAll(cfg);
    assert.equal(problems.length, 2);
    assert.ok(!problems.join().includes(FAKE_KEY));
    assert.equal(onHub('show', 'backup/auto:project/a.md'), 'one');
    assert.equal(onHub('show', 'backup/auto:project/b.md'), 'fine');
    assert.throws(() => onHub('show', 'backup/auto:project/.env'));
  }
});

test('a key inside a commit keeps that branch and commit off GitHub', (t) => {
  const { onHub, write, cfg, commit } = setup(t);
  write('a.md', `token ${FAKE_KEY}\n`);
  const sha = commit('oops');
  assert.match(backupAll(cfg).problems.join('\n'), /branch work was not uploaded/);
  assert.throws(() => onHub('cat-file', '-e', sha));
  assert.equal(onHub('show', 'backup/auto:project/a.md'), 'one');
});

test('a flagged file GitHub already has is not reported or left out', (t) => {
  const { git, onHub, write, cfg, commit } = setup(t);
  write('a.md', `made-up ${FAKE_KEY}\n`);
  commit('made-up test key');
  git('push', '-q', 'origin', 'work');
  assert.deepEqual(backupAll(cfg).problems, []);
  assert.equal(onHub('show', 'backup/auto:project/a.md'), `made-up ${FAKE_KEY}`);
});

test('rewritten commits never overwrite GitHub; both versions are kept', (t) => {
  const { git, onHub, write, cfg, commit } = setup(t);
  write('a.md', 'two\n');
  const old = commit('second');
  backupAll(cfg);
  git('commit', '-q', '--amend', '-m', 'second, reworded');
  const amended = git('rev-parse', 'HEAD');
  assert.deepEqual(backupAll(cfg).problems, []);
  assert.equal(onHub('rev-parse', 'work'), old);
  onHub('merge-base', '--is-ancestor', amended, 'backup/auto');
});

test('offline: says so once, then catches up with nothing lost', (t) => {
  const { hub, onHub, write, cfg, commit } = setup(t);
  write('a.md', 'two\n');
  const sha = commit('second');
  renameSync(hub, `${hub}.off`);
  assert.equal(backupAll(cfg).fresh.length, 1);
  write('a.md', 'three\n');
  assert.equal(backupAll(cfg).fresh.length, 0);
  renameSync(`${hub}.off`, hub);
  assert.deepEqual(backupAll(cfg).problems, []);
  assert.equal(onHub('rev-parse', 'work'), sha);
  assert.equal(onHub('rev-list', '--count', '--grep=^Backup ', 'backup/auto'), '2');
});

test('another computer added restore points: both histories are kept', (t) => {
  const { root, hub, onHub, write, cfg } = setup(t);
  backupAll(cfg);
  const other = join(root, 'other');
  execFileSync('git', ['clone', '-q', '-b', 'backup/auto', hub, other]);
  const env = { ...process.env, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@example.com', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@example.com' };
  execFileSync('git', ['-C', other, 'commit', '-q', '--allow-empty', '-m', 'Backup elsewhere'], { env });
  execFileSync('git', ['-C', other, 'push', '-q'], { env });
  const theirs = onHub('rev-parse', 'backup/auto');
  write('a.md', 'mine\n');
  assert.deepEqual(backupAll(cfg).problems, []);
  onHub('merge-base', '--is-ancestor', theirs, 'backup/auto');
  assert.equal(onHub('show', 'backup/auto:project/a.md'), 'mine');
});

test('unfinished edits in an extra working copy are saved; build copies are skipped', (t) => {
  const { root, git, onHub, cfg } = setup(t);
  git('worktree', 'add', '-q', '-b', 'side', join(root, 'side'));
  git('worktree', 'add', '-q', '--detach', join(root, 'caches', 'build'));
  writeFileSync(join(root, 'side', 'a.md'), 'side edit\n');
  writeFileSync(join(root, 'caches', 'build', 'a.md'), 'build\n');
  assert.deepEqual(backupAll(cfg).problems, []);
  assert.equal(onHub('show', 'backup/auto-side:project/a.md'), 'side edit');
  assert.equal(onHub('for-each-ref', '--format=%(refname:short)', 'refs/heads/backup'), 'backup/auto\nbackup/auto-side');
});

test('restore puts old files on a new branch and keeps the newer version backed up', (t) => {
  const { repo, git, onHub, write, cfg } = setup(t);
  write('a.md', 'good\n');
  backupAll(cfg);
  const id = listRestorePoints(cfg, 'app').split(' ')[0];
  write('a.md', 'broken\n');
  write('later.md', 'later\n');
  git('add', 'later.md');
  const branch = restore(cfg, 'app', id);
  assert.equal(git('branch', '--show-current'), branch);
  assert.equal(readFileSync(join(repo, 'a.md'), 'utf8'), 'good\n');
  assert.ok(!existsSync(join(repo, 'later.md')));
  assert.ok(!existsSync(join(repo, 'project')));
  assert.equal(onHub('show', 'backup/auto:project/a.md'), 'broken');
  assert.equal(onHub('show', 'backup/auto:project/later.md'), 'later');
  assert.throws(() => restore(cfg, 'app', 'HEAD'), /not a restore point/);
});

test('a second backup steps aside while one is running', (t) => {
  const { cfg } = setup(t);
  mkdirSync(join(cfg.stateDir, 'lock'), { recursive: true });
  assert.equal(backupAll(cfg), null);
});

test('a lock left by a backup that was cut off is cleared', (t) => {
  const { cfg } = setup(t);
  const gone = Number(execFileSync(process.execPath, ['-p', 'process.pid'], { encoding: 'utf8' }));
  mkdirSync(join(cfg.stateDir, 'lock'), { recursive: true });
  writeFileSync(join(cfg.stateDir, 'lock', 'pid'), String(gone));
  assert.deepEqual(backupAll(cfg).problems, []);
});

test('secret spotting', () => {
  assert.deepEqual(findSecrets(FAKE_KEY), ['GitHub token']);
  assert.deepEqual(findSecrets(FAKE_KEY, `old ${FAKE_KEY}`), []);
  assert.deepEqual(findSecrets(`${FAKE_KEY} // not-a-secret`), []);
  assert.deepEqual(findSecrets('https://discord.com/api/webhooks/123/abc sk-learn ghp_short'), []);
  for (const p of ['.env', 'x/.env.local', '.dev.vars', '.gg/auth.json']) assert.ok(isSecretFile(p), p);
  for (const p of ['.env.example', 'environment.md', 'src/auth.ts']) assert.ok(!isSecretFile(p), p);
});

test('messages are plain English', () => {
  assert.match(explainPushError('fatal: unable to access: Could not resolve host: github.com'), /internet/);
  assert.match(explainPushError("fatal: could not read Username for 'https://github.com'"), /gh auth login/);
  assert.equal(problemNote([]), '');
  assert.match(problemNote(['app: x']), /plain English[\s\S]*- app: x\./);
});
