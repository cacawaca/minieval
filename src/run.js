/** Runs every case the wanted number of times and checks the outputs. */
import { ASSERTS, assertType, shorten } from './asserts.js';
import { runShell } from './process.js';
import { wilson } from './stats.js';

const KEEP_OUTPUT = 4000;

/**
 * @param {object[]} cases  from parseCases()
 * @param {{cmd: string, runs?: number, concurrency?: number, timeout?: number, minPass?: number, onRun?: Function}} options
 */
export async function runCases(cases, { cmd, runs = 1, concurrency = 4, timeout = 60_000, minPass = 1, cwd, onRun } = {}) {
  const began = performance.now();
  const results = cases.map((c) => Array(c.runs ?? runs));
  // Round by round, so that a slow or rate-limited minute does not hit all runs of one case.
  const queue = [];
  for (let run = 0; run < Math.max(...results.map((r) => r.length)); run++) cases.forEach((c, i) => { if (run < results[i].length) queue.push([i, run]); });
  const total = queue.length;
  let done = 0;

  const worker = async () => {
    for (let job; (job = queue.shift());) {
      const [i, run] = job;
      results[i][run] = await runOnce(cases[i], run + 1, { cmd, timeout, cwd });
      onRun?.({ done: ++done, total, id: cases[i].id, result: results[i][run] });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, total) }, worker));

  return {
    tool: 'minieval',
    date: new Date().toISOString(),
    cmd,
    minPass,
    ms: Math.round(performance.now() - began),
    cases: cases.map((c, i) => summarize(c, results[i], minPass)),
  };
}

function summarize(one, runs, minPass) {
  const passed = runs.filter((r) => r.pass).length;
  const [low, high] = wilson(passed, runs.length);
  return {
    id: one.id, hash: one.hash, passed, runs: runs.length, rate: passed / runs.length, low, high,
    ok: passed / runs.length >= minPass,
    flaky: passed > 0 && passed < runs.length,
    ms: Math.round(runs.reduce((n, r) => n + r.ms, 0) / runs.length),
    results: runs,
  };
}

async function runOnce(one, run, { cmd, timeout, cwd }) {
  const env = { MINIEVAL_ID: one.id, MINIEVAL_RUN: String(run) };
  const { code, stdout, stderr, ms, timedOut, tooLong, notUtf8, leftBehind } = await runShell(cmd, { input: one.prompt, timeout, env, cwd });
  const failures = [];
  // A command that failed says nothing about the prompt, so the asserts are not even tried.
  if (timedOut) failures.push({ type: 'timeout', reason: `no answer within ${timeout} ms` });
  else if (tooLong) failures.push({ type: 'command-error', reason: 'more than 10 MB of output' });
  else if (code !== 0) failures.push({ type: 'command-error', reason: `the command exited with code ${code}${stderr.trim() ? `: ${lastLine(stderr)}` : ''}` });
  else if (notUtf8) failures.push({ type: 'command-error', reason: 'the output is not valid UTF-8' });
  else {
    for (const assert of one.asserts) {
      const type = assertType(assert);
      const reason = type === 'command' ? await customCheck(assert.command, stdout, { timeout, env, cwd }) : ASSERTS[type].run(assert, stdout);
      // Broken JSON would otherwise be reported once for every JSON check.
      if (reason !== null && !failures.some((f) => f.reason === reason)) failures.push({ type, reason });
    }
  }
  return { pass: !failures.length, ms, failures, ...(leftBehind ? { leftBehind } : {}), output: stdout.length > KEEP_OUTPUT ? `${stdout.slice(0, KEEP_OUTPUT)}\n... (cut)` : stdout };
}

/** The output goes to stdin; exit code 0 means it is fine. */
async function customCheck(command, output, options) {
  const { code, stdout, stderr, timedOut } = await runShell(command, { ...options, input: output });
  if (timedOut) return `"${shorten(command, 40)}" did not finish within ${options.timeout} ms`;
  if (code === 0) return null;
  return `"${shorten(command, 40)}" exited with code ${code}${(stdout + stderr).trim() ? `: ${lastLine(stdout.trim() ? stdout : stderr)}` : ''}`;
}

/** Error text usually ends with the useful line, except for Node, which prints its version after the error. */
function lastLine(text) {
  const lines = text.trim().split('\n').map((l) => l.trim()).filter((l) => l && !/^(at |Node\.js v|\^|\}$)/.test(l));
  if (lines.join(' ').length <= 160) return lines.join(' ') || shorten(text, 120);
  return shorten(lines.findLast((l) => /error|exception/i.test(l)) ?? lines.at(-1) ?? text, 120);
}
