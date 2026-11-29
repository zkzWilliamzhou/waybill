# Waybill — Performance

## Command run

```
cd projects/waybill && node bench.mjs
```

Node `v26.12.0`, ESM, zero runtime dependencies. The benchmark defines a three-version `telemetry.ping` message with real migration functions, then runs 10,000 operations per path: current-version seals, opens of v1 envelopes that traverse both migrations, a combined seal+open cycle, and capability handshakes. No source files were modified for this task.

## Measured output (observed)

```
waybill bench — node v26.12.0 — 10000 operations per path
seal(v3)               iterations= 10000 total=10.27ms mean/ms=0.001027 ops/sec=973820
open(v1,2 migrations)  iterations= 10000 total=8.90ms mean/ms=0.000890 ops/sec=1123716
seal(v1)+open(->v3)    iterations= 10000 total=16.77ms mean/ms=0.001677 ops/sec=596174
handshake()            iterations= 10000 total=4.92ms mean/ms=0.000492 ops/sec=2031969
```

Total wall time for the benchmark was under 0.1 s. An earlier run measured 20.86 ms for `seal(v3)` and 10.54 ms for `open(v1,2 migrations)`; this path is sensitive to JIT warmup, but `seal()` remained the slowest single operation in both runs.

## Hot path

`seal()` is the slowest measured path at 1.03 µs/op (`src/protocol.js:159-198`). Its cost is concentrated in `jsonSafe()` (`src/protocol.js:26-52`), which allocates a `Set` and recursively walks every value of the encoded payload on each call, plus `makeId()` (`src/protocol.js:66-74`) and the envelope literal at lines 191-197. `open()` at `src/protocol.js:200-273` measured faster (0.89 µs/op) on this small payload despite doing two `jsonSafe()` walks (lines 236 and 266) and two migrations (lines 247-264); with a larger payload those walks would be its hotspot too. `handshake()` (`src/handshake.js:15-32`) is negligible at 0.49 µs/op.

## Optimization (recommended, not applied)

- Avoid validating the same payload twice in one in-process cycle: `seal()` could attach an unforgeable, non-enumerable symbol flag (or record identity in a `WeakSet`) after its `jsonSafe()` check at `src/protocol.js:187-189`, and `open()` could skip the first walk at line 236 when the envelope is the exact object it just sealed. Keep full `jsonSafe()` validation for envelopes arriving from outside the process.
- Fold `isJsonSafe()` and its `try/catch` wrapper into one function (`src/protocol.js:26-52`) to remove the extra call frame on the hot recursion path.
- `makeId()` (`src/protocol.js:66-74`) uses `Date.now().toString(36)` on every seal even when the caller supplies no id; a monotonic counter-only id would remove a date formatting call, but would no longer encode wall-clock time in the id, so keep it only if consumers do not depend on that property.

## Tradeoff

Skipping validation based on a locally sealed marker is only safe while the payload object is unchanged. `PLAN.md:19` states envelopes are untrusted data; after `postMessage` a structural clone loses the marker, which is good, but an in-process caller could mutate the payload between `seal()` and `open()` and then bypass validation. A `WeakSet` avoids memory retention but adds hidden state and must never be derivable from attacker-controlled properties. Because the numbers here are already microseconds, this optimization is unlikely to matter outside very high-volume in-process message loops; adding a trust path increases the security surface for little gain. No source changes were made.
