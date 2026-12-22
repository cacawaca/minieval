/** The two pieces of statistics minieval needs. */

const Z95 = 1.959963984540054;

/** Wilson score interval (95 %) for `passed` out of `runs`. Unlike "p +- error" it stays sensible at 0 %, 100 % and few runs. */
export function wilson(passed, runs, z = Z95) {
  if (!runs) return [0, 1];
  const p = passed / runs;
  const z2 = z * z;
  const centre = p + z2 / (2 * runs);
  const margin = z * Math.sqrt((p * (1 - p)) / runs + z2 / (4 * runs * runs));
  const bound = (x) => Math.min(1, Math.max(0, x / (1 + z2 / runs)));
  return [passed === 0 ? 0 : bound(centre - margin), passed === runs ? 1 : bound(centre + margin)];
}

const logFactorials = [0];
function logFactorial(n) {
  for (let i = logFactorials.length; i <= n; i++) logFactorials[i] = logFactorials[i - 1] + Math.log(i);
  return logFactorials[n];
}
const logChoose = (n, k) => logFactorial(n) - logFactorial(k) - logFactorial(n - k);

/** Fisher's exact test, two-sided: how likely is a difference at least this large if nothing changed? */
export function fisher(passedA, runsA, passedB, runsB) {
  const passed = passedA + passedB;
  const total = runsA + runsB;
  const p = (k) => Math.exp(logChoose(runsA, k) + logChoose(runsB, passed - k) - logChoose(total, passed));
  const observed = p(passedA) * (1 + 1e-9);
  let sum = 0;
  for (let k = Math.max(0, passed - runsB); k <= Math.min(runsA, passed); k++) if (p(k) <= observed) sum += p(k);
  return Math.min(1, sum);
}
