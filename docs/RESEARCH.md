# Waybill — Prior Art Research

Research date: 2026-11-29. Scope: the Waybill project directory only. Question investigated: **does any library already provide all three of (V) version negotiation, (M) explicit migration chains for message payload shapes, and (C) capability handshake over a structured-clone transport, as a reusable protocol layer?**

## Method and limitations

- Package evidence was taken from the npm registry JSON endpoints (`https://registry.npmjs.org/<pkg>` for the published README and `/latest` for metadata). Per the task brief, npmjs.com HTML returns 403, so registry JSON was used instead.
- `raw.githubusercontent.com` requests timed out in this environment; where a GitHub repo mattered, the repo page was fetched through `https://github.com/...` instead.
- Web searches were run; a search result was **not** treated as evidence unless the underlying page or registry entry was also fetched. Search-result-only leads are marked as such.
- The published `postwire@0.1.0` tarball was downloaded from the registry and its type declarations and JS inspected; this surfaced facts absent from its README.

Evaluation keys used below: **V** = version negotiation (two sides agree on a version), **M** = explicit ordered migration chain for payload shapes, **C** = capability handshake over a structured-clone transport. "Partial" means the library has something adjacent (e.g. a strict version check or an app-defined method named `version`) but not the Waybill behaviour.

## Required candidates

| Library | What it actually covers (from fetched material) | V | M | C | Gap relative to Waybill |
|---|---|---|---|---|---|
| `comlink` | ES6-Proxy RPC over `postMessage`-like endpoints; arguments/returns are copied by structured clone, with transfer handlers for non-cloneable values; `windowEndpoint()` for iframes. The wire protocol is RPC messages; no version field, no payload migrations, no capability exchange. | No | No | No | Connects calls, not releases. Two Comlink peers built from different code shapes still "work" until a call fails at runtime. |
| `osra` | Typed, ergonomic RPC for workers; supports structured-clone and JSON transport modes, origin restriction, transferables. The README's `type PeerApi = { version: () => string }` is an **application-defined RPC method**, not protocol version negotiation. | No (adjacent only) | No | No | Same evolution gap as Comlink; the word "version" appears only as a user API example. |
| `@sandwich/postwire` | **Not found.** The registry URL `https://registry.npmjs.org/@sandwich%2Fpostwire` returned HTTP 404. An npm search for `postwire` returns an unrelated-to-that-scope package named `postwire` (next row). | — | — | — | The scoped name in the brief does not exist on npm. |
| `postwire` (unscoped, v0.1.0) | Closest of the required candidates. README: reliable ordered stream abstraction over any `postMessage` boundary with backpressure, four endpoint adapters, structured-clone fallback, `await channel.capabilityReady`. Published declarations/JS: a `CAPABILITY` frame is exchanged once at channel open with `protocolVersion` and flags `sab`, `transferableStreams`, `multiplex`; flags are combined by logical AND (both sides must advertise). **But** the shipped code hard-codes `protocolVersion: 1` and rejects anything else with `StreamError{code:'PROTOCOL_MISMATCH'}`; it does not negotiate across a version range. No migration code appeared in the published type declarations or implementation bundle. | Partial (pin + mismatch rejection) | No | Yes (transport feature flags) | Version diversity is treated as an error; there is no per-message version or chain that lifts an old payload to a new shape. Capabilities describe transport features, not application capability sets. |
| `superjson` | Serializes JavaScript values to a JSON-compatible `{ json, meta }` pair so extended types survive a JSON boundary. No transport, no version negotiation, no migrations, no capability handshake. | No | No | No | Solves type fidelity in serialization, not protocol evolution. |
| `protobufjs` | Protocol Buffers for JS/TS: binary wire format, reflection or static codegen, `verify`/`fromObject`/`toObject`, ProtoJSON. The protobuf language guide defines field-number discipline, reserved numbers/names, unknown fields, and "wire-safe / wire-compatible" schema changes — real schema-evolution rules. None of that is a JS-side migration chain for a `postMessage` payload, and there is no version handshake. | No (compatibility rules, not negotiation) | No (schema rules, not executable chain) | No | Binary schema and CLI/codegen infrastructure; Waybill is a thin envelope layer over structured clone with caller-supplied codecs. |
| `capnp-ts` | Strongly typed Cap'n Proto for browser and Node; fetched README shows `new capnp.Message(buffer, false).getRoot(MyStruct)`. No evidence in the fetched material of postMessage version negotiation, payload migration chains, or a capability handshake. | No | No | No | A typed binary message format; it does not define the deploy-time envelope/handshake behaviour. |
| `json-type` | Utility that reports whether a value is object / array / JSON / GeoJSON / TopoJSON. Unrelated to messaging. | No | No | No | Name collision only. |
| `@fliidotdev/protocols` | Shared TypeScript message definitions and handler interfaces for one platform. Its README has a "Versioning Strategy" section (semantic bumps for breaking/additive changes) and asks contributors to "write migration notes for breaking changes" — prose policy, not runtime code. | No | No (documentation only) | No | Platform-specific static contracts; no runtime envelope, negotiation, or executable migration. |
| `zod` | TypeScript-first schema declaration and validation with static inference; `parse()` throws `ZodError`. | No | No | No | A validator Waybill callers could use inside `encode`/`decode`; Waybill explicitly keeps validation caller-supplied. Complementary, not competing. |

## Closer matches surfaced by the searches

| Library | What it actually covers (fetched) | Relation to Waybill |
|---|---|---|
| `@highnoteplatform/protocol` | SDK↔iframe protocol: every message flows through a versioned envelope carrying protocol version, instance ID, timestamp; `HANDSHAKE_INIT` / `HANDSHAKE_ACK` exchange versions; payloads validated with Valibot. `parseEnvelope` **rejects** envelopes whose protocol version does not match; no migration is described. | Has V (declaration/check) and a handshake shape, but no migration chain and no negotiation to a mutually supported version; specific to one vendor's iframe SDK. |
| `@shapeshift-labs/frontier-migrations` | `createVersionedEnvelope('1', data)` plus `createMigrationRegistry({ currentVersion: '3', migrations: [...] })` with explicit one-step rules `1→2`, `2→3`; registry "plans deterministic version paths and throws on missing, cyclic, or ambiguous chains"; `migrate()` returns `{ data, report }`. | Strongest evidence that **M exists elsewhere**. It targets durable snapshots / import boundaries (IndexedDB, CRDT state, plugin payloads), not postMessage envelopes, and has no capability handshake. |
| `@mythwork/protocol` | Spec-first host↔inner-app postMessage protocol: handshake constants (`OC_PING`, `OC_INIT`), structured-clone-able envelopes, typed method/event map. Its README states verbatim: "There is no version negotiation on the wire. `oc-init` carries no version field; `PROTOCOL_VERSION = 1` is exported for documentation only." | Concrete example of a modern postMessage protocol with a handshake but no versioning — the gap Waybill fills. |
| `jrpc` (GitHub repo `vphantom/js-jrpc`) | JSON-RPC 2.0 extension; `remote.upgrade()` performs a capability handshake using `system.listComponents([mine])`; after a successful upgrade, calls to methods the peer did not disclose fail locally. Streaming/bidirectional; JSON text over WebSocket etc. | Capability handshake exists elsewhere (C), but no payload version migration; JSON-RPC transport, not structured clone. |
| `postmate` | Promise-based parent↔iframe library with a "secure two-way parent <-> child handshake, with message validation" (origin, type, mime-type checked against handshake data). | Handshake means identity/origin binding, not version/capability negotiation. |
| `@livechat/postmessage` | Custom frame protocol with distinct frame types including "handshake"; both sides get a promise that resolves after handshake. | No version negotiation or payload migration in the fetched README. |
| `@kehto/shell` | iframe app shell: `shell.ready` / `shell.init` capability handshake, `buildShellCapabilities()`, NAP envelope routing/filtering, and retained v1.1 migration exports. | Real capability/migration work, but embedded in one app platform's shell, not a generic reusable postMessage protocol layer. |
| `@modelcontextprotocol/sdk` | MCP TypeScript SDK with capability negotiation and protocol versions as part of the MCP spec, over its own transports. | Shows the pattern at protocol-spec scale; not a drop-in envelope+migration layer for arbitrary structured-clone ports. |
| `@lynxship/lynx-realtime`, `@lokascript/intent` | Registry READMEs show versioned envelopes (`{ v: 1, type, id, payload }`, `toEnvelopeJSON(node, { version: '1.2', ... })`). No migration chain or capability handshake was found in the fetched READMEs. | Further examples of app-specific versioned envelopes, confirming the brief's "closest matches are app-specific" assessment. |

## The exact gap Waybill occupies

None of the fetched sources combines all of the following in one reusable, dependency-free layer for arbitrary structured-clone ports:

1. **Named, per-message versions** in a JSON-safe envelope (`{ __waybill: 1, type, v, payload, id }`) — rather than a single global protocol version pinned or rejected on mismatch.
2. **An explicit, contiguous migration chain** that lifts an old payload step by step to the protocol's current version, with validation that the chain exists before accepting the message (rejecting gaps, future versions, unknown types).
3. **A capability handshake** that returns `{ agreedVersion, common, missing, extra }` and never selects a version neither side supports — rather than only feature-flag ANDing or identity/origin binding.
4. **Safe decoding of hostile input with coded errors** instead of thrown exceptions.

Positioning: Waybill sits **below** RPC/stream libraries (Comlink, osra, postwire) and **above** the raw `postMessage`/`MessagePort` transport. It is not a binary schema (protobuf/Cap'n Proto), not a validator (Zod), not an RPC framework, and not tied to an iframe SDK or a vendor platform. Its own non-goals (no proxies, no function passing, no streaming, no caller-independent validation, no crypto) deliberately leave those layers alone.

## Honest statement about the individual pieces

The three ingredients are **not novel individually**:

- **Versioning of envelopes is common.** `@highnoteplatform/protocol`, `@lynxship/lynx-realtime`, `@lokascript/intent`, and `@mythwork/protocol` all define versioned or version-marked message envelopes; protobuf defines a whole compatibility discipline around field numbers and reserved values.
- **Explicit migration chains exist.** `@shapeshift-labs/frontier-migrations` ships `createVersionedEnvelope`, a migration registry with `from`/`to` steps and deterministic path planning, applied to stored and imported state. Cap'n Proto and Protobuf ecosystems also have long-standing schema-evolution practices (documented for protobuf in the fetched language guide).
- **Capability handshakes exist.** `postwire` exchanges a `CAPABILITY` frame at channel open; `jrpc` has `remote.upgrade()` with method disclosure; MCP negotiates capabilities and versions; `postmate` and `@livechat/postmessage` have handshakes (for identity/connection setup).
- **Structured-clone transports are already abstracted** by Comlink, osra, and postwire.

What was **not found** in the material fetched is a single *general-purpose* library that puts per-message versioning + executable payload migration chains + capability/version negotiation + safe coded rejection into the envelope layer for any structured-clone transport. That is the narrow intersection Waybill claims — a claim about combination and generality, not about inventing any one primitive. Absence of evidence here is limited to the sources listed below, not proof that no such library exists anywhere.

## Searches run

1. `comlink postMessage RPC version negotiation migration capability handshake`
2. `schema evolution postMessage javascript message version migration worker protocol`
3. `capability handshake javascript library structured clone postMessage negotiation`
4. `"capability handshake" javascript library worker postMessage version negotiation`
5. `"version negotiation" postMessage envelope protocol javascript migration`
6. `npm library "versioned envelope" postMessage migration chain worker protocol zero dependency`

## URLs actually fetched

npm registry metadata / published READMEs:

- `https://registry.npmjs.org/comlink` , `https://registry.npmjs.org/comlink/latest`
- `https://registry.npmjs.org/osra` , `https://registry.npmjs.org/osra/latest`
- `https://registry.npmjs.org/@sandwich%2Fpostwire` (404)
- `https://registry.npmjs.org/-/v1/search?text=postwire&size=20`
- `https://registry.npmjs.org/postwire` , `https://registry.npmjs.org/postwire/latest`
- `https://registry.npmjs.org/postwire/-/postwire-0.1.0.tgz` (tarball; `package/dist/index.d.ts` and `package/dist/index.js` inspected)
- `https://registry.npmjs.org/superjson` , `https://registry.npmjs.org/superjson/latest`
- `https://registry.npmjs.org/protobufjs` , `https://registry.npmjs.org/protobufjs/latest`
- `https://registry.npmjs.org/capnp-ts` , `https://registry.npmjs.org/capnp-ts/latest`
- `https://registry.npmjs.org/json-type` , `https://registry.npmjs.org/json-type/latest`
- `https://registry.npmjs.org/@fliidotdev/protocols` , `https://registry.npmjs.org/@fliidotdev/protocols/latest`
- `https://registry.npmjs.org/zod` , `https://registry.npmjs.org/zod/latest`
- `https://registry.npmjs.org/jrpc/latest` , `https://registry.npmjs.org/js-jrpc` (404, wrong package name)
- `https://registry.npmjs.org/postmate`
- `https://registry.npmjs.org/@livechat/postmessage`
- `https://registry.npmjs.org/@modelcontextprotocol/sdk`
- `https://registry.npmjs.org/@kehto/shell`
- `https://registry.npmjs.org/@mythwork/protocol`
- `https://registry.npmjs.org/@highnoteplatform/protocol`
- `https://registry.npmjs.org/@shapeshift-labs/frontier-migrations`
- `https://registry.npmjs.org/@lynxship/lynx-realtime`
- `https://registry.npmjs.org/@lokascript/intent`

Other pages fetched:

- `https://npm.io/package/@mythwork/protocol`
- `https://github.com/vphantom/js-jrpc`
- `https://protobuf.dev/programming-guides/proto3/`

URLs returned by search but **not** independently fetched (not used as evidence): results for PinWright comparison, MCP `PostMessageTransport` docs, AdCP version-negotiation RFC, A2A guides, Selkies docs, and the `lattice` persist README. Websearches also surfaced `npmjs.com/package/...` links, which were replaced with the registry endpoints above.
