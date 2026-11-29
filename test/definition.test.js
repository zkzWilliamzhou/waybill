import test from 'node:test';
import assert from 'node:assert/strict';
import { defineMessage, validateDefinition } from '../src/definition.js';

test('defineMessage returns a frozen definition with identity codecs by default', () => {
  const def = defineMessage({ type: 'user.created', version: 1 });

  assert.equal(def.type, 'user.created');
  assert.equal(def.version, 1);
  assert.equal(def.migrate, null);
  assert.equal(typeof def.encode, 'function');
  assert.equal(typeof def.decode, 'function');

  const payload = { nested: [1, 2] };
  assert.equal(def.encode(payload), payload);
  assert.equal(def.decode(payload), payload);
  assert.ok(Object.isFrozen(def));
});

test('defineMessage accepts valid type spellings', () => {
  const types = [
    'a', 'A', 'foo', 'foo.bar', 'foo-bar', 'foo_bar',
    'v2.event.created', 'Type9', 'a1.b2-c3_d4',
  ];
  for (const type of types) {
    assert.equal(defineMessage({ type, version: 1 }).type, type);
  }
});

test('defineMessage preserves supplied functions', () => {
  const encode = (value) => ({ value });
  const decode = (encoded) => encoded.value;
  const migrate = (payload) => payload;
  const def = defineMessage({ type: 't', version: 2, encode, decode, migrate });

  assert.equal(def.encode, encode);
  assert.equal(def.decode, decode);
  assert.equal(def.migrate, migrate);
  assert.deepEqual(def.encode(7), { value: 7 });
  assert.equal(def.decode({ value: 7 }), 7);
});

test('defineMessage accepts an explicit null migrate', () => {
  assert.equal(defineMessage({ type: 't', version: 1, migrate: null }).migrate, null);
});

test('defineMessage rejects invalid types', () => {
  const invalid = ['', '1abc', 'has space', 'a/b', 'a@b', '-lead', '.lead', null, undefined, 1, {}, []];
  for (const type of invalid) {
    assert.throws(
      () => defineMessage({ type, version: 1 }),
      (err) => {
        assert.equal(err.name, 'TypeError');
        assert.match(err.message, /^defineMessage: type must be a non-empty string/);
        return true;
      },
      `type ${String(type)} should be rejected`,
    );
  }
});

test('defineMessage rejects invalid versions', () => {
  const invalid = [0, -1, 1.5, '1', null, undefined, NaN, Infinity];
  for (const version of invalid) {
    assert.throws(
      () => defineMessage({ type: 't', version }),
      (err) => {
        assert.equal(err.name, 'TypeError');
        assert.match(err.message, /version must be a positive integer/);
        return true;
      },
      `version ${String(version)} should be rejected`,
    );
  }
});

test('defineMessage rejects non-function codecs and invalid migrate values', () => {
  assert.throws(
    () => defineMessage({ type: 't', version: 1, encode: 'identity' }),
    { name: 'TypeError', message: /encode must be a function/ },
  );
  assert.throws(
    () => defineMessage({ type: 't', version: 1, decode: 5 }),
    { name: 'TypeError', message: /decode must be a function/ },
  );
  assert.throws(
    () => defineMessage({ type: 't', version: 1, migrate: 'identity' }),
    { name: 'TypeError', message: /migrate must be a function or null/ },
  );
  assert.throws(
    () => defineMessage({ type: 't', version: 1, migrate: {} }),
    { name: 'TypeError', message: /migrate must be a function or null/ },
  );
});

test('a frozen definition cannot be mutated', () => {
  const def = defineMessage({ type: 't', version: 1 });
  assert.throws(() => { def.type = 'other'; }, TypeError);
  assert.throws(() => { def.version = 2; }, TypeError);
  assert.throws(() => { def.encode = null; }, TypeError);
  assert.throws(() => { delete def.decode; }, TypeError);
  assert.equal(def.type, 't');
});

test('validateDefinition returns no errors for valid definitions', () => {
  assert.deepEqual(validateDefinition({ type: 't', version: 1 }), []);
  assert.deepEqual(validateDefinition(defineMessage({ type: 't', version: 2, migrate: () => {} })), []);
});

test('validateDefinition reports every error without throwing', () => {
  assert.deepEqual(validateDefinition(null), ['definition must be a non-null object']);
  assert.deepEqual(validateDefinition([]), ['definition must be a non-null object']);
  assert.deepEqual(validateDefinition(42), ['definition must be a non-null object']);

  assert.deepEqual(
    validateDefinition({ type: '', version: 0, encode: 1, decode: 2, migrate: 3 }),
    [
      'type must be a non-empty string matching /^[a-z][a-z0-9._-]*$/i',
      'version must be a positive integer',
      'encode must be a function',
      'decode must be a function',
      'migrate must be a function or null',
    ],
  );
});

test('validateDefinition survives a hostile object', () => {
  const hostile = new Proxy({}, { get() { throw new Error('no inspection'); } });
  assert.deepEqual(validateDefinition(hostile), ['definition could not be inspected']);
});
