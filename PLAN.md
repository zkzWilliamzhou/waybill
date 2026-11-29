# Waybill — PLAN

## One-line description
A version-negotiated message protocol for `postMessage` boundaries: messages carry versions, receivers migrate old payloads through an explicit chain, and both sides handshake on capabilities before exchanging data.

## Why
RPC libraries (`comlink`, `osra`, `postwire`) make calls look local but do not solve protocol evolution. When a Worker and a page ship different releases during a deploy, messages silently change shape. Closest matches found are app-specific versioned envelopes, not a reusable library.

## Goals / acceptance criteria
- `defineMessage({ type, version, encode?, decode?, migrate? })` builds a message definition.
- `createProtocol({ messages, version, capabilities })` builds a protocol; rejects duplicate types, non-contiguous versions, and migrations that are not functions.
- `seal(protocol, type, payload, options)` → JSON-safe `{ __waybill: 1, type, v, payload, id }`; validates payload via `encode`.
- `open(protocol, envelope)` → `{ type, v, payload }` migrated to the protocol's current version; rejects unknown types, future versions, gaps in the migration chain, and malformed envelopes with coded errors (no thrown exceptions from hostile data).
- `handshake(localCapabilities, remoteCapabilities)` → `{ agreedVersion, common, missing, extra }`; version negotiation never selects a version neither side supports.
- Zero deps, Node >= 20 ESM, browser-compatible, `node --test` passes.

## Non-goals
- Not an RPC framework; no proxies, no function passing, no streaming.
- Not a validation library; `encode`/`decode` are supplied by the caller.
- No cryptography, no signing.

## Workflow
research → development → testing → security → performance → 8 review rounds → architecture change only after behavior is proven unchanged.
