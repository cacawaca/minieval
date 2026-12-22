#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { baselineProblem, CasesError, compare, formatMarkdown, formatText, parseCases, runCases, stopAll } from '../src/index.js';

const USAGE = `minieval - run prompts against any command and check the answers

Usage:
  minieval cases.json --cmd "node my-model.js" [options]

The command gets the prompt on stdin and prints the answer. The file is JSON or JSONL:
  [{ "id": "capital", "prompt": "Capital of France?", "assert": [{ "contains": "Paris" }] }]

Asserts:
  {"contains": "text"}  {"not-contains": ["a", "b"]}    add "ignoreCase": true if needed
  {"regex": "^\\\\d+$", "flags": "i"}  {"equals": "yes"}  {"max-length": 200}
  {"json-valid": true}  {"json-path": "$.items[0].id", "equals": 7}
  {"command": "node check.js"}                         answer on stdin, exit code 0 = fine

Options:
  --runs <n>          runs per case, to see flaky answers (default 1; "runs" in a case wins)
  --min-pass <share>  a case passes when this share of its runs passes, 0-1 (default 1)
  --concurrency <n>   commands running at the same time (default 4)
  --timeout <ms>      limit for one run (default 60000)
  --filter <text>     only cases whose id contains the text
  --out <file>        save the results as JSON, for --baseline later
  --baseline <file>   compare with saved results
  --only-regressions  with --baseline: exit 1 only when something got worse
  --md | --json       print Markdown or JSON instead of the table
  --version, --help

Exit codes: 0 all cases passed, 1 some failed, 2 bad usage or a bad file.
`;

class UsageError extends Error {}

function read(file) {
  try { return readFileSync(file, 'utf8'); } catch (e) { throw new CasesError(e.code === 'ENOENT' ? 'file not found' : e.message); }
}

function inFile(file, action) {
  try { return action(); } catch (e) { if (e instanceof CasesError) e.message = `${file}: ${e.message}`; throw e; }
}

function number(values, name, { min, max = Infinity, whole = true }) {
  if (values[name] === undefined) return undefined;
  const n = Number(values[name]);
  if (values[name].trim() === '' || !(n >= min && n <= max) || (whole && !Number.isInteger(n))) throw new UsageError(`--${name} must be a ${whole ? 'whole ' : ''}number ${max === Infinity ? `>= ${min}` : `from ${min} to ${max}`}`);
  return n;
}

async function main() {
  let values, positionals;
  try {
    ({ values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        cmd: { type: 'string' }, runs: { type: 'string' }, 'min-pass': { type: 'string' }, concurrency: { type: 'string' }, timeout: { type: 'string' },
        filter: { type: 'string' }, out: { type: 'string' }, baseline: { type: 'string' }, 'only-regressions': { type: 'boolean' },
        md: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
      },
    }));
  } catch (e) { throw new UsageError(e.message); }

  if (values.help) { process.stdout.write(USAGE); return 0; }
  if (values.version) { console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version); return 0; }
  const [file, ...extra] = positionals;
  if (!file) throw new UsageError('a cases file is needed');
  if (extra.length) throw new UsageError(`unexpected argument "${extra[0]}"; put the command in quotes: --cmd "node my.js"`);
  if (!values.cmd?.trim()) throw new UsageError('--cmd is needed: the command that answers a prompt');
  if (values.md && values.json) throw new UsageError('--md and --json exclude each other');
  if (values['only-regressions'] && !values.baseline) throw new UsageError('--only-regressions needs --baseline');
  const options = {
    cmd: values.cmd, runs: number(values, 'runs', { min: 1 }), concurrency: number(values, 'concurrency', { min: 1 }),
    timeout: number(values, 'timeout', { min: 1 }), minPass: number(values, 'min-pass', { min: 0, max: 1, whole: false }),
  };

  let cases = inFile(file, () => parseCases(read(file)));
  if (values.filter !== undefined) cases = cases.filter((c) => c.id.includes(values.filter));
  if (!cases.length) throw new CasesError(`${file}: no case id contains "${values.filter}"`);
  // Read before the run: finding out about a bad file after a long run would be a waste.
  const baseline = values.baseline === undefined ? null : inFile(values.baseline, () => readBaseline(values.baseline));

  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.once(signal, () => { stopAll(); process.exit(code); });
  process.once('exit', stopAll);
  if (process.stderr.isTTY) options.onRun = ({ done, total }) => process.stderr.write(`\r${done}/${total}${done === total ? '\r\x1b[K' : ''}`);

  const result = await runCases(cases, options);
  if (values.out) {
    try { writeFileSync(values.out, `${JSON.stringify(result, null, 2)}\n`); } catch (e) { console.error(`minieval: cannot write ${values.out}: ${e.message}`); }
  }
  const diff = baseline && compare(values.filter === undefined ? baseline : { ...baseline, cases: baseline.cases.filter((c) => c.id.includes(values.filter)) }, result);
  if (values.json) console.log(JSON.stringify(diff ? { ...result, comparison: diff } : result, null, 2));
  else if (values.md) process.stdout.write(formatMarkdown(result, diff));
  else console.log(formatText(result, diff));
  if (values['only-regressions']) return diff.regressions.length ? 1 : 0;
  return result.cases.every((c) => c.ok) ? 0 : 1;
}

function readBaseline(file) {
  let value;
  try { value = JSON.parse(read(file).replace(/^\uFEFF/, '')); } catch (e) { if (e instanceof CasesError) throw e; throw new CasesError(`not valid JSON: ${e.message}`); }
  const problem = baselineProblem(value);
  if (problem) throw new CasesError(problem);
  return value;
}

try { process.exitCode = await main(); } catch (e) {
  if (!(e instanceof UsageError || e instanceof CasesError)) throw e;
  process.stderr.write(`minieval: ${e.message}\n${e instanceof UsageError ? `\n${USAGE}` : ''}`);
  process.exitCode = 2;
}
