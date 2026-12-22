/** Text and Markdown output. */
import { shorten } from './asserts.js';

const percent = (x) => `${Math.round(x * 100)}%`;
const interval = (c) => `${percent(c.low)}-${percent(c.high)}`;
const verdict = (c) => `${c.ok ? 'pass' : 'FAIL'}${c.flaky ? ', flaky' : ''}`;

/** Failure reasons of a case, the same ones counted together, most frequent first. */
function reasons(one) {
  const counts = new Map();
  for (const f of one.results.flatMap((r) => r.failures)) {
    const key = `${f.type}: ${f.reason}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

function summaryLine(result) {
  const ok = result.cases.filter((c) => c.ok).length;
  const runs = result.cases.reduce((n, c) => n + c.runs, 0);
  const threshold = result.minPass < 1 ? ` (a case passes at ${percent(result.minPass)})` : '';
  return `${ok} of ${result.cases.length} cases passed${threshold}, ${runs} runs in ${(result.ms / 1000).toFixed(1)} s`;
}

export function formatText(result, diff, { maxReasons = 3 } = {}) {
  const width = Math.min(40, Math.max(4, ...result.cases.map((c) => [...c.id].length)));
  const out = [`${'case'.padEnd(width)}  passed  rate  95% interval  result`];
  for (const c of result.cases) {
    out.push(`${c.id.padEnd(width)}  ${`${c.passed}/${c.runs}`.padStart(6)}  ${percent(c.rate).padStart(4)}  ${interval(c).padEnd(12)}  ${verdict(c)}`);
    const list = reasons(c);
    for (const [reason, n] of list.slice(0, maxReasons)) out.push(`    ${n}x ${reason}`);
    if (list.length > maxReasons) out.push(`    and ${list.length - maxReasons} other reasons`);
    const example = c.results.find((r) => !r.pass && r.output.trim());
    if (example) out.push(`    for example: ${shorten(example.output, 100)}`);
  }
  out.push('', summaryLine(result));
  const left = result.cases.flatMap((c) => c.results).filter((r) => r.leftBehind).length;
  if (left) out.push(`Note: in ${left} runs the command exited but left a background process running. minieval did not stop it.`);
  if (diff) out.push('', ...diffLines(diff));
  return out.join('\n');
}

const chance = (e) => (e.sure ? '' : ` (may be chance, p=${e.p.toFixed(2)}; use more runs)`);

function diffLines(diff) {
  const out = [];
  const section = (title, entries) => {
    if (entries.length) out.push(`${title}:`, ...entries.map((e) => `  ${e.id}: ${e.before} -> ${e.after}${chance(e)}`));
  };
  section('Regressions', diff.regressions);
  section('Improvements', diff.improvements);
  section('Moved, but not enough to tell', diff.unclear);
  if (diff.changed.length) out.push(`Not compared, the case itself was edited: ${diff.changed.join(', ')}`);
  if (diff.added.length) out.push(`New: ${diff.added.join(', ')}`);
  if (diff.removed.length) out.push(`Gone: ${diff.removed.join(', ')}`);
  if (diff.same) out.push(`Unchanged: ${diff.same}`);
  return out;
}

const cell = (text) => String(text).replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/</g, '&lt;').replace(/\r?\n/g, ' ');

export function formatMarkdown(result, diff) {
  const out = ['# minieval report', '', summaryLine(result), '', '| Case | Passed | Rate | 95% interval | Result | Why |', '| :- | -: | -: | :- | :- | :- |'];
  for (const c of result.cases) {
    const why = reasons(c).slice(0, 3).map(([reason, n]) => `${n}x ${cell(reason)}`).join('<br>');
    out.push(`| ${cell(c.id)} | ${c.passed}/${c.runs} | ${percent(c.rate)} | ${interval(c)} | ${verdict(c)} | ${why} |`);
  }
  if (diff) {
    const rows = [['regression', diff.regressions], ['improvement', diff.improvements], ['unclear', diff.unclear]]
      .flatMap(([kind, entries]) => entries.map((e) => `| ${cell(e.id)} | ${e.before} | ${e.after} | ${kind}${cell(chance(e))} |`));
    out.push('', '## Compared with the baseline', '');
    if (rows.length) out.push('| Case | Before | After | |', '| :- | -: | -: | :- |', ...rows);
    else out.push('No case changed its pass rate.');
    for (const [title, ids] of [['Edited, not compared', diff.changed], ['New', diff.added], ['Gone', diff.removed]]) if (ids.length) out.push('', `${title}: ${ids.map(cell).join(', ')}`);
  }
  return `${out.join('\n')}\n`;
}
