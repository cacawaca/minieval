/** Reading and checking the cases file. */
import { createHash } from 'node:crypto';
import { assertType } from './asserts.js';

export class CasesError extends Error {}
const CASE_KEYS = ['id', 'prompt', 'assert', 'runs'];

/** Accepts a JSON array, {"cases": [...]}, or JSONL with one case per line. */
export function parseCases(text) {
  const source = text.replace(/^\uFEFF/, '');
  let list;
  try {
    const value = JSON.parse(source);
    // A JSONL file with a single line is also valid JSON.
    list = Array.isArray(value) ? value : value?.cases ?? [value];
  } catch (whole) {
    const lines = source.split(/\r?\n/).map((line, i) => [line.trim(), i + 1]).filter(([line]) => line);
    if (lines.length < 2 || !lines[0][0].endsWith('}')) throw new CasesError(`not valid JSON: ${whole.message}`);
    list = lines.map(([line, n]) => { try { return JSON.parse(line); } catch (e) { throw new CasesError(`line ${n}: not valid JSON: ${e.message}`); } });
  }
  if (!Array.isArray(list) || !list.length) throw new CasesError('there are no cases');
  const seen = new Set();
  return list.map((raw, i) => {
    const one = checkCase(raw, i);
    if (seen.has(one.id)) throw new CasesError(`two cases have the id "${one.id}"`);
    seen.add(one.id);
    return one;
  });
}

function checkCase(raw, i) {
  const fail = (message) => { throw new CasesError(`case ${i + 1}${raw?.id ? ` (${raw.id})` : ''}: ${message}`); };
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) fail('must be an object');
  const extra = Object.keys(raw).find((k) => !CASE_KEYS.includes(k));
  if (extra) fail(`unknown key "${extra}" (known: ${CASE_KEYS.join(', ')})`);
  if (raw.id !== undefined && (typeof raw.id !== 'string' || !raw.id)) fail('"id" must be a text');
  if (raw.prompt === undefined) fail('needs a "prompt"');
  if (raw.runs !== undefined && !(Number.isInteger(raw.runs) && raw.runs > 0)) fail('"runs" must be a whole number > 0');
  const asserts = Array.isArray(raw.assert) ? raw.assert : raw.assert === undefined ? [] : [raw.assert];
  if (!asserts.length) fail('needs at least one "assert", otherwise it could never fail');
  for (const a of asserts) { try { assertType(a); } catch (e) { fail(e.message); } }
  return {
    id: raw.id ?? `case ${i + 1}`,
    // Anything but text (a list of chat messages, say) reaches the command as JSON.
    prompt: typeof raw.prompt === 'string' ? raw.prompt : JSON.stringify(raw.prompt),
    asserts,
    runs: raw.runs,
    hash: createHash('sha256').update(JSON.stringify([raw.prompt, asserts])).digest('hex').slice(0, 12),
  };
}
