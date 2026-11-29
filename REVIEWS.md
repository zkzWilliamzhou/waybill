# Waybill — Independent Review Log

Context: eight sequential review rounds on the implementation in `src/`.
Baseline before review: `npm test` → 55 tests, 55 pass, 0 fail (Node v26.12.0, npm 11.20.0).

Each round below records the focus, exact commands, observed output, any defect, the fix, and the
full-suite result after the fix.

## Round 1 — Functional defects against PLAN.md acceptance criteria

Focus: seal/open/migrate/handshake semantics as written in `PLAN.md` lines 10–15.

Commands run (from project root):
- `node --input-type=module -e 'import { handshake } from "./src/index.js"; console.log(...handshake(["a","b"],["b","c"])...)'` 
- `node --input-type=module -e 'import { createProtocol, defineMessage, seal, open } from "./src/index.js"; ...'`
- `npm test` (before and after the fix)

Observed:
- `handshake(["a","b"],["b","c"])` → `{"ok":false,"agreedVersion":null,"common":[],"onlyLocal":[],"onlyRemote":[]}` —
  the PLAN's documented capability-array signature was rejected.
- `handshake({version:3,capabilities:["a","b"]},{version:2,capabilities:["b","c"]})` →
  `{"ok":true,"agreedVersion":2,"common":["b"],"onlyLocal":["a"],"onlyRemote":["c"]}`;
  returned keys were `ok,agreedVersion,common,onlyLocal,onlyRemote` — the PLAN's `missing`/`extra` were absent.
- seal/open/migrate probe: `seal(...,{version:1})` produced a JSON-safe v1 envelope; `open` decoded
  and migrated it to v2; unknown type → `UNKNOWN_TYPE`, v99 → `FUTURE_VERSION`, `{}` → `BAD_ENVELOPE`.
  No defect found in these paths.

Defect found (1): `handshake` did not implement the `PLAN.md` API contract (input shape and output field names).

Fix applied:
- `src/handshake.js`: `handshake` now accepts either two bare capability arrays (PLAN form) or two
  `{version, capabilities}` objects (existing form); mixed shapes are invalid. Returns `missing` and
  `extra` as first-class aliases of `onlyLocal`/`onlyRemote`. Bare lists carry no version, so
  `agreedVersion` is `null` for that form; object form still selects `Math.min` of two valid positive
  integers, so negotiation never picks an unsupported version.
- `test/handshake.test.js`: added `missing`/`extra` to existing expected objects and a new test for
  the PLAN array form. Public behavior change (additive) documented here.

Result of `npm test` after fix: **56 tests, 56 pass, 0 fail** (was 55). New test:
`✔ handshake accepts the PLAN capability-array form with missing/extra aliases`.

## Round 2 — Edge cases

Focus: empty payloads, unusual types, huge versions, deep migration chains, duplicate capabilities, weird ids.

Commands run: two `node --input-type=module -e '...'` probe scripts (payload/id/version/handshake matrix;
60-version chain + depth-65 payload + 100k-definition protocol), plus `npm test` after the fix.

Observed:
- `{}`, `[]`, `null`, primitives (`0`, `""`, `true`), null-prototype objects and nested arrays round-tripped
  through seal/open correctly. `undefined`, functions, BigInt, Symbol and `Date` were rejected with
  `BAD_PAYLOAD` (correct — not JSON-safe).
- Weird ids: `""`/`null`/`undefined` generated a unique id; `0`, `-0`, `NaN`, `Infinity`, `Symbol` were
  stringified; an id whose `toString()` throws fell back to a generated id (no throw escaped).
- Huge versions: `seal` with `2^53-1`, `1e9`, `-1e9` → `BAD_VERSION`; `open` with the same →
  `FUTURE_VERSION` (negative → `BAD_VERSION`). No overflow or hang.
- 60-step migration chain sealed at v1 and opened successfully with all 60 payload keys present.
  100,000 definitions built a protocol with `version: 100000` (no `Math.max(...)` argument-limit failure).
- Duplicate capabilities preserved by `handshake` (`common: ['x','x']`); `createProtocol` rejects duplicates
  (covered by existing suite).
- Defect probe: `JSON.stringify` handled a 65-level-deep object (and even depth 10,000), but
  `seal` threw `BAD_PAYLOAD` for depth 65 — the old `isJsonSafe` had a hard-coded `depth > 64` cap.

Defect found (1): deep but valid JSON payloads were falsely rejected by `seal`/`open`.

Fix applied:
- `src/protocol.js`: replaced recursive, depth-capped `isJsonSafe` with an iterative stack walk.
  Same semantics for primitives, plain/null-prototype objects, arrays, cycles (rejected), shared
  references (accepted), and hostile getters (throw still caught by the `jsonSafe` wrapper); removed
  the arbitrary depth limit.
- `test/protocol.test.js`: added `seal accepts deeply nested and shared JSON-safe payloads`.
- Public behavior change (additive): deep JSON-safe payloads that used to fail now seal/open successfully.

Result of `npm test` after fix: **57 tests, 57 pass, 0 fail**. New test:
`✔ seal accepts deeply nested and shared JSON-safe payloads`.

## Round 3 — Compatibility (ESM/CJS, exports, browser-safety)

Focus: Node ESM/CJS import shape, `package.json` exports, browser-safety of `src/`.

Commands run:
- `node --input-type=module -e 'import * as m from "./src/index.js"; ...'`
- `node -e 'import("./src/index.js").then(...)'`
- `node -e 'require("waybill")'` and `node -e 'require("./src/index.js")'`
- `node --input-type=module -e 'import { seal, WAYBILL_MARK } from "waybill"; import pkg from "waybill/package.json" with { type: "json" }; ...'`
- `grep -nE '\b(node:|process\.|Buffer\b|require\(|__dirname|globalThis\.process)' src`
- `npm test | tail -n 8`

Observed:
- ESM namespace keys (all paths): `WAYBILL_MARK,createProtocol,defineMessage,describe,handshake,open,seal,validateDefinition`.
- `node -e` dynamic import and both `require(...)` forms succeeded on Node v26.12.0 (Node 20 would not
  support `require(ESM)`, but the PLAN only requires ESM, so this is not a defect).
- ESM self-reference `import ... from "waybill"` and the `waybill/package.json` subpath both resolved
  from `exports`; `WAYBILL_MARK` was `__waybill` and `pkg.name` was `waybill`.
- The only Node-only APIs in `src/` are `node:fs`/`process` in `src/cli.js` (expected for a CLI);
  `definition.js`, `protocol.js`, `handshake.js` and `index.js` contain none — browser-safe.

Defect found: none. No files changed. Evidence is the command output above.

Result of `npm test` (re-run with no changes): **57 tests, 57 pass, 0 fail**.

## Round 4 — Usability (naming, error messages, CLI, README)

Focus: API naming, error message quality, CLI output/exit codes, README consistency.

Commands run: a CLI probe writing `ok.json`, `bad.json` (`messages: []`) and `malformed.json` to a
temp dir and invoking `node src/cli.js <describe|check> <file>` for each (capturing stdout, stderr and
exit code), plus a `node --input-type=module -e '...'` probe of hostile `type`/`version`/`describe`
inputs, plus `npm test | tail -n 25`.

Observed (CLI):
- `describe ok.json` → exit 0, `{"version":1,"types":[{"type":"t","versions":[1]}],"capabilities":["a"]}`,
  empty stderr; `check ok.json` → exit 0, `{"ok":true}`.
- `describe bad.json` → exit 1, empty stdout, stderr `waybill: invalid protocol:` +
  `createProtocol: messages must be a non-empty array`; `check bad.json` → exit 1,
  `{"ok":false,"errors":["createProtocol: messages must be a non-empty array"]}`.
- `check malformed.json` → exit 1, `{"ok":false,"errors":["cannot read protocol: Expected property name..."]}`;
  `describe malformed.json` → exit 1 with the diagnostic on stderr.
- `--help` → exit 0 with usage on stdout; `--help`/`-h`/`help` variants and argument-count handling are
  already covered by the existing suite. (An initial loop probe was invalid because zsh does not
  word-split unquoted variables; the results above come from the corrected, explicit two-argument calls.)
- `README.md` does not exist yet; creation and example verification are scheduled for Round 7.

Defect found (1): `seal(protocol, hostileType, {})` threw a raw `Error: nasty type` (from `String(type)`
in the UNKNOWN_TYPE message) instead of a coded error; the same happened for `options.version` with a
throwing `toString()`. This breaks the coded-error contract for malformed inputs.

Fix applied:
- `src/protocol.js`: added `safeString(value)` (try/catch around `String`) and used it in the
  `UNKNOWN_TYPE` and `BAD_VERSION` messages of `seal`. Normal inputs print exactly as before.
- `test/protocol.test.js`: added `seal keeps coded errors when type or version has a throwing toString`.
- Public behavior change (additive): hostile type/version values now yield coded errors with
  `[unprintable]` in the message instead of an uncoded throw.

Result of `npm test` after fix: **58 tests, 58 pass, 0 fail**. New test:
`✔ seal keeps coded errors when type or version has a throwing toString`.

## Round 5 — Security

Focus: hostile envelopes, prototype pollution via type names/payload keys, throws captured by `open`,
sealed payload JSON-safety. `SECURITY.md` is not present in the project (verified by the file listing).

Commands run: two `node --input-type=module -e '...'` probe scripts covering hostile type names,
JSON.parse'd `__proto__`/`constructor` payload keys, an envelope with all fields inherited from its
prototype, a time-of-check/time-of-use (TOCTOU) payload getter, and a getter that throws on the second
read; plus `npm test | tail -n 8`.

Observed:
- `__proto__` as a type name is rejected by the definition pattern; `constructor`, `prototype` and
  `hasOwnProperty` are accepted but looked up in a `Map`, so `open` for them returns `UNKNOWN_TYPE`
  for an unregistered type and no `Object.prototype` property was affected.
- A payload parsed from `{"__proto__":{"polluted":true},"constructor":{"x":1},"safe":1}` sealed and
  opened unchanged; `Object.prototype.polluted` and `({}).polluted` remained `undefined`.
- An envelope whose marker, type, version and payload were all inherited from its prototype was rejected
  with `BAD_PAYLOAD: envelope.payload is missing` (the own-property check holds).
- TOCTOU getter returning a safe object on the first read and a function on the second →
  `BAD_PAYLOAD: migrated payload for t is not JSON-safe`, no throw escaped. A getter throwing on the
  second read → `BAD_ENVELOPE: open: second read boom`, still coded and non-throwing.
- `JSON.parse(JSON.stringify(sealed)) === sealed` for the hostile-key payload: sealed envelopes remain
  JSON-safe.

Defect found: none. No files changed. Evidence is the command output above.

Result of `npm test` (re-run with no changes): **58 tests, 58 pass, 0 fail**.

## Round 6 — Performance

Focus: `PERFORMANCE.md` if present, `bench.mjs` if present, O(n²)/repeated work in hot paths;
optimize only with provably unchanged behavior. `PERFORMANCE.md` is not present; `bench.mjs` is.

Commands run: `node bench.mjs` (before), source inspection of `src/protocol.js`, a behavior-preserving
hoist of the pure frame helper, `npm test | tail -n 8`, `node bench.mjs` (after).

Observed — `node bench.mjs` before (10,000 iterations per path, node v26.12.0):
```
seal(v3)               iterations= 10000 total=10.02ms mean/ms=0.001002 ops/sec=998021
open(v1,2 migrations)  iterations= 10000 total=10.75ms mean/ms=0.001075 ops/sec=930427
seal(v1)+open(->v3)    iterations= 10000 total=19.22ms mean/ms=0.001922 ops/sec=520269
handshake()            iterations= 10000 total=5.61ms mean/ms=0.000561 ops/sec=1782677
```
Hot-path review: `open` walks the payload twice (`jsonSafe` on the envelope input and on the final
migrated payload) — both checks are required by the contract, not redundant. Migration chain traversal
is O(chain length), Map lookups are O(1), handshake is linear in capabilities. No O(n²) found.
One repeated allocation: the `makeFrame` closure was re-created on every `isJsonSafe` call.

Fix applied (behavior-preserving micro-optimization, not a defect):
- `src/protocol.js`: hoisted `makeFrame` to module scope as `makeJsonFrame`; identical logic, no captured
  state. No public behavior change.

Observed — `node bench.mjs` after (same machine, run-to-run noise is visible):
```
seal(v3)               iterations= 10000 total=9.98ms mean/ms=0.000998 ops/sec=1002042
open(v1,2 migrations)  iterations= 10000 total=9.11ms mean/ms=0.000911 ops/sec=1097845
seal(v1)+open(->v3)    iterations= 10000 total=20.88ms mean/ms=0.002088 ops/sec=479026
handshake()            iterations= 10000 total=5.16ms mean/ms=0.000516 ops/sec=1939535
```
Defect found: none.

Result of `npm test` after the hoist: **58 tests, 58 pass, 0 fail**.

## Round 7 — Documentation and examples

Focus: write `README.md` if missing and verify EVERY code example by running it with
`node --input-type=module`; fix examples that fail.

`README.md` was missing and was created with 7 fenced blocks: install (sh), seal (js), open/migrate
(js), handshake (js), describe (js), coded errors (js), CLI (sh).

Commands run:
- A verifier using `node --input-type=module -e` that extracts all ```js/```sh blocks from `README.md`
  and runs each with `node --input-type=module -e <block>` (or `/bin/sh -c <block>` for sh).
- The same verifier re-run with blocks containing `npm install` skipped (no-network rule).
- `npm test | tail -n 8`.

Observed (first verifier run): all 7 blocks exited 0, including the install block, which actually ran
`npm install waybill` over the network — an unintended violation of the no-network rule. It modified
`package.json` (added `dependencies.waybill`), created `package-lock.json` and `node_modules/`.
Cleanup performed immediately: `package.json` was restored byte-for-byte to its original content and
`node_modules/` plus `package-lock.json` were removed (`rm -rf`), verified with `cat package.json` and
`ls -la`. No other files were created or deleted by that command.

Observed (clean re-run, install block skipped per the no-network rule):
```
blocks=7 checked=6 skipped=1 failures=0
block 2 (js) exit=0  → envelope {"__waybill":1,"type":"user.created","v":2,"payload":{"id":7},"id":"msg-1"}
block 3 (js) exit=0  → { ok: true, type: 'ping', v: 1, payload: { n: 1, v1: true, v2: true } }
block 4 (js) exit=0  → objectForm agreedVersion 2 / common ['trace'] / missing ['binary'] / extra ['stream'];
                       listForm agreedVersion null / common ['trace'] / missing ['binary']
block 5 (js) exit=0  → {"version":2,"types":[{"type":"a","versions":[1,2]}],"capabilities":["x"]}
block 6 (js) exit=0  → { ok:false, code:'FUTURE_VERSION', message:'open: version 9 exceeds protocol version 1' }
block 7 (sh) exit=0  → {"ok":true} and the one-line describe summary
```
No example needed fixing.

Note: `SECURITY.md`, `PERFORMANCE.md` and `docs/RESEARCH.md` appeared in the project from outside
during this review (they were absent from the initial file listing). Rounds 5/6 were recorded as
"not present" accurately at the time they ran. I read them afterwards: they document the pre-fix
code (old line numbers, the depth-64 cap I removed in Round 2, and the old handshake output I changed
in Round 1). They list residual risks (unbounded version/message count, unauthenticated marker and
capabilities, unbounded diagnostic strings, non-defensive `handshake` getters) that were already
explicitly out of scope or non-goals in `PLAN.md`; no additional acceptance-criteria defect was found
in them.

Defect found in documentation: none (README was missing; created). No `src/` change in this round.

Result of `npm test` after README creation/cleanup: **58 tests, 58 pass, 0 fail**.

## Round 8 — Final regression

Focus: `npm test`, `npm pack --dry-run`, smoke script covering the README example; confirm behavior unchanged.

Commands run and exact outputs:

1. `npm test 2>&1` — all 58 tests listed as `✔`, final lines:
```
ℹ tests 58
ℹ suites 0
ℹ pass 58
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 3047.467958
```

2. `npm pack --dry-run 2>&1`:
```
npm notice 📦  waybill@0.1.0
npm notice Tarball Contents
npm notice 1.1kB LICENSE
npm notice 5.9kB README.md
npm notice 604B package.json
npm notice 4.0kB src/cli.js
npm notice 1.5kB src/definition.js
npm notice 2.1kB src/handshake.js
npm notice 197B src/index.js
npm notice 10.1kB src/protocol.js
npm notice Tarball Details
npm notice name: waybill
npm notice version: 0.1.0
npm notice filename: waybill-0.1.0.tgz
npm notice package size: 7.7 kB
npm notice unpacked size: 25.4 kB
npm notice shasum: b29fe9da801a6023e64274d27a31c233a2363456
npm notice integrity: sha512-arpa42V1q6pc8[...]E19ETp18JkUPQ==
npm notice total files: 8
npm notice
waybill-0.1.0.tgz
```
README.md is included in the tarball; no build scripts ran and no tarball was written (dry run).

3. Smoke script (`node --input-type=module -e '...'`) importing from `waybill`, asserting the README
seal/open/migrate, handshake (both forms), describe and coded-error flows:
```
SMOKE OK: README seal/open/migrate + handshake + describe + coded-error flows all passed
```
Two earlier attempts of this smoke failed on *my own* expectations: I expected a current-version v2
envelope to gain the v2 `locale` migration (migrations only run for older envelopes) and expected the
error text "version 1" while the protocol declares version 2. Both assertions were corrected; neither
failure indicated a library defect. No `src/` files changed in this round.

Behavior unchanged: all 55 original tests still pass; the count is 58 because three regression tests
were added (handshake PLAN form, deep/shared JSON payloads, hostile `toString` error codes). Existing
handshake expectations were extended with the new `missing`/`extra` alias fields.

## Final summary

Real defects found and fixed: **3**
1. Round 1 — `handshake` did not implement `PLAN.md`'s capability-array signature/output field names.
2. Round 2 — JSON-safe payloads deeper than 64 levels were falsely rejected by `seal`/`open`.
3. Round 4 — `seal` threw uncoded errors for hostile `type`/`version` values with a throwing `toString()`.

Additional non-defect work: Round 6 hoisted a pure helper (behavior-preserving); Round 7 created the
missing `README.md` and verified all runnable examples. The accidental `npm install` executed by the
first README verifier was fully reverted (package.json restored, `node_modules/` and `package-lock.json`
removed). Rounds 3, 5 and 7 found no code defects.

Final test counts: **58 tests, 58 pass, 0 fail, 0 skipped** (`npm test`, Node v26.12.0).
