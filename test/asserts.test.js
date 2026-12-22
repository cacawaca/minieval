import test from 'node:test';
import assert from 'node:assert/strict';
import { ASSERTS, assertType, parsePath } from '../src/asserts.js';
import { CasesError, parseCases } from '../src/index.js';

const passes = (check, output) => ASSERTS[assertType(check)].run(check, output) === null;

test('contains and not-contains', () => {
  assert.ok(passes({ contains: ['Paris', 'France'] }, 'Paris is in France'));
  assert.ok(!passes({ contains: ['Paris', 'Spain'] }, 'Paris is in France'));
  assert.ok(!passes({ contains: 'paris' }, 'Paris'));
  assert.ok(passes({ contains: 'ПАРИЖ', ignoreCase: true }, 'город Париж'));
  assert.ok(passes({ 'not-contains': ['sorry', 'cannot'] }, 'Sure.'));
  assert.ok(!passes({ 'not-contains': ['sorry', 'cannot'] }, 'I cannot.'));
});

test('regex, equals, max-length', () => {
  assert.ok(passes({ regex: '^\\d+$', flags: 'm' }, 'answer:\n42\n'));
  assert.ok(!passes({ regex: '^\\d+$' }, 'answer:\n42\n'));
  assert.ok(passes({ equals: 'yes' }, 'yes\n'), 'the final newline does not count');
  assert.ok(!passes({ equals: 'yes' }, 'yes.'));
  assert.ok(passes({ 'max-length': 2 }, '👋👋\n'), 'characters, not UTF-16 units');
  assert.ok(!passes({ 'max-length': 2 }, 'abc'));
});

test('json-valid accepts only plain JSON', () => {
  assert.ok(passes({ 'json-valid': true }, ' {"a": 1}\n'));
  assert.ok(!passes({ 'json-valid': true }, '```json\n{"a": 1}\n```'));
  assert.ok(!passes({ 'json-valid': true }, '{"a": 1,}'));
});

test('json-path compares values, not text', () => {
  const out = '{"items":[{"id":7,"tags":{"b":2,"a":1}},{"id":null}],"odd key":"x"}';
  assert.ok(passes({ 'json-path': '$.items[0].id', equals: 7 }, out));
  assert.ok(!passes({ 'json-path': '$.items[0].id', equals: '7' }, out));
  assert.ok(passes({ 'json-path': '$.items[0].tags', equals: { a: 1, b: 2 } }, out), 'key order does not matter');
  assert.ok(passes({ 'json-path': '$.items[-1].id', equals: null }, out));
  assert.ok(passes({ 'json-path': '$["odd key"]' }, out), 'without "equals" it only has to exist');
  assert.ok(!passes({ 'json-path': '$.items[5].id' }, out));
  assert.ok(!passes({ 'json-path': '$.toString' }, out), 'inherited properties do not count');
  assert.ok(!passes({ 'json-path': '$.a', equals: 1 }, 'not json'));
  assert.deepEqual(parsePath("$.a['b c'][2]"), ['a', 'b c', 2]);
  for (const bad of ['a.b', '$.', '$[x]', '$..a', '$.a b']) assert.equal(parsePath(bad), null, bad);
});

test('mistakes in an assert are explained', () => {
  const bad = (check, message) => assert.throws(() => assertType(check), message);
  bad({ containz: 'x' }, /unknown assert/);
  bad({ contains: '' }, /needs a text/);
  bad({ contains: 'x', regex: 'y' }, /write two asserts/);
  bad({ regex: '(' }, /regular expression/i);
  bad({ regex: 'a', flags: 'g' }, /g and y/);
  bad({ 'json-valid': false }, /needs the value true/);
  bad({ 'json-path': 'a.b' }, /needs a path/);
  bad('Paris', /must be an object/);
});

test('cases: array, {"cases"}, JSONL, BOM and CRLF', () => {
  const one = '{"prompt":"a","assert":{"contains":"x"}}';
  const two = '{"id":"b","prompt":[{"role":"user","content":"hi"}],"assert":[{"contains":"x"}],"runs":3}';
  for (const text of [`[${one},${two}]`, `{"cases":[${one},${two}]}`, `\uFEFF${one}\r\n\r\n${two}\r\n`]) {
    const cases = parseCases(text);
    assert.deepEqual(cases.map((c) => c.id), ['case 1', 'b']);
    assert.equal(cases[1].prompt, '[{"role":"user","content":"hi"}]');
    assert.equal(cases[1].runs, 3);
  }
  assert.equal(parseCases(one).length, 1, 'JSONL with one line');
});

test('cases: errors name the place', () => {
  const bad = (text, message) => assert.throws(() => parseCases(text), (e) => e instanceof CasesError && message.test(e.message));
  bad('[', /not valid JSON/);
  bad('{"prompt":"a","assert":{"contains":"x"}}\n{oops}', /^line 2/);
  bad('[]', /no cases/);
  bad('[{"prompt":"a"}]', /case 1: needs at least one "assert"/);
  bad('[{"id":"q","assert":{"contains":"x"}}]', /case 1 \(q\): needs a "prompt"/);
  bad('[{"prompt":"a","asserts":[]}]', /unknown key "asserts"/);
  bad('[{"id":"a","prompt":"1","assert":{"contains":"x"}},{"id":"a","prompt":"2","assert":{"contains":"x"}}]', /two cases/);
});
