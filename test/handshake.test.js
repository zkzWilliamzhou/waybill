import test from 'node:test';
import assert from 'node:assert/strict';
import { handshake } from '../src/handshake.js';

test('handshake agrees on the lower of the two versions', () => {
  assert.deepEqual(handshake({ version: 4 }, { version: 2 }), {
    ok: true, agreedVersion: 2, common: [], onlyLocal: [], onlyRemote: [], missing: [], extra: [],
  });
  assert.equal(handshake({ version: 1 }, { version: 9 }).agreedVersion, 1);
  assert.equal(handshake({ version: 5 }, { version: 5 }).agreedVersion, 5);
});

test('handshake partitions capabilities into common, onlyLocal and onlyRemote', () => {
  const local = { version: 3, capabilities: ['a', 'b', 'c'] };
  const remote = { version: 3, capabilities: ['b', 'c', 'd'] };

  assert.deepEqual(handshake(local, remote), {
    ok: true,
    agreedVersion: 3,
    common: ['b', 'c'],
    onlyLocal: ['a'],
    onlyRemote: ['d'],
    missing: ['a'],
    extra: ['d'],
  });
});

test('handshake preserves duplicate capabilities rather than inventing new ones', () => {
  assert.deepEqual(
    handshake(
      { version: 1, capabilities: ['x', 'x', 'y'] },
      { version: 2, capabilities: ['x', 'z'] },
    ),
    {
      ok: true,
      agreedVersion: 1,
      common: ['x', 'x'],
      onlyLocal: ['y'],
      onlyRemote: ['z'],
      missing: ['y'],
      extra: ['z'],
    },
  );
});

test('handshake reports ok:false and no invented version for invalid parties', () => {
  const invalid = [
    undefined, null, {}, [], '3', 0, -1, 1.5, NaN, Infinity,
    { version: 0 }, { version: -2 }, { version: 1.2 },
    { version: '2' }, { version: NaN }, { version: Infinity }, { version: null },
  ];

  for (const party of invalid) {
    const left = handshake(party, { version: 2 });
    assert.equal(left.ok, false, `local ${String(party)} must not agree`);
    assert.equal(left.agreedVersion, null);

    const right = handshake({ version: 2 }, party);
    assert.equal(right.ok, false, `remote ${String(party)} must not agree`);
    assert.equal(right.agreedVersion, null);
  }
});

test('handshake only considers explicitly supplied non-empty string capabilities', () => {
  const local = { version: 2, capabilities: ['a', '', 5, null, undefined, {}, 'b'] };
  const remote = { version: 2, capabilities: ['b', 7, 'a'] };

  assert.deepEqual(handshake(local, remote), {
    ok: true, agreedVersion: 2, common: ['a', 'b'], onlyLocal: [], onlyRemote: [], missing: [], extra: [],
  });
  assert.deepEqual(handshake({ version: 1 }, { version: 1 }), {
    ok: true, agreedVersion: 1, common: [], onlyLocal: [], onlyRemote: [], missing: [], extra: [],
  });
  assert.deepEqual(
    handshake({ version: 1 }, { version: 2, capabilities: ['z'] }),
    { ok: true, agreedVersion: 1, common: [], onlyLocal: [], onlyRemote: ['z'], missing: [], extra: ['z'] },
  );
  assert.deepEqual(
    handshake({ version: 1, capabilities: 'not-an-array' }, { version: 1 }),
    { ok: true, agreedVersion: 1, common: [], onlyLocal: [], onlyRemote: [], missing: [], extra: [] },
  );
});

test('handshake accepts the PLAN capability-array form with missing/extra aliases', () => {
  assert.deepEqual(handshake(['a', 'b'], ['b', 'c']), {
    ok: true,
    agreedVersion: null,
    common: ['b'],
    onlyLocal: ['a'],
    onlyRemote: ['c'],
    missing: ['a'],
    extra: ['c'],
  });
  // No version was supplied, so no version can be agreed on.
  assert.equal(handshake(['a'], ['a']).agreedVersion, null);
  // Mixing a bare capability list with a versioned party is invalid.
  assert.equal(handshake(['a'], { version: 2, capabilities: ['a'] }).ok, false);
});
