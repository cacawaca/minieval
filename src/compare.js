/** Compares a run with an earlier one. */
import { fisher } from './stats.js';

const SURE = 0.05;

/**
 * regressions / improvements: the verdict flipped, or the pass rate moved more than chance explains.
 * unclear: the rate moved, but that can easily be chance.
 */
export function compare(baseline, current) {
  const before = new Map(baseline.cases.map((c) => [c.id, c]));
  const diff = { regressions: [], improvements: [], unclear: [], same: 0, changed: [], added: [], removed: [] };
  for (const now of current.cases) {
    const old = before.get(now.id);
    before.delete(now.id);
    if (!old) { diff.added.push(now.id); continue; }
    if (old.hash !== now.hash) { diff.changed.push(now.id); continue; }
    if (old.rate === now.rate) { diff.same++; continue; }
    const p = fisher(old.passed, old.runs, now.passed, now.runs);
    const entry = { id: now.id, before: `${old.passed}/${old.runs}`, after: `${now.passed}/${now.runs}`, p, sure: p < SURE };
    // Judge both by today's threshold, whatever it was when the baseline was made.
    const flipped = (old.rate >= current.minPass) !== now.ok;
    if (!flipped && !entry.sure) diff.unclear.push(entry);
    else (now.rate < old.rate ? diff.regressions : diff.improvements).push(entry);
  }
  diff.removed.push(...before.keys());
  return diff;
}

/** Returns a message when the value is not a results file of minieval, otherwise null. */
export function baselineProblem(value) {
  if (value?.tool !== 'minieval' || !Array.isArray(value.cases)) return 'not a results file; make one with --out';
  const bad = value.cases.find((c) => typeof c?.id !== 'string' || !Number.isInteger(c.passed) || !Number.isInteger(c.runs) || c.runs < 1 || c.passed > c.runs);
  return bad ? 'the results in it are damaged' : null;
}
