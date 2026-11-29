#!/usr/bin/env node
// Waybill hot-path benchmark. Run with: node bench.mjs
import { performance } from 'node:perf_hooks';
import { createProtocol, defineMessage, seal, open, handshake } from './src/index.js';

const ITERATIONS = 10_000;
const POOL_SIZE = 256;

let sink;

function measure(label, iterations, fn) {
  const warmup = Math.min(500, Math.max(1, Math.floor(iterations / 20)));
  for (let i = 0; i < warmup; i++) sink = fn(i);
  const start = performance.now();
  for (let i = 0; i < iterations; i++) sink = fn(i);
  const elapsed = performance.now() - start;
  const meanMs = elapsed / iterations;
  console.log(
    `${label.padEnd(22)} iterations=${String(iterations).padStart(6)} ` +
      `total=${elapsed.toFixed(2)}ms mean/ms=${meanMs.toFixed(6)} ops/sec=${(1000 / meanMs).toFixed(0)}`,
  );
  return { label, iterations, elapsed, meanMs };
}

const identity = (value) => value;
const addRegion = (value) => ({ ...value, region: value.region ?? 'global' });
const addLocale = (value) => ({ ...value, locale: value.locale ?? 'en-US' });

const protocol = createProtocol({
  version: 3,
  capabilities: ['trace', 'binary', 'streaming'],
  messages: [
    defineMessage({ type: 'telemetry.ping', version: 1 }),
    defineMessage({ type: 'telemetry.ping', version: 2, migrate: addRegion }),
    defineMessage({ type: 'telemetry.ping', version: 3, migrate: addLocale }),
  ],
});

const payload = {
  userId: 42,
  tags: ['alpha', 'beta', 'gamma'],
  meta: { source: 'bench', retries: 0, ok: true },
  timestamp: 1_700_000_000_000,
};

const v1Envelopes = Array.from({ length: POOL_SIZE }, () =>
  seal(protocol, 'telemetry.ping', payload, { version: 1, id: 'fixture' }),
);
const local = { version: 3, capabilities: ['trace', 'binary', 'streaming', 'local'] };
const remote = { version: 2, capabilities: ['trace', 'streaming', 'remote'] };

console.log(`waybill bench — node ${process.version} — ${ITERATIONS} operations per path`);
measure('seal(v3)', ITERATIONS, () => seal(protocol, 'telemetry.ping', payload, { id: 'bench' }));
measure('open(v1,2 migrations)', ITERATIONS, (i) => open(protocol, v1Envelopes[i % POOL_SIZE]));
measure('seal(v1)+open(->v3)', ITERATIONS, () =>
  open(protocol, seal(protocol, 'telemetry.ping', payload, { version: 1, id: 'cycle' })),
);
measure('handshake()', ITERATIONS, () => handshake(local, remote));

if (!sink || typeof sink !== 'object') throw new Error('unexpected benchmark sink');
