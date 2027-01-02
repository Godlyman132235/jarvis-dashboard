import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  RULES, WINDOWS, answersFor, builder, claudeSettings, editAllowed, followUpCard, handoffText, houseProblems, latestUsage, loadCards, nextCard, nextOf, parseCard, pauseReason, readBattery, reportText, toolUsed,
  waitingFor,
} from '../scripts/loop/loop.mjs';

const LOOP = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'loop', 'loop.mjs');
const now = 1_800_000_000_000;
const ok = { ctl: {}, mac: { plugged: true, heat: 0, diskGb: 50 }, usage: null, nowMs: now };
const use = (five, week, resets = now / 1000 + 600) => ({ five_hour: { used_percentage: five, resets_at: resets }, seven_day: { used_percentage: week, resets_at: resets } });

test('pauses for his button, battery, heat, disk and usage, and says when it is back; no fixed rest', () => {
  assert.equal(pauseReason(ok), null);
  assert.equal(pauseReason({ ...ok, ctl: { paused: true } }).kind, 'you');
  assert.equal(pauseReason({ ...ok, ctl: { paused: true, stop: true } }).kind, 'stop');
  const onBattery = (battery) => pauseReason({ ...ok, mac: { ...ok.mac, plugged: false, battery } });
  assert.equal(onBattery(95), null, 'works unplugged');
  assert.equal(onBattery(21), null);
  assert.equal(onBattery(20).kind, 'battery');
  assert.equal(onBattery(null).kind, 'battery', 'no reading counts as low');
  assert.equal(pauseReason({ ...ok, mac: { ...ok.mac, battery: 5 } }), null, 'plugged in: any level is fine');
  assert.equal(pauseReason({ ...ok, mac: { ...ok.mac, heat: 1 } }), null);
  assert.equal(pauseReason({ ...ok, mac: { ...ok.mac, heat: 2 } }).kind, 'heat');
  assert.equal(pauseReason({ ...ok, hotUntil: now + 1 }).kind, 'heat');
  assert.equal(pauseReason({ ...ok, mac: { ...ok.mac, diskGb: 5 } }).kind, 'disk');
  assert.equal(pauseReason({ ...ok, usage: use(84, 10) }), null);
  assert.equal(pauseReason({ ...ok, usage: use(85, 10) }).until, now + 600_000 + 120_000);
  assert.equal(pauseReason({ ...ok, usage: use(10, 90) }).kind, 'week');
  assert.equal(pauseReason({ ...ok, usage: use(99, 99, now / 1000 - 1) }), null, 'a window that has reset no longer counts');
  assert.equal(pauseReason({ ...ok, nowMs: now + 46 * 60_000 }), null, 'rest only when hot');
});

test('reads the battery from macOS', () => {
  assert.deepEqual(readBattery("Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t47%; discharging; 3:10 remaining"), { plugged: false, battery: 47 });
  assert.deepEqual(readBattery("Now drawing from 'AC Power'\n -InternalBattery-0 (id=1)\t100%; charged"), { plugged: true, battery: 100 });
  assert.deepEqual(readBattery("Now drawing from 'Battery Power'"), { plugged: false, battery: null });
});

test('usage: an older, lower reading saved later does not end a pause; a new window does', () => {
  const at = (saved, five, resets) => ({ saved_at: saved, five_hour: { used_percentage: five, resets_at: resets }, seven_day: { used_percentage: 20, resets_at: 9e9 } });
  const resets = now / 1000 + 3600;
  const mixed = latestUsage(at(100, 88, resets), at(900, 61, resets + 1));
  assert.equal(mixed.five_hour.used_percentage, 88);
  assert.equal(pauseReason({ ...ok, usage: mixed }).kind, 'usage');
  assert.equal(latestUsage(at(100, 88, resets), at(900, 3, resets + 18_000)).five_hour.used_percentage, 3);
  assert.equal(latestUsage(at(100, 88, resets), null).five_hour.used_percentage, 88);
  assert.equal(latestUsage(null, null), null);
});

const card = (id, o = {}) => ({ id, title: id, window: 1, level: 'easy', needs: [], waits: [], checks: [], tools: [], body: '', ...o });

test('cards: reads the header, refuses a broken one', () => {
  const c = parseCard('---\nid: A1\ntitle: Do: it\nwindow: 1\nlevel: hard\nneeds: A0, J2\nwaits: KEY\nchecks: app :: npm test ;; . :: ls\n---\nBody\n');
  assert.deepEqual([c.title, c.needs, c.waits, c.checks], ['Do: it', ['A0', 'J2'], ['KEY'], [{ dir: 'app', run: 'npm test' }, { dir: '.', run: 'ls' }]]);
  assert.throws(() => parseCard('---\nid: A1\ntitle: x\nwindow: 3\nlevel: huge\n---\n'), /window, level/);
});

test('cards: "order" goes first, the rest keep the order of their names; a bad order is refused', () => {
  const dir = mkdtempSync(join(tmpdir(), 'loop-cards-'));
  for (const [id, more] of [['A1', ''], ['A2', 'order: 2\n'], ['A3', ''], ['A9', 'order: 1\n']]) writeFileSync(join(dir, `${id}-x.md`), `---\nid: ${id}\ntitle: t\nwindow: 1\nlevel: easy\n${more}---\nx\n`);
  assert.deepEqual(loadCards(dir).map((c) => c.id), ['A9', 'A2', 'A1', 'A3']);
  assert.throws(() => parseCard('---\nid: A1\ntitle: x\nwindow: 1\nlevel: easy\norder: first\n---\n'), /order/);
});

test('Sonnet builds hard steps and hands the last fix to Opus; very hard steps stay on Opus', () => {
  assert.deepEqual([0, 1, 2].map((r) => builder('hard', r)), ['sonnet', 'sonnet', 'opus']);
  assert.deepEqual([builder('very hard'), builder('medium', 2), builder('easy')], ['opus', 'sonnet', 'haiku']);
});

test('counts the tools that were really used', () => {
  const used = [['Bash', { command: 'cd app && graphify query "x"' }], ['Bash', { command: 'ls graphify-out' }], ['Skill', { skill: 'ponytail:ponytail' }], ['Agent', { model: 'opus' }], ['mcp__context7__query-docs', {}], ['Read', {}]];
  assert.deepEqual(used.map(([name, input]) => toolUsed({ name, input })), ['Graphify', null, 'ponytail:ponytail', 'opus helper', 'context7', null]);
});

test('the handoff says what is done, what went wrong, what to know and what is next, and stays short', () => {
  const cards = [card('A1'), card('A2'), card('A3'), card('J1', { window: 2 })];
  const long = 'x'.repeat(2000);
  const states = { A1: { status: 'done', at: 2, commit: 'abc', summary: `Made it ${long}`, lessons: ['The socket test needs /private/tmp', long], trouble: [`wrong sum ${long}`], used: 'Graphify x3' }, A2: { status: 'parked', at: 1, why: `too hard ${long}` } };
  const text = handoffText(1, cards, states, [{ id: 'Q1', card: 'A3', status: 'open', text: 'Red?' }, { id: 'Q2', card: 'J1', status: 'open', text: 'Other window' }], now);
  const top = text.split('<!-- details')[0];
  for (const t of ['1 of 3 built', 'A1 had to be fixed: wrong sum', 'A2 parked: too hard', 'The socket test needs', '**Next step:** A3 A3', 'Q1 (A3) Red?']) assert.ok(top.includes(t), t);
  assert.ok(!text.includes('Other window'));
  assert.ok(top.length < 3500, String(top.length));
  assert.match(text, /Tools: Graphify x3/);
  assert.match(handoffText(1, cards, {}, [], now), /\*\*What went wrong:\*\* nothing/);
});

test('picks the first step that is ready, skipping ones that wait for a step, a key or an answer', () => {
  const cards = [card('A1'), card('A2', { needs: ['J1'] }), card('A3', { waits: ['KEY'] }), card('A4')];
  assert.equal(nextCard(cards, 1, {}, []).card.id, 'A1');
  assert.equal(nextCard(cards, 1, { A1: { status: 'done' } }, []).card.id, 'A4');
  assert.equal(nextCard(cards, 1, { A1: { status: 'parked' }, J1: { status: 'done' } }, []).card.id, 'A2');
  const qs = [{ id: 'KEY', card: 'general', status: 'answered', blocks: true }, { id: 'Q1', card: 'A4', status: 'open', blocks: true }];
  assert.equal(nextCard(cards, 1, { A1: { status: 'done' } }, qs).card.id, 'A3');
  assert.deepEqual(waitingFor(cards[3], {}, qs), ['your answer to Q1']);
  assert.ok(nextCard(cards, 1, { A1: { status: 'done' }, A3: { status: 'done' } }, qs).waiting.length === 2);
  assert.ok(nextCard([card('A1')], 1, { A1: { status: 'done' } }, []).finished);
});

test('his answers reach the step they belong to', () => {
  const qs = [{ id: 'Q1', card: 'A1', status: 'answered', text: 'Blue?', answer: 'Yes' }, { id: 'Q2', card: 'A2', status: 'answered', text: 'Other', answer: 'No' }];
  const text = answersFor(card('A1'), qs, [{ card: 'general', text: 'Keep it calm' }]);
  assert.ok(text.includes('Blue? -> Yes') && text.includes('Keep it calm') && !text.includes('Other'));
  assert.equal(answersFor(card('A1'), [{ ...qs[0], replaced: 1 }], [{ card: 'A1', text: 'old', replaced: 1 }]), '', 'a replaced answer is not passed on');
});

test('refuses keys, new packages and files a step must not touch', () => {
  assert.deepEqual(houseProblems(['app/x.ts'], '+const a = 1', []), []);
  assert.equal(houseProblems(['docs/sahaj/plan/LOG.md', '.github/workflows/a.yml', 'scripts/loop/loop.mjs'], '', []).length, 3);
  assert.equal(houseProblems(['a'], `+const k = "ghp_${'a'.repeat(36)}"`, []).length, 1);
  assert.equal(houseProblems(['a'], '', ['left-pad']).length, 1);
});

test('safety settings: private folders, git and the other project are closed; the checker cannot edit', () => {
  const s = claudeSettings(WINDOWS[1]);
  assert.equal(s.sandbox.enabled, true);
  assert.equal(s.sandbox.allowUnsandboxedCommands, false);
  for (const p of ['~/.gg', '~/AI-Assistant', '~/Developer/jarvis-data']) assert.ok(s.sandbox.filesystem.denyRead.includes(p));
  for (const d of ['Bash(git push:*)', 'Bash(git merge:*)', 'Bash(gh:*)', 'Edit(~/Developer/jarvis-dashboard/**)', 'WebFetch(domain:wacevault.com)']) assert.ok(s.permissions.deny.includes(d), d);
  assert.ok(s.sandbox.filesystem.allowWrite.includes(WINDOWS[1].copy));
  const r = claudeSettings(WINDOWS[1], { readOnly: true });
  assert.ok(r.permissions.deny.includes('Edit') && !r.sandbox.filesystem.allowWrite.includes(WINDOWS[1].copy));
});

test('edits stay inside the copy, also through a link', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'loop-edit-')));
  const copy = join(dir, 'copy');
  mkdirSync(join(dir, 'outside'));
  mkdirSync(join(copy, 'src'), { recursive: true });
  symlinkSync(join(dir, 'outside'), join(copy, 'link'));
  assert.ok(editAllowed(join(copy, 'src', 'new', 'a.js'), copy));
  for (const f of [join(dir, 'outside', 'a'), join(copy, 'link', 'a'), join(copy, '..', 'x'), join(copy, '.git', 'config'), '']) assert.equal(editAllowed(f, copy), false, f);
});

test('the report lists what is built, parked and waiting', () => {
  const text = reportText([card('A1'), card('A2'), card('J1', { window: 2 })],
    { A1: { status: 'done', commit: 'abc', summary: 'Did it', sahaj_check: 'Click it' }, A2: { status: 'parked', why: 'too hard', parked: 'loop/parked-A2' } },
    [{ id: 'Q1', card: 'A1', kind: 'question', text: 'Red?', why: 'taste', options: ['Yes', 'No'], blocks: false, status: 'open' }], use(20, 5), now);
  for (const t of ['1 of 3 steps built', 'Click it', 'loop retry A2', '**Q1**', 'Yes / No', 'J1 J1']) assert.ok(text.includes(t), t);
});

// ---- The whole program with a pretend Claude ----

function world({ cards, claude, env: more = {} }) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'loop-run-')));
  const p = (x) => join(dir, x);
  mkdirSync(p('cards'));
  mkdirSync(p('copy/showcase/tauri/sidecar'), { recursive: true });
  writeFileSync(p('copy/showcase/tauri/sidecar/package.json'), JSON.stringify({ scripts: { test: 'test ! -f ../../../broken' } }));
  const git = (...a) => execFileSync('git', ['-C', p('copy'), '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'loop/assistant');
  git('config', 'user.name', 't');
  git('config', 'user.email', 't@t');
  git('add', '-A');
  git('commit', '-q', '-m', 'start');
  for (const [id, head] of Object.entries(cards)) writeFileSync(p(`cards/${id}-x.md`), `---\nid: ${id}\ntitle: Step ${id}\nwindow: 1\nlevel: easy\n${head}---\nDo it.\n`);
  // The pretend Claude: `claude` is JavaScript that gets { prompt, resume, turn, dir, answer, stream }.
  writeFileSync(p('claude'), `#!/usr/bin/env node
const fs = require('fs'); const a = process.argv.slice(2);
const val = (k) => a[a.indexOf(k) + 1];
const prompt = val('-p'), resume = a.includes('--resume') ? val('--resume') : null;
const count = '${p('count')}'; const turn = fs.existsSync(count) ? Number(fs.readFileSync(count, 'utf8')) + 1 : 1; fs.writeFileSync(count, String(turn));
fs.appendFileSync('${p('calls')}', JSON.stringify({ turn, resume, prompt, model: val('--model') }) + '\\n');
const stream = (m) => process.stdout.write(JSON.stringify(m) + '\\n');
stream({ type: 'system', subtype: 'init', session_id: resume || 's' + turn });
if (!${Boolean(more.DEAF)} || turn !== 2) stream({ type: 'assistant', message: { content: [] } });
const answer = (o) => { stream({ type: 'result', subtype: 'success', is_error: false, session_id: resume || 's' + turn, structured_output: o }); process.exit(0); };
const built = (o = {}) => answer({ status: 'done', summary: 'Made it', checked: 'ran it', not_checked: 'nothing', sahaj_check: 'look', questions: [], ...o });
const review = (problems = []) => answer({ verdict: problems.length ? 'fix' : 'pass', problems, questions: [] });
const isReview = prompt.startsWith('You check');
if (prompt.startsWith('Stop here for now')) { fs.mkdirSync('.loop', { recursive: true }); fs.writeFileSync('.loop/progress.md', '## Done\\nhalf of it\\n## Next\\nrun part two'); answer({ noted: true }); }
process.on('SIGINT', () => { stream({ type: 'result', subtype: 'error_during_execution', is_error: true }); process.exit(0); });
${claude}`);
  chmodSync(p('claude'), 0o755);
  const env = {
    ...process.env, LOOP_TEST: '1', LOOP_TICK_MS: '40', LOOP_STATE: p('state'), LOOP_CARDS: p('cards'), LOOP_DESK: p('desk'),
    LOOP_COPY_1: p('copy'), LOOP_COPY_2: p('copy'), LOOP_CLAUDE: p('claude'), ...more,
  };
  const cmd = (...args) => execFileSync('node', [LOOP, ...args], { env, encoding: 'utf8' });
  const begin = (...args) => {
    const c = spawn('node', [LOOP, 'start', '1', ...args], { env });
    let out = '';
    c.stdout.on('data', (d) => { out += d; });
    c.stderr.on('data', (d) => { out += d; });
    return { c, out: () => out, end: new Promise((r) => c.on('close', () => r(out))) };
  };
  const json = (f) => JSON.parse(readFileSync(p(`state/${f}.json`), 'utf8'));
  const every = () => readFileSync(p('calls'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const isNote = (c) => c.prompt.startsWith('Stop here for now');
  const calls = () => every().filter((c) => !isNote(c)), notes = () => every().filter(isNote);
  return { p, git, cmd, begin, json, calls, notes };
}
const until = async (f, what) => { for (let i = 0; i < 400; i++) { try { if (f()) return; } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 25)); } assert.fail(`never happened: ${what}`); };

test('two steps: built, checked by a second Claude, saved, logged', async () => {
  const w = world({ cards: { A1: '', A2: 'needs: A1\n' }, claude: "if (isReview) review(); fs.writeFileSync('f' + turn, 'x'); built();" });
  const out = await w.begin().end;
  assert.match(out, /SAVED A1[\s\S]*SAVED A2[\s\S]*All steps in this window are built/);
  assert.equal(w.git('log', '--format=%s').split('\n').join(','), 'A2: Step A2,A1: Step A1,start');
  assert.equal(w.git('status', '--porcelain'), '');
  assert.deepEqual(w.calls().map((c) => c.model), ['haiku', 'sonnet', 'haiku', 'sonnet']);
  assert.match(readFileSync(w.p('desk/Log 1 (AI Assistant).md'), 'utf8'), /A1 Step A1 \| Built \| Made it/);
  assert.match(readFileSync(w.p('desk/Report.md'), 'utf8'), /2 of 2 steps built/);
});

test('failing tests go back to the same Claude; after the fix it is saved', async () => {
  const w = world({ cards: { A1: '' }, claude: "if (isReview) review(); if (turn === 1) { fs.writeFileSync('broken', ''); built(); } fs.renameSync('broken', 'fixed'); built();" });
  await w.begin().end;
  assert.equal(w.json('window-1').cards.A1.status, 'done');
  assert.match(w.calls()[1].prompt, /Problems to fix[\s\S]*npm test/);
  assert.equal(w.calls()[1].resume, 's1');
});

test('still wrong after two fixes: parked on its own branch, and the next step still runs', async () => {
  const w = world({ cards: { A1: '', A2: '', A3: 'needs: A1\n' }, claude: `if (isReview) review(prompt.includes('Step A1') ? [{ what: 'wrong sum', where: 'f', must_fix: true }] : []);
    fs.writeFileSync('f' + turn, 'x'); built();` });
  const out = await w.begin().end;
  const { cards } = w.json('window-1');
  assert.deepEqual([cards.A1.status, cards.A2.status, cards.A3], ['parked', 'done', undefined]);
  assert.match(cards.A1.why, /wrong sum/);
  assert.match(w.git('show', '--stat', cards.A1.parked), /f1/);
  assert.equal(existsSync(w.p('copy/f1')), false);
  assert.match(out, /A3 needs step A1/);
  w.cmd('retry', 'A1');
  assert.equal(w.json('window-1').cards.A1, undefined);
});

test('a question only he can answer: moves on, and uses the answer afterwards', async () => {
  const w = world({ cards: { A1: '', A2: '' }, claude: `if (isReview) review();
    if (prompt.includes('Step A1') === false && prompt.includes('# Step A2') === false) built();
    if (prompt.includes('# Step A1') && !prompt.includes('Teal')) { fs.writeFileSync('half', 'x'); built({ status: 'blocked', summary: 'needs a colour', questions: [{ kind: 'question', text: 'Which colour?', why: 'taste', options: ['Teal'], blocks: false }] }); }
    fs.writeFileSync('g' + turn, 'x'); built();` });
  await w.begin().end;
  assert.deepEqual([w.json('window-1').cards.A1.status, w.json('window-1').cards.A2.status], ['waiting', 'done']);
  assert.equal(w.json('questions')[0].id, 'Q1');
  w.cmd('record', 'Q1', 'Teal please');
  await w.begin().end;
  assert.equal(w.json('window-1').cards.A1.status, 'done');
  assert.ok(w.calls().some((c) => c.prompt.includes('Which colour? -> Teal please') && c.prompt.includes('loop/parked-A1')));
});

test('pause in the middle, then continue: the same conversation is picked up', async () => {
  const w = world({ cards: { A1: '' }, claude: "if (isReview) review(); fs.writeFileSync('f', 'x'); if (turn === 1) setInterval(() => {}, 1000); else built();" });
  const run = w.begin();
  await until(() => w.calls().length === 1, 'first call');
  w.cmd('pause');
  await until(() => /PAUSED: you paused it/.test(run.out()), 'pause');
  assert.equal(w.calls().length, 1);
  assert.match(w.cmd('status'), /Paused: you paused it/);
  w.cmd('continue');
  await run.end;
  assert.equal(w.calls()[1].resume, 's1');
  assert.match(w.calls()[1].prompt, /You were paused/);
  assert.equal(w.json('window-1').cards.A1.status, 'done');
});

const waits = "if (isReview) review(); fs.writeFileSync('f' + turn, 'x'); if (turn === 1) setInterval(() => {}, 1000); else built();";
const changeCard = (w, text) => writeFileSync(w.p('cards/A1-x.md'), `---\nid: A1\ntitle: Step A1\nwindow: 1\nlevel: easy\n---\n${text}\n`);

test('stopped halfway: it writes a note first; a changed card and a new answer reach the same chat', async () => {
  const w = world({ cards: { A1: '' }, claude: waits });
  const run = w.begin();
  await until(() => w.calls().length === 1, 'first call');
  w.cmd('stop');
  await run.end;
  assert.equal(w.notes().length, 1);
  assert.equal(w.notes()[0].resume, 's1');
  const handoff = readFileSync(w.p('state/handoffs/loop-1-assistant/handoff.md'), 'utf8');
  assert.match(handoff, /\*\*In progress:\*\* A1 Step A1, building.*Next: run part two/);
  changeCard(w, 'Make it teal.');
  w.cmd('note', 'A1', 'and round');
  await w.begin().end;
  const next = w.calls()[1];
  assert.equal(next.resume, 's1');
  assert.match(next.prompt, /Sahaj changed this step[\s\S]*Make it teal\.[\s\S]*and round/);
  assert.ok(!next.prompt.includes('Nothing in this step changed'));
  assert.equal(w.json('window-1').cards.A1.status, 'done');
  assert.ok(!w.git('log', '--all', '--name-only', '--format=').includes('.loop'), 'the note never gets into git');
});

test('after a long break a fresh Claude starts from the card as it is now, the note and the changes', async () => {
  const w = world({ cards: { A1: '' }, claude: waits, env: { LOOP_KEEP_MS: '0' } });
  const run = w.begin();
  await until(() => w.calls().length === 1, 'first call');
  w.cmd('stop');
  await run.end;
  changeCard(w, 'Make it teal.');
  await w.begin().end;
  const next = w.calls()[1];
  assert.equal(next.resume, null);
  for (const t of ['# Rule sheet', 'Make it teal.', '# You are carrying on', 'run part two', 'Changed files: ?? f1']) assert.ok(next.prompt.includes(t), t);
  assert.ok(!next.prompt.includes('Do it.'));
});

test('a pause lets the action Claude is in finish first', async () => {
  const use = (o) => `stream({ type: '${o.type}', message: { content: [${JSON.stringify(o.c)}] } });`;
  const w = world({ cards: { A1: '' }, claude: `if (isReview) review(); if (turn === 1) { ${use({ type: 'assistant', c: { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'long' } } })}
    setTimeout(() => { fs.writeFileSync('finished', 'x'); ${use({ type: 'user', c: { type: 'tool_result', tool_use_id: 't1' } })} }, 900); setInterval(() => {}, 1000); } else built();` });
  const run = w.begin();
  await until(() => /Bash/.test(run.out()), 'the action');
  w.cmd('stop');
  await run.end;
  assert.ok(existsSync(w.p('copy/finished')));
  assert.equal(w.notes().length, 1);
  assert.match(w.notes()[0].prompt, /not refused by Sahaj/);
});

test('"stop now" skips the note', async () => {
  const w = world({ cards: { A1: '' }, claude: waits });
  const run = w.begin();
  await until(() => w.calls().length === 1, 'first call');
  w.cmd('stop', 'now');
  await run.end;
  assert.equal(w.notes().length, 0);
});

test('a chat that gets too long writes a note and hands over to a fresh Claude', async () => {
  const w = world({ cards: { A1: '' }, env: { LOOP_CHAT_TOKENS: '150000' }, claude: `if (isReview) review(); fs.writeFileSync('f' + turn, 'x');
    if (turn === 1) { stream({ type: 'assistant', message: { content: [], usage: { input_tokens: 5, cache_read_input_tokens: 160000 } } }); setInterval(() => {}, 1000); } else built();` });
  const out = await w.begin().end;
  assert.match(out, /the chat got long: handing over/);
  assert.equal(w.notes().length, 1);
  assert.deepEqual([w.calls()[1].resume, w.calls()[1].prompt.includes('run part two')], [null, true]);
  assert.equal(w.json('window-1').cards.A1.status, 'done');
});

test('changed while it is being checked: it goes back to building with the change', async () => {
  const w = world({ cards: { A1: '' }, claude: "if (isReview) setTimeout(review, turn === 2 ? 700 : 0); else { fs.writeFileSync('f' + turn, 'x'); built(); }" });
  const run = w.begin();
  await until(() => w.calls().length === 2, 'the check');
  changeCard(w, 'Make it teal.');
  await run.end;
  assert.match(w.calls()[2].prompt, /Sahaj changed this step[\s\S]*Make it teal/);
  assert.equal(w.calls().length, 4, 'built again and checked again');
  assert.equal(w.json('window-1').cards.A1.status, 'done');
});

test('stopped before it could read the change: it is told again', async () => {
  const w = world({ cards: { A1: '' }, env: { DEAF: '1' }, claude: "if (isReview) review(); fs.writeFileSync('f' + turn, 'x'); if (turn === 1 || turn === 3) setInterval(() => {}, 1000); else built();" });
  const stopAt = async (n) => { const run = w.begin(); await until(() => w.calls().length === n, `call ${n}`); w.cmd('stop', 'now'); await run.end; };
  await stopAt(1);
  changeCard(w, 'Make it teal.');
  writeFileSync(w.p('count'), '1'); // the next one is turn 2, which says nothing before it is stopped
  const quiet = readFileSync(w.p('claude'), 'utf8');
  writeFileSync(w.p('claude'), quiet.replace('turn === 1 || turn === 3', 'turn < 3'));
  await stopAt(2);
  await w.begin().end;
  assert.match(w.calls()[1].prompt, /Make it teal/);
  assert.match(w.calls()[2].prompt, /Make it teal/, 'told again');
});

test('a change in the last round gets all its rounds again, and old small faults are forgotten', async () => {
  const w = world({ cards: { A1: '' }, claude: `if (isReview) { const old = !prompt.includes('teal'); const n = fs.existsSync('${'$'}{p0}') ? 1 : 0;
      if (old) setTimeout(() => review([{ what: 'cut off', where: 'f', must_fix: true, serious: false }]), prompt.includes('round 3') ? 700 : 0);
      else review(prompt.includes('only full check') ? [{ what: 'teal missing', where: 'f', must_fix: true, serious: true }] : []); }
    else { fs.writeFileSync('f' + turn, 'x'); built(); }`.replace("const n = fs.existsSync('${p0}') ? 1 : 0;", '') });
  const run = w.begin('--one');
  await until(() => w.calls().some((c) => c.prompt.includes('This is round 3')), 'the last check');
  changeCard(w, 'Make it teal.');
  await run.end;
  const a = w.json('window-1').cards.A1;
  assert.deepEqual([a.status, a.faults], ['done', undefined]);
  assert.equal(loadCards(w.p('cards')).length, 1, 'no follow-up for a fault that is gone');
});

test('a mistake in a card does not park or stop anything; it says so', async () => {
  const w = world({ cards: { A1: '', A2: '' }, claude: "if (isReview) setTimeout(review, 400); else { fs.writeFileSync('f' + turn, 'x'); built(); }" });
  const run = w.begin();
  await until(() => w.calls().length === 2, 'the check');
  writeFileSync(w.p('cards/A3-x.md'), '---\nid: A3\ntitle: x\nwindow: 1\nlevel: silly\n---\n');
  const out = await run.end;
  assert.match(out, /A step card has a mistake.*A3-x\.md/);
  assert.deepEqual(['A1', 'A2'].map((id) => w.json('window-1').cards[id].status), ['done', 'done']);
});

test('a question already on his list is not asked again, and does not count as a change by him', async () => {
  const w = world({ cards: { A1: '' }, claude: `if (isReview) review(prompt.includes('only full check') ? [{ what: 'odd', where: 'f', must_fix: true, serious: true }] : []);
    fs.writeFileSync('f' + turn, 'x'); built(turn === 1 ? { questions: [{ kind: 'question', text: 'Blue or green?', why: 'taste', options: [], blocks: false }] } : {});` });
  const out = await w.begin().end;
  assert.ok(!out.includes('Sahaj changed this step'));
  assert.match(w.calls()[2].prompt, /odd \(f\)[\s\S]*Don't ask again in other words:\n- Blue or green\?/);
  assert.equal(w.calls().length, 4);
});

test('a banned file is put back without costing a round; the rest is saved', async () => {
  const w = world({ cards: { A1: '' }, claude: "if (isReview) review(); fs.mkdirSync('.github/workflows', { recursive: true }); fs.writeFileSync('.github/workflows/x.yml', 'x'); fs.writeFileSync('LICENSE', 'mine now'); fs.writeFileSync('good', 'x'); require('child_process').execFileSync('git', ['add', '-A']); built();" });
  writeFileSync(w.p('copy/LICENSE'), 'AGPL');
  w.git('add', '-A'); w.git('commit', '-q', '-m', 'licence');
  const out = await w.begin().end;
  assert.match(out, /put back.*x\.yml/);
  assert.equal(w.calls().length, 2, 'one build, one check');
  assert.equal(w.git('show', '--name-only', '--format=', 'HEAD'), 'good');
  assert.equal(readFileSync(w.p('copy/LICENSE'), 'utf8'), 'AGPL');
  assert.match(execFileSync('grep', ['-r', 'mine now', w.p('state/taken-out')], { encoding: 'utf8' }), /LICENSE/, 'what it wrote is kept');
  assert.match(readFileSync(w.p('desk/Log 1 (AI Assistant).md'), 'utf8'), /The loop put back/);
});

test('small faults after the last round: saved, listed, and made into a follow-up step; a serious one parks it', async () => {
  const faulty = (serious) => `if (isReview && prompt.includes('# Step A1')) review([{ what: 'label is cut off', where: 'f', must_fix: true${serious} }]); if (isReview) review(); fs.writeFileSync('f' + turn, 'x'); built();`;
  const w = world({ cards: { A1: '' }, claude: faulty(', serious: false') });
  await w.begin('--one').end;
  const a = w.json('window-1').cards.A1;
  assert.deepEqual([a.status, a.followUp, a.faults.length], ['done', 'F1', 1]);
  const f = loadCards(w.p('cards')).find((c) => c.id === 'F1');
  assert.ok(f.needs.includes('A1') && f.body.includes('label is cut off') && f.body.includes('## Done when'));
  assert.match(readFileSync(w.p('desk/Report.md'), 'utf8'), /Small faults left, follow-up step F1/);
  const reviews = w.calls().filter((c) => c.prompt.startsWith('You check'));
  assert.match(reviews[0].prompt, /list EVERY problem/);
  assert.match(reviews[1].prompt, /round 2[\s\S]*- label is cut off/);
  const y = world({ cards: { A1: '' }, claude: "if (isReview) review([{ what: 'cut off', where: 'f', must_fix: true, serious: false }]); fs.writeFileSync('f' + turn, 'x'); built();" });
  await y.begin().end;
  assert.deepEqual(loadCards(y.p('cards')).map((c) => c.id), ['F1', 'A1'], 'a follow-up never makes another');
  for (const other of ['', ', serious: true']) { // not said counts as serious
    const x = world({ cards: { A1: '' }, claude: faulty(other) });
    await x.begin().end;
    assert.equal(x.json('window-1').cards.A1.status, 'parked');
  }
});

test('the rule sheet names the banned files and holds each project\'s own rules', () => {
  for (const t of ['.github/', 'Control+Option', 'safety.mjs', 'progress.md']) assert.ok(RULES(WINDOWS[1]).includes(t), t);
  for (const t of ['.github/', 'DESIGN.md', 'NO DATA', 'editionCore.ts', 'public']) assert.ok(RULES(WINDOWS[2]).includes(t), t);
  for (const n of [1, 2]) assert.ok(RULES(WINDOWS[n]).length < 9000, 'about one page');
  assert.equal(nextOf('## Done\nx\n## Next\nRun it\n'), 'Run it');
  assert.equal(nextOf('**Next:** open f.mjs'), 'open f.mjs');
  assert.equal(nextOf(''), '');
  assert.equal(parseCard(followUpCard('F3', card('A1'), ['a\nb'])).id, 'F3');
});

test('closed in the middle (crash or restart): start carries on from the same place', async () => {
  const w = world({ cards: { A1: '' }, claude: "if (isReview) review(); fs.writeFileSync('f', 'x'); if (turn === 1) setInterval(() => {}, 1000); else built();" });
  const run = w.begin();
  await until(() => w.calls().length === 1, 'first call');
  run.c.kill('SIGTERM');
  assert.match(await run.end, /Unfinished work is kept/);
  assert.equal(w.json('window-1').current.id, 'A1');
  await w.begin().end;
  assert.equal(w.calls()[1].resume, 's1');
  assert.equal(w.json('window-1').cards.A1.status, 'done');
});

test('high usage pauses by itself and carries on after the reset; unplugging pauses too', async () => {
  const w = world({ cards: { A1: '' }, claude: `if (isReview) review();
    if (turn === 1) { stream({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { five_hour: { utilization: 0.9, resetsAt: Date.now() / 1000 + 1.5 }, seven_day: { utilization: 0.1, resetsAt: Date.now() / 1000 + 999 } } } }); setInterval(() => {}, 1000); }
    else { fs.writeFileSync('f', 'x'); built(); }` });
  const run = w.begin();
  await until(() => /5-hour usage is at 90%/.test(run.out()), 'usage pause');
  mkdirSync(w.p('state'), { recursive: true });
  writeFileSync(w.p('state/fake-mac.json'), JSON.stringify({ plugged: false, battery: 20 }));
  await until(() => /unplugged/.test(run.out()), 'battery pause');
  writeFileSync(w.p('state/fake-mac.json'), '{}');
  await run.end;
  assert.equal(w.json('window-1').cards.A1.status, 'done');
});

test('asks for another connection and gets it; a window cannot be started twice', async () => {
  const w = world({ cards: { A1: '' }, claude: "if (isReview) review(); if (turn === 1) built({ status: 'needs_tool', tool: 'cloudflare-docs' }); fs.writeFileSync('f', 'x'); setTimeout(built, 600);" });
  const run = w.begin();
  await until(() => w.calls().length === 2, 'second call');
  assert.throws(() => w.cmd('start', '1'), /already running/);
  assert.match(await run.end, /asked for the cloudflare-docs connection: added/);
  assert.equal(w.json('window-1').cards.A1.status, 'done');
});

test('retry and approved typed while the window runs are kept; the step being built is refused', async () => {
  const w = world({ cards: { A1: '', A2: '', A3: '' }, claude: `if (isReview) review(); if (prompt.includes('# Step A1')) built({ status: 'blocked', summary: 'no' });
    if (prompt.includes('# Step A3')) { fs.writeFileSync('h' + turn, 'x'); setTimeout(built, 1500); } else { fs.writeFileSync('g' + turn, 'x'); built(); }` });
  const run = w.begin('--one');
  await run.end;
  await w.begin('--one').end;
  const last = w.begin('--one');
  await until(() => w.json('window-1').current?.id === 'A3' && w.calls().at(-1).prompt.includes('# Step A3'), 'A3 is being built');
  w.cmd('retry', 'A1');
  w.cmd('approved', 'A2');
  assert.throws(() => w.cmd('retry', 'A3'), /being built right now/);
  await last.end;
  const { cards } = w.json('window-1');
  assert.equal(cards.A1, undefined, 'retry kept');
  assert.ok(cards.A2.approved, 'approved kept');
  assert.equal(cards.A3.status, 'done');
});

test('each step reads the handoff; lessons and tools reach the next one and the log', async () => {
  const w = world({ cards: { A1: '', A2: '' }, claude: `if (isReview) review(); fs.writeFileSync('f' + turn, 'x');
    stream({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'graphify def x' } }] } });
    built({ lessons: ['Mind the gap'] });` });
  await w.begin().end;
  const builds = w.calls().filter((c) => c.prompt.includes('## How to work'));
  assert.match(builds[0].prompt, /Where this window is[\s\S]*0 of 2 built/);
  assert.match(builds[1].prompt, /Mind the gap \(A1\)/);
  assert.match(builds[0].prompt, /Ask Opus at hard decisions/);
  assert.match(readFileSync(w.p('desk/Log 1 (AI Assistant).md'), 'utf8'), /\*\*Tools used:\*\* Graphify/);
  assert.match(readFileSync(w.p('state/handoffs/loop-1-assistant/handoff.md'), 'utf8'), /2 of 2 built/);
});

test('a replaced note or answer is kept in the file but left out', () => {
  const w = world({ cards: { A1: '' }, claude: '' });
  w.cmd('note', 'A1', 'old wish');
  assert.match(w.cmd('notes'), /^0 {2}A1 {2}old wish/);
  w.cmd('replaced', '0');
  assert.match(w.cmd('notes'), /replaced.*old wish/);
  assert.throws(() => w.cmd('replaced', 'Q9'), /No note or question/);
  w.cmd('ask', 'A1', JSON.stringify({ kind: 'question', text: 'Twice?', why: 'x', blocks: false }));
  w.cmd('replaced', 'Q1');
  assert.match(w.cmd('status'), /Waiting on you: 0/);
});

test('takeout keeps files and refuses anything outside the copy', () => {
  const w = world({ cards: { A1: '' }, claude: '' });
  writeFileSync(w.p('copy/old.js'), 'x');
  writeFileSync(w.p('mine.txt'), 'x');
  const run = (f) => execFileSync('node', [LOOP, 'takeout', f], { cwd: w.p('copy'), env: { ...process.env, LOOP_STATE: w.p('state'), LOOP_COPY: w.p('copy') }, encoding: 'utf8', stdio: 'pipe' });
  assert.match(run('old.js'), /taken out: old.js/);
  assert.equal(existsSync(w.p('copy/old.js')), false);
  assert.throws(() => run('../mine.txt'), /not inside/);
  assert.throws(() => run('.git'), /not inside/);
  assert.ok(existsSync(w.p('mine.txt')));
});

test('the real step cards are all readable', () => {
  for (const c of loadCards()) assert.ok(c.body.includes('## Done when'), `${c.id} has no "Done when"`);
});
