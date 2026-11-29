# Waybill — Security Review

## Scope

Reviewed for version 0.1.0 (`package.json`): `src/index.js`, `src/definition.js`, `src/protocol.js`, `src/handshake.js`, `src/cli.js`, and `PLAN.md`. ESM only, Node >= 20, zero runtime dependencies. Not reviewed: tests, README.

The library builds versioned message definitions and protocols, seals JSON-safe payloads into `{__waybill: 1, type, v, payload, id}` envelopes, opens/migrates received envelopes with coded errors, negotiates version/capabilities via `handshake()`, and exposes `waybill describe|check <protocol.json>` CLI commands.

## Threat model

**Trusted:** protocol definitions, `encode`/`decode`/`migrate` functions, capability lists, and the local side of a handshake — all supplied by the application.

**Untrusted:** envelopes received from a `postMessage` peer, arbitrary objects passed to `open()`, `handshake()`, and `validateDefinition()`, and protocol files passed to the CLI. Note that `PLAN.md:19` explicitly states Waybill is **not a validation library**; payload semantics are the caller's responsibility.

**Attacker goals considered:** make `open()` throw instead of returning coded errors; exhaust CPU/memory via deep or shared JSON structures; forge an envelope or capability claim; coerce error strings that leak internals; exploit unbounded protocol version/migration chains.

**What this library does NOT protect against:**

- **No cryptography or signing** (`PLAN.md:20`). `__waybill: 1` is a plain marker any peer can set; capabilities reported in a handshake are claims, not enforced permissions. An attacker who controls a channel can forge any envelope.
- Caller-supplied `encode`/`decode`/`migrate` functions are executed in-process with full privileges. `open()` catches exceptions from them but cannot stop an infinite loop or malicious side effects.
- There is no bound on payload/string size, protocol version, number of messages, or number of migration steps. The depth-64 check in `isJsonSafe` is not a general input-size limit.
- It is not an RPC framework, does not pass functions, and does not authenticate the remote peer (`PLAN.md:17-20`).

## Findings

| ID | Severity | Location | Risk | Mitigation status |
|---|---|---|---|---|
| WB-01 | Medium | `src/protocol.js:76-157`, especially 95-97 and 119-133 | No upper bound on `version`: the contiguous-chain loop `for (let v = 1; v <= protocolVersion; v++)` (120) runs once per version, so a protocol declaring version `1e9` stalls CPU. `Math.max(...definitions.map(...))` (96) spreads the whole message array as arguments, which can throw or exhaust memory for large arrays. The CLI reads such a file from an arbitrary path (`cli.js:76-78`). | **Unmitigated** — only `version < 1` is rejected (92-94). |
| WB-02 | Medium | `src/protocol.js:159-198,240-264` (`def.encode` at 180, `def.decode` at 242, `migrate` at 257) | Definitions may contain arbitrary functions; each migration step is a call into caller code with no sandbox. A hostile or buggy function can loop forever or exfiltrate data. | **Partial** — exceptions are caught and converted to coded errors (181-186,243-245,256-263); execution itself is unrestricted. |
| WB-03 | Medium | `src/protocol.js:3,205-207`; `src/handshake.js:15-31`; `PLAN.md:20` | The `__waybill` marker and handshake capabilities are unauthenticated. Any sender can emit `{"__waybill":1,...}` and any peer can claim capabilities; there is no MAC/signature. | **Unmitigated** — explicit non-goal ("No cryptography, no signing"). |
| WB-04 | Low | `src/handshake.js:9-12,15-17` | `party.capabilities` (10) and `local.version`/`remote.version` (16-17) are plain property reads with no `try/catch`. A hostile party object with a throwing getter escapes as an exception; `open()` is hardened this way but `handshake()` is not. | **Partial** — `capabilitiesOf` checks `Array.isArray` (11) and `isPositiveInteger` checks versions (5-7), but neither guards the property access. |
| WB-05 | Low | `src/protocol.js:26-44` | `isJsonSafe()` deletes each object from `seen` on exit (42), so a DAG with shared sub-objects is re-walked for every reference: a wide/deep shared structure can take exponential time. Strings are accepted without a length cap (27). | **Partial** — recursion depth is capped at 64 (29) and direct cycles are detected (30). |
| WB-06 | Low | `src/protocol.js:11-18,217,228,244,261`; `src/cli.js:100-105,117` | Coded error messages echo the attacker-supplied `type`/`v` and `errorMessage(err)` produced by caller functions (which may include paths or secrets), and CLI errors include filesystem paths. These strings can reach logs or remote peers. | **Partial** — `errorMessage` itself is wrapped in `try/catch` (12-17); no redaction or length cap. |

## Mitigations actually present in the code

- **No exceptions from hostile envelopes:** `open()` wraps its entire body in one `try/catch` and returns `{ok:false, code, message}` (`protocol.js:203-272`); coded errors are created via `codedError()` (20-24).
- **Marker/type/version checks:** marker must be exactly `1` (205-207), `type` must be a non-empty string (209-212), versions must be integers within `[1, protocolVersion]` (220-231), future versions are rejected as `FUTURE_VERSION` (227-229).
- **Payload validation:** presence of own `payload` property is checked with `hasOwnProperty` (233-235); `jsonSafe()` requires finite numbers, plain-object prototypes, no cycles, and depth <= 64 (26-52), applied both before decode (236-238) and after migration (266-268).
- **Migration-chain integrity:** every step must have a function (247-255) and failures are reported as `MIGRATION_FAILED` (256-263); `createProtocol()` enforces contiguous versions 1..N and requires `migrate` functions for versions > 1 (119-133).
- **Definition validation:** `validateDefinition()` checks type pattern, positive-integer version, and function fields (`definition.js:9-31`) inside a `try/catch` (43-49); `createProtocol()` rejects duplicate types/versions and duplicate/invalid capabilities (`protocol.js:99-150`).
- **Defensive error extraction:** `errorMessage()` catches throwing `message` getters/toString and falls back to `'unknown error'` (`protocol.js:11-18`).
- **Read-only protocol:** `readOnlyMap()` replaces `set`/`delete`/`clear` with throwing stubs and freezes maps (`protocol.js:54-64`); the protocol object is frozen (152-156).
- **CLI safety:** `check` reports validation errors as JSON with exit code 1 instead of throwing (`cli.js:96-121`); read/parse failures are caught (97-107).

## Residual risks

WB-01 (unbounded protocol version and message count) is the most important residual risk for a CLI that processes untrusted protocol files; WB-02/WB-03 reflect the deliberate absence of a sandbox and of any authentication — envelopes and capabilities can be forged, and migration functions execute with full privileges. WB-04 means `handshake()` is less defensive than `open()`, WB-05 allows exponential work on shared JSON structures, and WB-06 permits uncapped diagnostic strings. Do not rely on Waybill for authenticity, confidentiality, or payload validation beyond JSON safety.

## Reporting

Please report suspected vulnerabilities privately through this repository's private security-advisory / vulnerability-reporting facility, or via the maintainer contact published with the repository. Do not open a public issue for an exploitable bug. Include the affected version, a minimal reproduction (envelope and/or protocol JSON), Node version, and the impact you observed.
