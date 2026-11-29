import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const cli = join(here, '..', 'src', 'cli.js');
const tmp = mkdtempSync(join(tmpdir(), 'waybill-test-'));

after(() => {
  rmSync(tmp, { recursive: true, force: true });
});

let sequence = 0;
function writeDoc(doc) {
  const file = join(tmp, `protocol-${sequence++}.json`);
  writeFileSync(file, JSON.stringify(doc));
  return file;
}

function run(...args) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
}

const simpleDoc = { version: 1, messages: [{ type: 't', version: 1 }], capabilities: ['a'] };
const versionedDoc = {
  version: 2,
  messages: [
    { type: 't', version: 1 },
    { type: 't', version: 2, migrate: 'identity' },
  ],
};

test('cli describe prints JSON summary and exits 0', () => {
  const result = run('describe', writeDoc(simpleDoc));

  assert.equal(result.status, 0);
  assert.equal(result.stderr, '');
  assert.deepEqual(JSON.parse(result.stdout), {
    version: 1,
    types: [{ type: 't', versions: [1] }],
    capabilities: ['a'],
  });
  assert.equal(result.stdout.trim().split('\n').length, 1, 'JSON output must be a single line');
});

test('cli accepts the "identity" string for migrate, encode and decode', () => {
  const doc = {
    version: 2,
    capabilities: ['cap'],
    messages: [
      { type: 't', version: 1, encode: 'identity', decode: 'identity' },
      { type: 't', version: 2, encode: 'identity', decode: 'identity', migrate: 'identity' },
    ],
  };
  const described = run('describe', writeDoc(doc));
  assert.equal(described.status, 0, described.stderr);
  assert.deepEqual(JSON.parse(described.stdout), {
    version: 2,
    types: [{ type: 't', versions: [1, 2] }],
    capabilities: ['cap'],
  });

  const checked = run('check', writeDoc(doc));
  assert.equal(checked.status, 0, checked.stderr);
  assert.deepEqual(JSON.parse(checked.stdout), { ok: true });
});

test('cli check exits 0 with {ok:true} for a valid document', () => {
  const result = run('check', writeDoc(versionedDoc));

  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout), { ok: true });
});

test('cli check rejects non-identity function fields', () => {
  const cases = [
    ['migrate', 'custom'],
    ['encode', 'uppercase'],
    ['decode', 'fromJson'],
  ];

  for (const [field, value] of cases) {
    const doc = { version: 1, messages: [{ type: 't', version: 1, [field]: value }] };
    const result = run('check', writeDoc(doc));
    assert.equal(result.status, 1, `${field}: ${result.stdout}`);
    const output = JSON.parse(result.stdout);
    assert.equal(output.ok, false);
    assert.ok(output.errors.some((error) => error.includes(field)), `expected ${field} error: ${result.stdout}`);
  }
});

test('cli check reports structural validation errors as JSON', () => {
  const result = run('check', writeDoc({ version: 0, messages: 'nope', capabilities: 'x' }));

  assert.equal(result.status, 1);
  const output = JSON.parse(result.stdout);
  assert.equal(output.ok, false);
  assert.ok(output.errors.includes('version must be a positive integer'));
  assert.ok(output.errors.includes('messages must be an array'));
  assert.ok(output.errors.includes('capabilities must be an array'));
});

test('cli check surfaces createProtocol errors', () => {
  const doc = {
    version: 1,
    messages: [{ type: 't', version: 1 }, { type: 't', version: 1 }],
  };
  const result = run('check', writeDoc(doc));

  assert.equal(result.status, 1);
  const output = JSON.parse(result.stdout);
  assert.equal(output.ok, false);
  assert.ok(output.errors.some((error) => error.includes('duplicate definition for type "t" version 1')));
});

test('cli reports unreadable and malformed protocol files', () => {
  const missing = join(tmp, 'does-not-exist.json');

  const checkMissing = run('check', missing);
  assert.equal(checkMissing.status, 1);
  assert.equal(JSON.parse(checkMissing.stdout).ok, false);
  assert.match(checkMissing.stdout, /cannot read protocol:/);

  const describeMissing = run('describe', missing);
  assert.equal(describeMissing.status, 1);
  assert.equal(describeMissing.stdout, '');
  assert.match(describeMissing.stderr, /cannot read protocol:/);

  const malformed = join(tmp, 'malformed.json');
  writeFileSync(malformed, '{not json');
  const checkMalformed = run('check', malformed);
  assert.equal(checkMalformed.status, 1);
  assert.match(JSON.parse(checkMalformed.stdout).errors[0], /^cannot read protocol:/);
});

test('cli describe exits 1 with diagnostics for an invalid document', () => {
  const result = run('describe', writeDoc({ version: 1, messages: [] }));

  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /waybill: invalid protocol:/);
  assert.match(result.stderr, /messages must be a non-empty array/);
});

test('cli help variants exit 0 and print usage', () => {
  for (const flag of ['--help', '-h', 'help']) {
    const result = run(flag);
    assert.equal(result.status, 0, `${flag}: ${result.stderr}`);
    assert.match(result.stdout, /^Usage: waybill <command> <protocol\.json>/);
    assert.match(result.stdout, /describe <protocol\.json>/);
    assert.match(result.stdout, /check <protocol\.json>/);
  }

  const noArgs = run();
  assert.equal(noArgs.status, 1);
  assert.match(noArgs.stdout, /^Usage: waybill/);
});

test('cli rejects unknown commands and wrong argument counts', () => {
  const unknown = run('frobnicate');
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /unknown command "frobnicate"/);

  const file = writeDoc(simpleDoc);
  const extra = run('describe', file, 'extra');
  assert.equal(extra.status, 1);
  assert.match(extra.stderr, /expects exactly one protocol\.json path/);

  const noFile = run('describe');
  assert.equal(noFile.status, 1);
  assert.match(noFile.stderr, /expects exactly one protocol\.json path/);

  const checkExtra = run('check', file, 'extra');
  assert.equal(checkExtra.status, 1);
  assert.match(checkExtra.stderr, /expects exactly one protocol\.json path/);
});
