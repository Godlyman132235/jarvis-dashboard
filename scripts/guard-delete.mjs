#!/usr/bin/env node
// Claude Code "PreToolUse" hook: Sahaj's rule is "ask before deleting anything".
// If a tool call would delete something, this prints an "ask" answer so Claude Code
// shows a permission question. Otherwise it prints nothing and the call goes ahead.
// Node built-ins only. It must never break a session: any error means "say nothing".

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PREFIX = "Sahaj's rule: ask before deleting anything.";
const MCP_DELETE = /^mcp__.*(delete|trash|remove)/i;

// ---------------------------------------------------------------------------
// 1. Split a shell line into simple commands (a list of words each).
//    Quotes are respected, so words inside "..." or '...' are never commands.
// ---------------------------------------------------------------------------

const PLACEHOLDER = '\u0000'; // stands in for $(...) / `...` inside a word

function findBacktick(src, i) {
  while (i < src.length) {
    if (src[i] === '\\') { i += 2; continue; }
    if (src[i] === '`') return i;
    i++;
  }
  return src.length;
}

function skipHeredoc(src, i, delim) {
  while (i < src.length) {
    let j = src.indexOf('\n', i);
    if (j === -1) j = src.length;
    const line = src.slice(i, j);
    i = j + 1;
    if (line.trim() === delim) break;
  }
  return Math.min(i, src.length);
}

function parseDouble(src, i, out, add) {
  let text = '';
  while (i < src.length && src[i] !== '"') {
    const c = src[i];
    if (c === '\\' && i + 1 < src.length) { text += src[i + 1]; i += 2; continue; }
    if (c === '$' && src[i + 1] === '(' && src[i + 2] !== '(') {
      i = parseList(src, i + 2, out, true);
      text += PLACEHOLDER;
      continue;
    }
    if (c === '`') {
      const j = findBacktick(src, i + 1);
      parseList(src.slice(i + 1, j), 0, out, false);
      text += PLACEHOLDER;
      i = j + 1;
      continue;
    }
    text += c;
    i++;
  }
  add(text);
  return i + 1;
}

// Parses from `start`; pushes every simple command (array of words) into `out`.
// Returns the index just after the end it consumed (matters for $( ... ) ).
function parseList(src, start, out, inParen) {
  let i = start;
  let cur = [];
  let word = null;
  const heredocs = [];
  const add = (s) => { word = (word ?? '') + s; };
  const flushWord = () => { if (word !== null) { cur.push(word); word = null; } };
  const endCmd = () => { flushWord(); if (cur.length) out.push(cur); cur = []; };

  while (i < src.length) {
    const c = src[i];
    if (c === '\\') {
      if (src[i + 1] === '\n') { i += 2; continue; }
      if (i + 1 < src.length) add(src[i + 1]);
      i += 2;
      continue;
    }
    if (c === "'") {
      const j = src.indexOf("'", i + 1);
      const end = j === -1 ? src.length : j;
      add(src.slice(i + 1, end));
      i = end + 1;
      continue;
    }
    if (c === '"') { i = parseDouble(src, i + 1, out, add); continue; }
    if (c === '`') {
      const j = findBacktick(src, i + 1);
      parseList(src.slice(i + 1, j), 0, out, false);
      add(PLACEHOLDER);
      i = j + 1;
      continue;
    }
    if (c === '$' && src[i + 1] === '(') {
      if (src[i + 2] === '(') { // $(( arithmetic ))
        const j = src.indexOf('))', i + 3);
        add(PLACEHOLDER);
        i = j === -1 ? src.length : j + 2;
        continue;
      }
      i = parseList(src, i + 2, out, true);
      add(PLACEHOLDER);
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') { flushWord(); i++; continue; }
    if (c === '\n') {
      endCmd();
      i++;
      for (const h of heredocs) i = skipHeredoc(src, i, h);
      heredocs.length = 0;
      continue;
    }
    if (c === '#' && word === null) { // comment
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '<' && src[i + 1] === '<' && src[i + 2] !== '<') { // heredoc: <<EOF, <<-'EOF'
      const m = /^<<-?\s*(?:'([^']*)'|"([^"]*)"|\\?([^\s;&|()<>]+))/.exec(src.slice(i));
      if (m) {
        heredocs.push(m[1] ?? m[2] ?? m[3]);
        i += m[0].length;
        continue;
      }
    }
    if (c === ';' || c === '|' || c === '(') { endCmd(); i++; continue; }
    if (c === '&') {
      // 2>&1, >&2 and &> are redirections, not command separators
      if (src[i - 1] === '>' || src[i - 1] === '<' || src[i + 1] === '>') { add(c); i++; continue; }
      endCmd();
      i++;
      continue;
    }
    if (c === ')') {
      endCmd();
      i++;
      if (inParen) return i;
      continue;
    }
    add(c);
    i++;
  }
  endCmd();
  return i;
}

export function splitCommands(line) {
  const out = [];
  parseList(String(line), 0, out, false);
  return out;
}

// ---------------------------------------------------------------------------
// 2. Decide whether one simple command deletes something.
// ---------------------------------------------------------------------------

const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/;
const SKIP_WORDS = new Set(['!', '{', '}', 'if', 'then', 'else', 'elif', 'fi', 'do', 'done', 'while', 'until', 'case', 'esac']);
const DELETERS = new Set(['rm', 'rmdir', 'unlink', 'shred', 'srm', 'trash', 'trash-put']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const INTERPRETERS = /^(python[0-9.]*|node|deno|bun|ruby|perl)$/;
const INLINE_FLAG = /^(-c|-e|-p|-pe|-ne|--eval|--print)$/;
const DELETING_CODE = /\b(rmtree|unlink|unlinkSync|rmSync|rmdirSync|removedirs|remove_tree|rm_rf)\b|os\.(remove|rmdir)\b|fs\.(rm|rmdir)\b|File\.delete|FileUtils\.rm/;

// Commands that run another command; value = options that take a value.
const WRAPPERS = {
  sudo: new Set(['-u', '-g', '-h', '-p', '-C', '-D', '-R', '-T', '-U', '-r', '-t']),
  doas: new Set(['-u', '-C']),
  env: new Set(['-u', '-C', '-S', '-P']),
  nice: new Set(['-n']),
  ionice: new Set(['-c', '-n', '-p']),
  timeout: new Set(['-s', '-k']),
  xargs: new Set(['-I', '-n', '-P', '-L', '-d', '-E', '-s', '-a', '-R', '-S', '-J']),
  stdbuf: new Set(['-i', '-o', '-e']),
  nohup: new Set(),
  command: new Set(),
  builtin: new Set(),
  exec: new Set(['-a']),
  time: new Set(['-f', '-o']),
};

const baseName = (w) => String(w).replace(/\/+$/, '').split('/').pop();

function summarize(words) {
  let s = words
    .map((w) => (/\s/.test(w) ? `'${w}'` : w))
    .join(' ')
    .replace(/\u0000/g, '...')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/"/g, "'")
    .trim();
  if (s.length > 70) s = `${s.slice(0, 67)}...`;
  return s;
}

function hasHttpDelete(args) {
  for (let k = 0; k < args.length; k++) {
    const a = args[k];
    if (/^(-X|--request|--method)$/.test(a) && /^DELETE$/i.test(args[k + 1] ?? '')) return true;
    if (/^(-X|--request=|--method=)DELETE$/i.test(a)) return true;
  }
  return false;
}

// Returns true when `name args...` deletes something. `depth` guards "sh -c" nesting.
function deletes(name, args, depth) {
  if (DELETERS.has(name)) return true;

  if (name === 'git') {
    let i = 0;
    while (i < args.length) {
      const a = args[i];
      if (['-C', '-c', '--git-dir', '--work-tree', '--namespace'].includes(a)) { i += 2; continue; }
      if (a.startsWith('-')) { i++; continue; }
      break;
    }
    const sub = args[i];
    const rest = args.slice(i + 1);
    const shortFlag = (a, letters) => new RegExp(`^-[a-zA-Z]*[${letters}][a-zA-Z]*$`).test(a);
    switch (sub) {
      case 'rm': return true;
      case 'clean': return !rest.some((a) => a === '--dry-run' || shortFlag(a, 'n'));
      case 'worktree': return rest[0] === 'remove';
      case 'branch': return rest.some((a) => a === '--delete' || shortFlag(a, 'dD'));
      case 'tag': return rest.some((a) => a === '--delete' || shortFlag(a, 'd'));
      case 'stash': return rest[0] === 'drop' || rest[0] === 'clear';
      case 'push': return rest.some((a) => a === '--delete' || shortFlag(a, 'd') || /^\+?:[^:\s]/.test(a));
      default: return false;
    }
  }

  if (name === 'find') {
    if (args.includes('-delete')) return true;
    return args.some((a, k) => ['-exec', '-execdir', '-ok', '-okdir'].includes(a) && DELETERS.has(baseName(args[k + 1] ?? '')));
  }

  if (name === 'mv') {
    const plain = [];
    let target = null;
    for (let k = 0; k < args.length; k++) {
      const a = args[k];
      if (a === '-t' || a === '--target-directory') { target = args[++k]; continue; }
      if (a.startsWith('--target-directory=')) { target = a.slice('--target-directory='.length); continue; }
      if (a === '--') { plain.push(...args.slice(k + 1)); break; }
      if (a.startsWith('-') && a.length > 1) continue;
      plain.push(a);
    }
    const dest = target ?? plain[plain.length - 1];
    return typeof dest === 'string' && /(^|\/)\.Trash(-\d+)?(\/|$)/.test(dest);
  }

  if (name === 'rsync') {
    return args.some((a) => /^--delete(-|=|$)/.test(a) || a === '--del' || a === '--remove-source-files');
  }

  if (SHELLS.has(name) && depth < 3) {
    const k = args.findIndex((a) => /^-[a-zA-Z]*c[a-zA-Z]*$/.test(a));
    if (k !== -1 && typeof args[k + 1] === 'string') return findDeletion(args[k + 1], depth + 1) !== null;
    return false;
  }
  if (name === 'eval' && depth < 3) return findDeletion(args.join(' '), depth + 1) !== null;

  if (name === 'gh') {
    const words = args.filter((a) => !a.startsWith('-')).slice(0, 3);
    if (words.includes('delete')) return true;
    return words[0] === 'api' && hasHttpDelete(args);
  }
  if (name === 'curl' || name === 'wget') return hasHttpDelete(args);

  if (INTERPRETERS.test(name) && args.some((a) => INLINE_FLAG.test(a))) {
    return DELETING_CODE.test(args.join(' '));
  }
  return false;
}

// Returns a short description of the first deleting command in `line`, or null.
function findDeletion(line, depth = 0) {
  for (const words of splitCommands(line)) {
    let i = 0;
    while (i < words.length) {
      const w = words[i];
      if (SKIP_WORDS.has(w) || ASSIGN.test(w)) { i++; continue; }
      const name = baseName(w);
      const valueOpts = WRAPPERS[name];
      if (valueOpts) {
        let j = i + 1;
        let positional = name === 'timeout' ? 1 : 0; // the duration
        while (j < words.length) {
          const x = words[j];
          if (x === '--') { j++; break; }
          if (x.startsWith('-') && x.length > 1) {
            if (name === 'command' && /^-[a-zA-Z]*[vV]/.test(x)) return null; // "command -v rm" only looks
            j += valueOpts.has(x) ? 2 : 1;
            continue;
          }
          if (ASSIGN.test(x)) { j++; continue; }
          if (positional > 0) { positional--; j++; continue; }
          break;
        }
        i = j;
        continue;
      }
      if (deletes(name, words.slice(i + 1), depth)) return summarize(words.slice(i));
      break;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// 3. The public decision function.
// ---------------------------------------------------------------------------

function describeMcp(toolName, toolInput) {
  const parts = String(toolName).split('__');
  const server = (parts[1] || 'a connected app').replace(/^claude_ai_/, '').replace(/_/g, ' ');
  const action = parts.slice(2).join(' ').replace(/_/g, ' ') || 'delete';
  let idPart = '';
  if (toolInput && typeof toolInput === 'object') {
    for (const key of ['id', 'name', 'title', 'path', 'messageId', 'threadId', 'blockId']) {
      const v = toolInput[key];
      if ((typeof v === 'string' || typeof v === 'number') && String(v).length <= 40) {
        idPart = ` (${key} ${String(v).replace(/[\r\n]+/g, ' ')})`;
        break;
      }
    }
  }
  return `${action} in ${server}${idPart}`;
}

// Returns a plain reason string when the tool call deletes something, else null.
export function deletionReason(toolName, toolInput) {
  try {
    const name = String(toolName ?? '');
    if (MCP_DELETE.test(name)) return `${PREFIX} This would delete: ${describeMcp(name, toolInput)}.`;
    if (name === 'Bash') {
      const command = toolInput && typeof toolInput === 'object' ? toolInput.command : null;
      if (typeof command !== 'string') return null;
      const hit = findDeletion(command);
      if (hit) return `${PREFIX} This would delete: "${hit}".`;
    }
    return null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// 4. Hook entry point.
// ---------------------------------------------------------------------------

async function readStdin(timeoutMs = 1500) {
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

async function main() {
  const input = await readStdin();
  const reason = deletionReason(input.tool_name, input.tool_input);
  if (reason) {
    process.stdout.write(`${JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'ask',
        permissionDecisionReason: reason,
      },
    })}\n`);
  }
}

if (isMain()) {
  main()
    .catch((err) => { try { process.stderr.write(`guard-delete: skipped (${err && err.message})\n`); } catch { /* ignore */ } })
    .finally(() => process.exit(0));
}
