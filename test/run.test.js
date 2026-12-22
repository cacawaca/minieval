import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatText, parseCases, runCases, stopAll } from '../src/index.js';

const CLI = fileURLToPath(new URL('../bin/minieval.js', import.meta.url));
const node = `"${process.execPath}"`;

function folder(t, files = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'minieval тест '));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  return dir;
}
const cases = (...list) => parseCases(JSON.stringify(list));
const ECHO = 'process.stdin.pipe(process.stdout);';

const isAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function assertGone(file) {
  const pids = JSON.parse(readFileSync(file, 'utf8'));
  assert.ok(pids.length >= 1);
  for (let i = 0; i < 200 && pids.some(isAlive); i++) await new Promise((r) => { setTimeout(r, 50); });
  assert.deepEqual(pids.filter(isAlive), [], 'still running');
}
// Starts a child that lives on, writes both process ids to pids.json, then hangs or exits.
const parent = (output, end) => `
  const child = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: ['ignore', '${output}', 'ignore'], detached: process.platform === 'win32', windowsHide: true, cwd: require('os').tmpdir() });
  require('fs').writeFileSync('pids.json', JSON.stringify([process.pid, child.pid]));
  console.log('answer');
  child.unref();
  ${end}`;

// Most of the time here is spent waiting for processes, so the tests overlap.
describe('against real processes', { concurrency: 3 }, () => {
test('the prompt reaches the command unchanged', async (t) => {
  const cwd = folder(t, { 'echo.js': ECHO });
  const prompt = 'Кавычки " \' и $HOME %PATH% `x`\nвторая строка 👋 & | > <';
  const result = await runCases(cases({ prompt, assert: { equals: prompt } }, { prompt: 'x'.repeat(300_000), assert: { 'max-length': 300_000 } }), { cmd: `${node} echo.js`, cwd });
  assert.deepEqual(result.cases.map((c) => c.results[0].failures), [[], []]);
});

test('runs are counted: rate, flakiness, threshold, and runs of a single case', async (t) => {
  const cwd = folder(t, { 'flaky.js': 'console.log(Number(process.env.MINIEVAL_RUN) % 4 ? "good" : "bad")' });
  const list = cases({ id: 'a', prompt: '', assert: { contains: 'good' } }, { id: 'b', prompt: '', assert: { contains: 'good' }, runs: 2 });
  const strict = await runCases(list, { cmd: `${node} flaky.js`, runs: 8, cwd });
  assert.deepEqual(strict.cases.map((c) => [c.passed, c.runs, c.ok, c.flaky]), [[6, 8, false, true], [2, 2, true, false]]);
  assert.equal((await runCases(list, { cmd: `${node} flaky.js`, runs: 8, minPass: 0.75, cwd })).cases[0].ok, true);
});

test('a failing command is an error, whatever it printed', async (t) => {
  const cwd = folder(t, { 'fail.js': 'console.log("Paris"); console.error("Error: 429 rate limited"); process.exitCode = 1;' });
  const [one] = (await runCases(cases({ prompt: 'x', assert: { contains: 'Paris' } }), { cmd: `${node} fail.js`, cwd })).cases;
  assert.equal(one.passed, 0);
  assert.deepEqual(one.results[0].failures.map((f) => f.type), ['command-error']);
  assert.match(one.results[0].failures[0].reason, /429/);
});

test('output that is not UTF-8 is not silently mangled', async (t) => {
  const cwd = folder(t, { 'cp1251.js': 'process.stdout.write(Buffer.from([0xcf, 0xf0, 0xe8]))' });
  const [one] = (await runCases(cases({ prompt: 'x', assert: { 'max-length': 100 } }), { cmd: `${node} cp1251.js`, cwd })).cases;
  assert.match(one.results[0].failures[0].reason, /UTF-8/);
});

test('custom command: answer on stdin, exit code decides', async (t) => {
  const cwd = folder(t, { 'echo.js': ECHO, 'even.js': 'let s = ""; process.stdin.on("data", (d) => { s += d; }).on("end", () => { if (s % 2) { console.log(s + " is odd"); process.exitCode = 1; } });' });
  const check = { command: `${node} even.js` };
  const { cases: [four, five] } = await runCases(cases({ prompt: '4', assert: check }, { prompt: '5', assert: check }), { cmd: `${node} echo.js`, cwd });
  assert.equal(four.passed, 1);
  assert.match(five.results[0].failures[0].reason, /5 is odd/);
});

test('no more commands at once than allowed', async (t) => {
  const cwd = folder(t, { 'busy.js': 'const fs = require("fs"); const f = "busy-" + process.pid; fs.writeFileSync(f, ""); const n = fs.readdirSync(".").filter((x) => x.startsWith("busy-")).length; setTimeout(() => { fs.unlinkSync(f); console.log(n); }, 150);' });
  const { cases: [one] } = await runCases(cases({ prompt: '', assert: { regex: '^[12]$', flags: 'm' }, runs: 6 }), { cmd: `${node} busy.js`, concurrency: 2, cwd });
  assert.equal(one.passed, 6, JSON.stringify(one.results.map((r) => r.output)));
});

test('a timeout kills the shell, the command and its children', async (t) => {
  const cwd = folder(t, { 'hang.js': parent('ignore', 'setInterval(() => {}, 1000);') });
  const pids = path.join(cwd, 'pids.json');
  const running = runCases(cases({ prompt: 'x', assert: { contains: 'answer' } }), { cmd: `${node} hang.js`, timeout: 1500, cwd });
  const [one] = (await running).cases;
  assert.equal(one.results[0].failures[0].type, 'timeout');
  if (existsSync(pids)) await assertGone(pids); // a very busy machine may not have started it in time
});

test('a background child that keeps the output open does not block the run', async (t) => {
  const cwd = folder(t, { 'leave.js': parent('inherit', 'process.exit(0);') });
  const pids = path.join(cwd, 'pids.json');
  const result = await runCases(cases({ prompt: 'x', assert: { contains: 'answer' } }), { cmd: `${node} leave.js`, cwd });
  const [one] = result.cases;
  assert.equal(one.passed, 1);
  assert.ok(one.ms < 30_000);
  if (process.platform !== 'win32') { await assertGone(pids); return; }
  // Windows cannot tell whose child it was, so it must at least be reported. The test cleans up after itself.
  process.kill(JSON.parse(readFileSync(pids, 'utf8'))[1]);
  await assertGone(pids);
  assert.equal(one.results[0].leftBehind, true);
  assert.match(formatText(result), /in 1 runs the command exited but left a background process/);
});

const cli = (cwd, ...args) => new Promise((resolve) => {
  execFile(process.execPath, [CLI, ...args], { cwd }, (error, stdout, stderr) => resolve({ status: error ? error.code : 0, stdout, stderr }));
});

test('CLI: exit codes, saved results and baseline', async (t) => {
  const cwd = folder(t, { 'say.js': 'console.log(process.argv[2])', 'cases.json': '[{"id":"q","prompt":"x","assert":{"contains":"yes"}}]' });
  const good = await cli(cwd, 'cases.json', '--cmd', `${node} say.js yes`, '--out', 'base.json');
  assert.equal(good.status, 0, good.stderr);
  assert.match(good.stdout, /1 of 1 cases passed/);
  const bad = await cli(cwd, 'cases.json', '--cmd', `${node} say.js no`, '--baseline', 'base.json');
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /Regressions:\n {2}q: 1\/1 -> 0\/1/);
  await cli(cwd, 'cases.json', '--cmd', `${node} say.js no`, '--out', 'bad.json');
  assert.equal((await cli(cwd, 'cases.json', '--cmd', `${node} say.js no`, '--baseline', 'bad.json', '--only-regressions')).status, 0, 'was already failing');
  const json = JSON.parse((await cli(cwd, 'cases.json', '--cmd', `${node} say.js no`, '--baseline', 'base.json', '--json')).stdout);
  assert.equal(json.comparison.regressions[0].id, 'q');
});

test('CLI: usage errors exit with 2 before anything runs', async (t) => {
  const cwd = folder(t, { 'ok.json': '[{"prompt":"x","assert":{"contains":"yes"}}]', 'bad.json': '{' });
  const cmd = ['--cmd', `${node} -e "require('fs').writeFileSync('ran','')"`];
  for (const args of [[], ['ok.json'], ['missing.json', ...cmd], ['bad.json', ...cmd], ['ok.json', ...cmd, '--runs', '0'], ['ok.json', ...cmd, '--min-pass', '50'], ['ok.json', ...cmd, '--baseline', 'ok.json'], ['ok.json', ...cmd, '--filter', 'zzz'], ['ok.json', ...cmd, '--nope'], ['ok.json', '--cmd', 'node', 'my.js']]) {
    const r = await cli(cwd, ...args);
    assert.equal(r.status, 2, args.join(' '));
    assert.match(r.stderr, /^minieval: /);
    assert.doesNotMatch(r.stderr, /\n\s+at /);
  }
  assert.equal(existsSync(path.join(cwd, 'ran')), false);
  assert.equal((await cli(cwd, '--help')).status, 0);
});
});

// Not inside the group: it stops every command of this process, those of the other tests included.
test('stopAll ends a run that is in progress', async (t) => {
  const cwd = folder(t, { 'hang.js': parent('ignore', 'setInterval(() => {}, 1000);') });
  const pids = path.join(cwd, 'pids.json');
  const running = runCases(cases({ prompt: 'x', assert: { contains: 'x' } }), { cmd: `${node} hang.js`, cwd });
  while (!existsSync(pids) || !readFileSync(pids, 'utf8')) await new Promise((r) => { setTimeout(r, 50); });
  stopAll();
  await assertGone(pids);
  await running;
});
