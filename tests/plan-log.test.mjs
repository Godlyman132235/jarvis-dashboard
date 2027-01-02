import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { addHistory, needsStatus, parseCommits, perthTime, refresh, stopAnswer } from '../scripts/plan-log.mjs';

const LOG = '# Log\n\nhand part\n\n<!-- history:start since=2026-01-01 -->\n<!-- history:end -->\n\ntail\n';
const c = (o) => ({ app: 'Roamies', hash: 'aaa1111', authored: 1000, committed: 1000, subject: 'One', files: ['a.js'], ...o });

test('adds new commits newest first and leaves the hand-written part alone', () => {
  const { log, added } = addHistory(LOG, [c({}), c({ hash: 'bbb2222', authored: 9000, subject: 'Two | pipes' })]);
  assert.equal(added.length, 2);
  assert.ok(log.indexOf('Two / pipes') < log.indexOf('One'));
  assert.ok(log.startsWith('# Log\n\nhand part\n') && log.endsWith('\n\ntail\n'));
});

test('running it again changes nothing; an amended commit is not listed twice', () => {
  const once = addHistory(LOG, [c({})]).log;
  assert.equal(addHistory(once, [c({})]).log, once);
  assert.equal(addHistory(once, [c({ hash: 'ccc3333' })]).added.length, 0);
});

test('no markers: the file is left as it is', () => {
  assert.equal(addHistory('# Log', [c({})]).log, '# Log');
});

test('commits that only touch the plan or handoff folder are skipped', () => {
  const raw = '\x1eaaa\x1f1\x1f2\x1fLog only\n\ndocs/sahaj/plan/LOG.md\n\x1ebbb\x1f1\x1f2\x1fCode\n\ndocs/sahaj/plan/LOG.md\napp.js\n\x1eccc\x1f1\x1f2\x1fHandoff\n\ndocs/sahaj/handoffs/INDEX.md\n';
  assert.deepEqual(parseCommits(raw, 'Roamies').map((x) => x.hash), ['bbb']);
});

test('times are Perth time', () => assert.equal(perthTime(Date.UTC(2026, 11, 21, 17, 5) / 1000), '2026-12-22 01:05'));

test('asks for a status update only when the log was not touched with or after the commit', () => {
  assert.equal(needsStatus([c({ committed: 100 })], 50_000).length, 1);
  assert.equal(needsStatus([c({ committed: 100 })], 200_000).length, 0);
  assert.equal(needsStatus([c({ committed: 100, files: ['docs/sahaj/plan/LOG.md', 'a.js'] })], 50_000).length, 0);
});

test('asks once, and only the session working in that repo', () => {
  const cfg = { logPath: '/r/LOG.md', repos: [{ name: 'Roamies', path: '/r' }, { name: 'Jarvis', path: '/j' }] };
  const done = { unwritten: [c({})] };
  assert.equal(stopAnswer(done, { cwd: '/r/sub' }, cfg).decision, 'block');
  assert.equal(stopAnswer(done, { cwd: '/j' }, cfg), null);
  assert.equal(stopAnswer(done, { cwd: '/r2' }, cfg), null);
  assert.equal(stopAnswer(done, { cwd: '/r', stop_hook_active: true }, cfg), null);
});

test('end to end: real git repo, note copied, history filled, second run quiet', () => {
  const root = mkdtempSync(join(tmpdir(), 'plan-log-'));
  const plan = join(root, 'docs/sahaj/plan');
  mkdirSync(plan, { recursive: true });
  const cfg = { logPath: join(plan, 'LOG.md'), notePath: join(root, 'note.md'), noteCopy: join(plan, '1.md'), repos: [{ name: 'Roamies', path: root }] };
  writeFileSync(cfg.logPath, LOG);
  writeFileSync(cfg.notePath, 'my ideas\n');
  writeFileSync(join(root, 'a.js'), '1');
  const git = (...a) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...a]);
  git('init', '-q'); git('add', 'a.js'); git('commit', '-qm', 'First step');
  utimesSync(cfg.logPath, 1, 1);
  const done = refresh(cfg);
  assert.equal(done.note, true);
  assert.equal(done.unwritten.length, 1);
  assert.match(readFileSync(cfg.logPath, 'utf8'), /\| Roamies \| \w+ \| First step \|/);
  assert.match(readFileSync(cfg.noteCopy, 'utf8'), /my ideas/);
  const again = refresh(cfg);
  assert.deepEqual([again.note, again.added.length], [false, 0]);
});
