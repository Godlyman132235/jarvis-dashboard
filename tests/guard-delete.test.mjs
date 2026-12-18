// Tests for scripts/guard-delete.mjs (the "ask before deleting" hook).
import test from 'node:test';
import assert from 'node:assert/strict';
import { deletionReason, splitCommands } from '../scripts/guard-delete.mjs';

const bash = (command) => deletionReason('Bash', { command });

test('asks before commands that delete', () => {
  const deleting = [
    'rm -rf x',
    'rm file.txt',
    'rmdir old-folder',
    'unlink a.txt',
    'shred -u secret.txt',
    'trash old.txt',
    'git rm app/src/old.ts',
    'git clean -fd',
    'git worktree remove ../wt',
    'git branch -D old-branch',
    'git branch -d old-branch',
    'git branch --delete old-branch',
    'git push origin --delete old-branch',
    'git push origin :old-branch',
    "find . -name '*.log' -delete",
    'find . -type f -name x -exec rm {} \\;',
    'mv notes.md ~/.Trash',
    'mv a.txt b.txt ~/.Trash/',
    'ls *.tmp | xargs rm',
    'rsync -a --delete src/ dst/',
    'cd build && rm -rf out',
    'echo done; rm x',
    'false || rm x',
    'echo $(rm x)',
    'sudo rm -rf /tmp/x',
    'env FOO=1 rm x',
    'command rm x',
    'FOO=bar rm x',
    'bash -c "rm -rf x"',
    'git -C ../other rm x',
    '/bin/rm x',
    '\\rm x',
    'xargs -0 -n1 rm -f',
    'for f in *.tmp; do rm "$f"; done',
    'git stash drop',
    'git tag -d v1',
    'curl -X DELETE https://example.com/item/1',
    'gh repo delete my-repo',
    `python3 -c "import shutil; shutil.rmtree('x')"`,
    'echo hi\nrm x',
    'time rm x',
    'timeout 5 rm x',
  ];
  for (const command of deleting) {
    const reason = bash(command);
    assert.ok(reason, `should ask for: ${command}`);
    assert.match(reason, /^Sahaj's rule: ask before deleting anything\. This would delete: /);
  }
});

test('does not ask for harmless commands (including words that only look like deleting)', () => {
  const harmless = [
    'echo "rm"',
    'echo rm -rf x',
    'echo "a; rm x"',
    "echo '$(rm x)'",
    'grep rm file.txt',
    'cat ./confirm.txt',
    'docker run --rm node:20 echo hi',
    'ls -la',
    'git status',
    'git branch --list',
    'git branch -vv',
    'git push origin main',
    'git push origin HEAD:refs/heads/work',
    'git clean -n',
    'git commit -m "rm old file"',
    "find . -name 'x'",
    'mv a.txt b.txt',
    'mv a.txt ~/Documents',
    'rsync -a src/ dst/',
    'npm run rm-thing',
    'command -v rm',
    '# rm x',
    'git log --oneline | head',
    'cd firmware && ls',
    'node build.mjs',
  ];
  for (const command of harmless) {
    assert.equal(bash(command), null, `should not ask for: ${command}`);
  }
});

test('a commit message that mentions rm inside a heredoc is fine', () => {
  const command = [
    'git commit -m "$(cat <<\'EOF\'',
    'Remove the old file with rm -rf build (see notes)',
    'EOF',
    ')"',
  ].join('\n');
  assert.equal(bash(command), null);
});

test('a command after a heredoc still counts', () => {
  const command = ['cat <<EOF', 'hello', 'EOF', 'rm x'].join('\n');
  assert.ok(bash(command));
});

test('connected-app tools that delete always ask', () => {
  assert.match(deletionReason('mcp__jarvis__delete_block', { id: 'abc123' }), /delete block in jarvis \(id abc123\)/);
  assert.ok(deletionReason('mcp__claude_ai_Gmail__trash_message', { messageId: 'm1' }));
  assert.ok(deletionReason('mcp__claude_ai_Todoist__delete-object', {}));
  assert.ok(deletionReason('mcp__thing__Remove_Item', undefined));
});

test('other tools and odd input never ask or crash', () => {
  assert.equal(deletionReason('mcp__jarvis__add_todo', { title: 'x' }), null);
  assert.equal(deletionReason('Read', { file_path: '/tmp/x' }), null);
  assert.equal(deletionReason('Edit', {}), null);
  assert.equal(deletionReason('Bash', undefined), null);
  assert.equal(deletionReason('Bash', { command: 42 }), null);
  assert.equal(deletionReason(undefined, undefined), null);
});

test('the reason is one short line', () => {
  const reason = bash('rm -rf ' + 'very-long-folder-name/'.repeat(20));
  assert.ok(!reason.includes('\n'));
  assert.ok(reason.length < 200);
});

test('splitCommands keeps quoted text together', () => {
  assert.deepEqual(splitCommands('echo "a; b" && ls'), [['echo', 'a; b'], ['ls']]);
});
