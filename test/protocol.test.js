import test from 'node:test';
import assert from 'node:assert/strict';
import { defineMessage } from '../src/definition.js';
import { createProtocol, seal, open, describe, WAYBILL_MARK } from '../src/protocol.js';

const def = (overrides = {}) => defineMessage({ type: 't', version: 1, ...overrides });

function chain() {
  return [
    defineMessage({ type: 't', version: 1, encode: (payload) => ({ ...payload, enc: 1 }) }),
    defineMessage({ type: 't', version: 2, migrate: (payload) => ({ ...payload, m2: true }) }),
    defineMessage({ type: 't', version: 3, migrate: (payload) => ({ ...payload, m3: true }) }),
  ];
}

function envelope(type, v, payload, extra = {}) {
  return { [WAYBILL_MARK]: 1, type, v, payload, id: 'test-id', ...extra };
}

function expectOpenFailure(protocol, candidate, code) {
  const result = open(protocol, candidate);
  assert.equal(result.ok, false, `expected ${code} but got a success: ${JSON.stringify(result)}`);
  assert.equal(result.code, code);
  assert.equal(typeof result.message, 'string');
  return result;
}

function gappedProtocol() {
  return {
    version: 3,
    capabilities: [],
    types: new Map([['t', new Map([
      [1, def()],
      [3, defineMessage({ type: 't', version: 3, migrate: (payload) => payload })],
    ])]]),
  };
}

// ---------------------------------------------------------------- createProtocol

test('createProtocol builds a protocol with inferred version and default capabilities', () => {
  const protocol = createProtocol({ messages: [def()] });

  assert.equal(protocol.version, 1);
  assert.deepEqual(protocol.capabilities, []);
  assert.ok(Object.isFrozen(protocol));
  assert.ok(protocol.types instanceof Map);
  assert.deepEqual([...protocol.types.keys()], ['t']);
  assert.deepEqual([...protocol.types.get('t').keys()], [1]);
});

test('createProtocol accepts an explicit version and capabilities', () => {
  const protocol = createProtocol({ version: 3, messages: chain(), capabilities: ['alpha', 'beta'] });

  assert.equal(protocol.version, 3);
  assert.deepEqual(protocol.capabilities, ['alpha', 'beta']);
  assert.ok(Object.isFrozen(protocol.capabilities));
  assert.deepEqual([...protocol.types.get('t').keys()], [1, 2, 3]);
});

test('createProtocol rejects duplicate type+version definitions', () => {
  assert.throws(
    () => createProtocol({ messages: [def(), def()] }),
    /duplicate definition for type "t" version 1/,
  );
});

test('createProtocol enforces a contiguous 1..version chain for every type', () => {
  assert.throws(
    () => createProtocol({
      version: 3,
      messages: [
        defineMessage({ type: 't', version: 1 }),
        defineMessage({ type: 't', version: 3, migrate: (payload) => payload }),
      ],
    }),
    /needs a definition at version 2 \(contiguous chain 1\.\.3\)/,
  );
  assert.throws(
    () => createProtocol({ version: 2, messages: [def()] }),
    /type "t" needs a definition at version 2/,
  );
});

test('createProtocol rejects definitions above the protocol version', () => {
  assert.throws(
    () => createProtocol({
      version: 1,
      messages: [def(), defineMessage({ type: 't', version: 2, migrate: (payload) => payload })],
    }),
    /defines version 2 above protocol version 1/,
  );
});

test('createProtocol requires a migrate function on every version above 1', () => {
  assert.throws(
    () => createProtocol({
      version: 2,
      messages: [def(), defineMessage({ type: 't', version: 2 })],
    }),
    /type "t" version 2 needs a migrate function/,
  );
});

test('createProtocol rejects malformed inputs', () => {
  assert.throws(() => createProtocol(null), TypeError);
  assert.throws(() => createProtocol('x'), TypeError);
  assert.throws(() => createProtocol({ messages: [] }), /messages must be a non-empty array/);
  assert.throws(() => createProtocol({ messages: [{}] }), /messages\[0\]: type must be/);
  assert.throws(() => createProtocol({ messages: [def()], version: 0 }), /version must be a positive integer/);
  assert.throws(() => createProtocol({ messages: [def()], version: 1.5 }), /version must be a positive integer/);
  assert.throws(() => createProtocol({ messages: [def()], capabilities: 'a' }), /capabilities must be an array/);
  assert.throws(() => createProtocol({ messages: [def()], capabilities: [''] }), /capabilities must be non-empty strings/);
  assert.throws(() => createProtocol({ messages: [def()], capabilities: ['a', 1] }), /capabilities must be non-empty strings/);
  assert.throws(() => createProtocol({ messages: [def()], capabilities: ['a', 'a'] }), /duplicate capability "a"/);
});

test('protocol type maps are frozen and read-only', () => {
  const protocol = createProtocol({ messages: chain() });

  assert.ok(Object.isFrozen(protocol.types));
  assert.throws(() => protocol.types.set('other', new Map()), TypeError);
  assert.throws(() => protocol.types.delete('t'), TypeError);
  assert.throws(() => protocol.types.clear(), TypeError);

  const versions = protocol.types.get('t');
  assert.ok(Object.isFrozen(versions));
  assert.throws(() => versions.set(9, def()), TypeError);
  assert.throws(() => versions.delete(1), TypeError);
  assert.throws(() => versions.clear(), TypeError);
});

// ---------------------------------------------------------------- describe

test('describe reports versions sorted and returns detached arrays', () => {
  const messages = chain();
  const protocol = createProtocol({ version: 3, messages: [messages[2], messages[0], messages[1]] });

  const summary = describe(protocol);
  assert.equal(summary.version, 3);
  assert.deepEqual(summary.types, [{ type: 't', versions: [1, 2, 3] }]);
  assert.deepEqual(summary.capabilities, []);

  summary.types.push({ type: 'injected', versions: [1] });
  summary.capabilities.push('injected');
  assert.deepEqual([...protocol.types.keys()], ['t']);
  assert.deepEqual(protocol.capabilities, []);
});

test('describe lists multiple types in insertion order with their capabilities', () => {
  const protocol = createProtocol({
    messages: [def(), defineMessage({ type: 'z', version: 1 })],
    capabilities: ['x', 'y'],
  });

  assert.deepEqual(describe(protocol), {
    version: 1,
    types: [
      { type: 't', versions: [1] },
      { type: 'z', versions: [1] },
    ],
    capabilities: ['x', 'y'],
  });
});

// ---------------------------------------------------------------- seal

test('seal produces a JSON-safe envelope with the requested id', () => {
  const protocol = createProtocol({ messages: [def()] });
  const result = seal(protocol, 't', { a: 1 }, { id: 'fixed-id' });

  assert.deepEqual(Object.keys(result).sort(), ['__waybill', 'id', 'payload', 'type', 'v']);
  assert.equal(result.__waybill, 1);
  assert.equal(result.type, 't');
  assert.equal(result.v, 1);
  assert.deepEqual(result.payload, { a: 1 });
  assert.equal(result.id, 'fixed-id');
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
});

test('seal stringifies custom ids and generates unique ids by default', () => {
  const protocol = createProtocol({ messages: [def()] });

  assert.equal(seal(protocol, 't', {}, { id: 42 }).id, '42');
  assert.equal(seal(protocol, 't', {}, { id: { toString: () => 'obj-id' } }).id, 'obj-id');
  assert.ok(seal(protocol, 't', {}, { id: '' }).id.length > 0);
  assert.ok(seal(protocol, 't', {}, { id: null }).id.length > 0);

  const ids = new Set(Array.from({ length: 25 }, () => seal(protocol, 't', {}).id));
  assert.equal(ids.size, 25, 'default ids must be unique');
});

test('seal can seal an older version using that version’s encoder', () => {
  const protocol = createProtocol({ version: 3, messages: chain() });

  const oldEnvelope = seal(protocol, 't', { n: 1 }, { version: 1 });
  assert.equal(oldEnvelope.v, 1);
  assert.deepEqual(oldEnvelope.payload, { n: 1, enc: 1 });

  const currentEnvelope = seal(protocol, 't', { n: 1 });
  assert.equal(currentEnvelope.v, 3);
  assert.deepEqual(currentEnvelope.payload, { n: 1 });
});

test('seal reports coded errors for invalid protocol, type and version', () => {
  const protocol = createProtocol({ version: 3, messages: chain() });

  assert.throws(() => seal({}, 't', {}), (err) => err.code === 'BAD_ENVELOPE');
  assert.throws(() => seal(null, 't', {}), (err) => err.code === 'BAD_ENVELOPE');
  assert.throws(() => seal(protocol, 'unknown', {}), (err) => err.code === 'UNKNOWN_TYPE');

  for (const version of [0, -1, 1.5, '1', NaN, Infinity, 4]) {
    assert.throws(
      () => seal(protocol, 't', {}, { version }),
      (err) => err.code === 'BAD_VERSION',
      `version ${String(version)} should be BAD_VERSION`,
    );
  }
});

test('seal keeps coded errors when type or version has a throwing toString', () => {
  const protocol = createProtocol({ messages: [def()] });
  const hostile = { toString() { throw new Error('nasty stringification'); } };

  assert.throws(() => seal(protocol, hostile, {}), (err) => {
    assert.equal(err.code, 'UNKNOWN_TYPE');
    assert.match(err.message, /unknown message type "\[unprintable\]"/);
    return true;
  });
  assert.throws(() => seal(protocol, 't', {}, { version: hostile }), (err) => {
    assert.equal(err.code, 'BAD_VERSION');
    assert.match(err.message, /version \[unprintable\] is not a positive integer/);
    return true;
  });
});

test('seal wraps encode failures and preserves the original error as cause', () => {
  const boom = new Error('encode exploded');
  const protocol = createProtocol({
    messages: [defineMessage({
      type: 't',
      version: 1,
      encode() { throw boom; },
    })],
  });

  assert.throws(
    () => seal(protocol, 't', {}),
    (err) => {
      assert.equal(err.name, 'Error');
      assert.equal(err.message, 'seal: encode failed for t@1: encode exploded');
      assert.equal(err.cause, boom);
      assert.equal(err.code, undefined);
      return true;
    },
  );
});

test('seal rejects non-JSON-safe encoded payloads with BAD_PAYLOAD', () => {
  const circular = {};
  circular.self = circular;

  const encoders = [
    () => () => {},
    () => ({ n: NaN }),
    () => ({ n: Infinity }),
    () => circular,
    () => new Date(),
    () => new Map([['a', 1]]),
  ];

  for (const encode of encoders) {
    const protocol = createProtocol({ messages: [defineMessage({ type: 't', version: 1, encode })] });
    assert.throws(() => seal(protocol, 't', {}), (err) => err.code === 'BAD_PAYLOAD');
  }
});

test('seal accepts deeply nested and shared JSON-safe payloads', () => {
  const protocol = createProtocol({ messages: [def()] });

  let deep = {};
  let cursor = deep;
  for (let i = 0; i < 200; i++) {
    cursor.next = {};
    cursor = cursor.next;
  }
  const sealed = seal(protocol, 't', deep);
  assert.deepEqual(JSON.parse(JSON.stringify(sealed)), sealed);

  const shared = { a: 1 };
  assert.deepEqual(seal(protocol, 't', { x: shared, y: shared }).payload, { x: shared, y: shared });
});

// ---------------------------------------------------------------- open: success

test('open accepts a current-version envelope and decodes the payload', () => {
  const protocol = createProtocol({
    messages: [defineMessage({ type: 't', version: 1, decode: (payload) => ({ ...payload, decoded: true }) })],
  });

  assert.deepEqual(
    open(protocol, envelope('t', 1, { n: 1 })),
    { ok: true, type: 't', v: 1, payload: { n: 1, decoded: true } },
  );
});

test('open migrates older payloads through every step using destination-version migrations', () => {
  const calls = [];
  const messages = [
    defineMessage({
      type: 't',
      version: 1,
      decode(payload) { calls.push(['decode', payload]); return payload; },
      migrate() { throw new Error('source-version migrate must never be used'); },
    }),
    defineMessage({
      type: 't',
      version: 2,
      migrate(payload) { calls.push(['m2', payload]); return `${payload}-m2`; },
    }),
    defineMessage({
      type: 't',
      version: 3,
      migrate(payload) { calls.push(['m3', payload]); return `${payload}-m3`; },
    }),
  ];
  const protocol = createProtocol({ version: 3, messages });

  assert.deepEqual(
    open(protocol, envelope('t', 1, 'x')),
    { ok: true, type: 't', v: 1, payload: 'x-m2-m3' },
  );
  assert.deepEqual(calls, [
    ['decode', 'x'],
    ['m2', 'x'],
    ['m3', 'x-m2'],
  ]);
});

test('open begins migration at the envelope version, not at version 1', () => {
  const calls = [];
  const messages = [
    defineMessage({ type: 't', version: 1, migrate() { throw new Error('must not run'); } }),
    defineMessage({
      type: 't',
      version: 2,
      migrate(payload) { calls.push('m2'); return `${payload}-m2`; },
    }),
    defineMessage({
      type: 't',
      version: 3,
      migrate(payload) { calls.push('m3'); return `${payload}-m3`; },
    }),
  ];
  const protocol = createProtocol({ version: 3, messages });

  assert.deepEqual(
    open(protocol, envelope('t', 2, 'y')),
    { ok: true, type: 't', v: 2, payload: 'y-m3' },
  );
  assert.deepEqual(calls, ['m3']);
});

test('open round-trips a sealed older-version envelope through migration', () => {
  const protocol = createProtocol({ version: 3, messages: chain() });
  const sealed = seal(protocol, 't', { n: 2 }, { version: 1 });

  assert.deepEqual(
    open(protocol, sealed),
    { ok: true, type: 't', v: 1, payload: { n: 2, enc: 1, m2: true, m3: true } },
  );
  assert.deepEqual(JSON.parse(JSON.stringify(open(protocol, sealed))), open(protocol, sealed));
});

// ---------------------------------------------------------------- open: coded failures

test('open reports BAD_ENVELOPE for malformed envelopes', () => {
  const protocol = createProtocol({ messages: [def()] });
  const candidates = [
    null, undefined, 0, 'x', true, 10n, [], Symbol('s'), Object.create(null),
    { type: 't', v: 1, payload: {} },
    { __waybill: 2, type: 't', v: 1, payload: {} },
    { __waybill: 0, type: 't', v: 1, payload: {} },
    envelope('', 1, {}),
    envelope(123, 1, {}),
    envelope(null, 1, {}),
  ];

  for (const candidate of candidates) {
    expectOpenFailure(protocol, candidate, 'BAD_ENVELOPE');
  }
});

test('open reports BAD_ENVELOPE for invalid protocols', () => {
  const candidate = envelope('t', 1, {});
  expectOpenFailure({}, candidate, 'BAD_ENVELOPE');
  expectOpenFailure(null, candidate, 'BAD_ENVELOPE');
  expectOpenFailure({ version: 0, types: new Map([['t', new Map([[1, def()]])]]) }, candidate, 'BAD_ENVELOPE');
  expectOpenFailure(new Proxy({}, { get() { throw new Error('hostile protocol'); } }), candidate, 'BAD_ENVELOPE');
});

test('open reports UNKNOWN_TYPE for unregistered message types', () => {
  const protocol = createProtocol({ messages: [def()] });
  const result = expectOpenFailure(protocol, envelope('not-registered', 1, {}), 'UNKNOWN_TYPE');
  assert.match(result.message, /unknown message type "not-registered"/);
});

test('open reports BAD_VERSION for non-integer, out-of-range and missing versions', () => {
  const protocol = createProtocol({ version: 3, messages: chain() });
  for (const v of [0, -1, 1.5, '1', NaN, Infinity, undefined, null]) {
    expectOpenFailure(protocol, envelope('t', v, {}), 'BAD_VERSION');
  }
  expectOpenFailure(gappedProtocol(), envelope('t', 2, {}), 'BAD_VERSION');
});

test('open reports FUTURE_VERSION for envelopes beyond the protocol version', () => {
  const protocol = createProtocol({ version: 3, messages: chain() });
  const result = expectOpenFailure(protocol, envelope('t', 4, {}), 'FUTURE_VERSION');
  assert.match(result.message, /version 4 exceeds protocol version 3/);
});

test('open reports BAD_PAYLOAD for missing, unsafe or undecodable payloads', () => {
  const protocol = createProtocol({ version: 3, messages: chain() });

  expectOpenFailure(protocol, { __waybill: 1, type: 't', v: 1 }, 'BAD_PAYLOAD');

  const circular = {};
  circular.self = circular;
  for (const payload of [() => {}, NaN, Infinity, circular, new Date(), Symbol('x'), 10n, new Map()]) {
    expectOpenFailure(protocol, envelope('t', 1, payload), 'BAD_PAYLOAD');
  }

  const decodeThrows = createProtocol({
    messages: [defineMessage({ type: 't', version: 1, decode() { throw new Error('bad input'); } })],
  });
  const result = expectOpenFailure(decodeThrows, envelope('t', 1, {}), 'BAD_PAYLOAD');
  assert.match(result.message, /decode failed for t@1: bad input/);
});

test('open reports MIGRATION_FAILED for gaps and throwing migrations', () => {
  const missing = expectOpenFailure(gappedProtocol(), envelope('t', 1, {}), 'MIGRATION_FAILED');
  assert.match(missing.message, /missing migration from 1 to 2 for type "t"/);

  const throwing = createProtocol({
    version: 2,
    messages: [
      def(),
      defineMessage({ type: 't', version: 2, migrate() { throw new Error('migration exploded'); } }),
    ],
  });
  const result = expectOpenFailure(throwing, envelope('t', 1, {}), 'MIGRATION_FAILED');
  assert.match(result.message, /migration from 1 to 2 failed for t: migration exploded/);
});

test('open rejects a non-JSON-safe migrated payload with BAD_PAYLOAD', () => {
  const protocol = createProtocol({
    version: 2,
    messages: [def(), defineMessage({ type: 't', version: 2, migrate: () => () => {} })],
  });
  expectOpenFailure(protocol, envelope('t', 1, {}), 'BAD_PAYLOAD');
});

test('open never throws on hostile envelopes', () => {
  const protocol = createProtocol({ version: 3, messages: chain() });
  const circular = {};
  circular.self = circular;

  const candidates = [
    new Proxy({}, { get() { throw new Error('hostile marker'); } }),
    { __waybill: 1, type: 't', v: 1, get payload() { throw new Error('hostile payload'); } },
    { __waybill: 1, type: 't', v: 1, payload: { get x() { throw new Error('hostile property'); } } },
    envelope('t', 1, new Proxy({}, { ownKeys() { throw new Error('hostile keys'); } })),
    envelope('t', 1, new Proxy({ x: 1 }, { get() { throw new Error('hostile get'); } })),
    envelope('t', 1, circular),
    envelope('t', 1, () => {}),
    envelope('t', 1, NaN),
    envelope('t', 1, new Map([['a', 1]])),
    new Proxy(envelope('t', 1, {}), { get(target, key) { if (key === 'v') throw new Error('hostile v'); return target[key]; } }),
  ];

  for (const candidate of candidates) {
    const result = open(protocol, candidate);
    assert.equal(result.ok, false);
    assert.equal(typeof result.code, 'string');
    assert.equal(typeof result.message, 'string');
  }
});
