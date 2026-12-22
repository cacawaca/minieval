/** The checks a case can ask for. Each has `valid(assert)` for the cases file and `run(assert, output)`, returning null or a reason. */
import { isDeepStrictEqual } from 'node:util';

const isText = (v) => typeof v === 'string' && v !== '';
const isTextOrList = (v) => isText(v) || (Array.isArray(v) && v.length > 0 && v.every(isText));
const list = (v) => (Array.isArray(v) ? v : [v]);
export const shorten = (text, max = 80) => {
  const line = String(text).replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max)}...` : line;
};
const quote = (v) => JSON.stringify(typeof v === 'string' ? shorten(v) : v);
const fold = (text, assert) => (assert.ignoreCase ? text.toLowerCase() : text);

function parseJson(output) {
  try { return { value: JSON.parse(output) }; } catch (e) { return { problem: `the output is not JSON (${shorten(e.message, 60)})` }; }
}

/** Splits `$.items[0]["odd key"]` into ['items', 0, 'odd key']; null when it is not such a path. */
export function parsePath(path) {
  if (typeof path !== 'string' || !path.startsWith('$')) return null;
  const step = /\.([^.[\]\s"']+)|\[(-?\d+)\]|\[("(?:[^"\\]|\\.)*")\]|\['([^']*)'\]/y;
  const keys = [];
  step.lastIndex = 1;
  while (step.lastIndex < path.length) {
    const m = step.exec(path);
    if (!m) return null;
    keys.push(m[1] ?? (m[2] !== undefined ? Number(m[2]) : m[3] !== undefined ? JSON.parse(m[3]) : m[4]));
  }
  return keys;
}

function lookUp(value, keys) {
  let at = value;
  for (const key of keys) {
    const real = Array.isArray(at) && typeof key === 'number' && key < 0 ? at.length + key : key;
    if (at === null || typeof at !== 'object' || !Object.hasOwn(at, real)) return { found: false };
    at = at[real];
  }
  return { found: true, value: at };
}

export const ASSERTS = {
  contains: {
    options: ['ignoreCase'], valid: isTextOrList, needs: 'a text or a list of texts',
    run: (a, out) => { const miss = list(a.contains).find((t) => !fold(out, a).includes(fold(t, a))); return miss === undefined ? null : `no ${quote(miss)} in the output`; },
  },
  'not-contains': {
    options: ['ignoreCase'], valid: isTextOrList, needs: 'a text or a list of texts',
    run: (a, out) => { const hit = list(a['not-contains']).find((t) => fold(out, a).includes(fold(t, a))); return hit === undefined ? null : `the output contains ${quote(hit)}`; },
  },
  regex: {
    options: ['flags'], valid: isText, needs: 'a regular expression',
    run: (a, out) => (new RegExp(a.regex, a.flags).test(out) ? null : `no match for /${a.regex}/${a.flags ?? ''}`),
  },
  'json-path': {
    options: ['equals'], valid: (v) => parsePath(v) !== null, needs: 'a path like $.items[0].name',
    run: (a, out) => {
      const { value, problem } = parseJson(out);
      if (problem) return problem;
      const { found, value: actual } = lookUp(value, parsePath(a['json-path']));
      if (!found) return `there is no ${a['json-path']}`;
      if (!Object.hasOwn(a, 'equals') || isDeepStrictEqual(actual, a.equals)) return null;
      return `${a['json-path']} is ${shorten(JSON.stringify(actual))}, expected ${shorten(JSON.stringify(a.equals))}`;
    },
  },
  equals: {
    options: [], valid: (v) => typeof v === 'string', needs: 'a text',
    run: (a, out) => (out.trim() === a.equals.trim() ? null : `expected ${quote(a.equals)}, got ${quote(out)}`),
  },
  'json-valid': { options: [], valid: (v) => v === true, needs: 'the value true', run: (a, out) => parseJson(out).problem ?? null },
  'max-length': {
    options: [], valid: (v) => Number.isInteger(v) && v >= 0, needs: 'a whole number of characters',
    run: (a, out) => { const n = [...out.trim()].length; return n <= a['max-length'] ? null : `${n} characters, the limit is ${a['max-length']}`; },
  },
  command: { options: [], valid: isText, needs: 'a shell command', run: null }, // runs outside, see run.js
};

/** Name of the check in an assert object; throws an Error that explains a mistake. */
export function assertType(assert) {
  const known = Object.keys(ASSERTS);
  if (assert === null || typeof assert !== 'object' || Array.isArray(assert)) throw new Error(`an assert must be an object like {"contains": "text"}, got ${JSON.stringify(assert)}`);
  // json-path comes before equals in ASSERTS: {"json-path": ..., "equals": ...} is one check.
  const type = known.find((k) => Object.hasOwn(assert, k));
  if (!type) throw new Error(`unknown assert ${JSON.stringify(assert)} (known: ${known.join(', ')})`);
  const extra = Object.keys(assert).find((k) => k !== type && !ASSERTS[type].options.includes(k));
  if (extra) throw new Error(`"${extra}" does not go together with "${type}"; write two asserts`);
  if (!ASSERTS[type].valid(assert[type])) throw new Error(`"${type}" needs ${ASSERTS[type].needs}`);
  if (type === 'regex') new RegExp(assert.regex, assert.flags); // throws on a bad pattern
  if (type === 'regex' && /[gy]/.test(assert.flags ?? '')) throw new Error('the flags g and y have no use here');
  return type;
}
