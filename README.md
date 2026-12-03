# Waybill

> **Install note (2026-12-03):** the unscoped name on the public registry belongs to a different project. This repository is not published there. Source version is 0.1.0. Use the GitHub install command below until the scoped package `@zkzwilliamzhou/waybill` is released.

A version-negotiated message protocol for `postMessage` boundaries. Sealed envelopes carry a type, a
version, a JSON-safe payload and an id; receivers migrate old payloads through an explicit chain; two
realms handshake on capabilities before exchanging data.

Zero dependencies, ESM, Node >= 20, browser-safe library modules (the CLI is Node-only).

## Install

```sh
npm installNone github:zkzWilliamzhou/waybill
```

## Define a protocol and seal a message

```js
import assert from 'node:assert/strict';
import { defineMessage, createProtocol, seal, WAYBILL_MARK } from 'waybill';

const protocol = createProtocol({
  version: 2,
  capabilities: ['trace', 'binary'],
  messages: [
    defineMessage({ type: 'user.created', version: 1 }),
    defineMessage({
      type: 'user.created',
      version: 2,
      migrate: (payload) => ({ ...payload, locale: 'en-US' }),
    }),
  ],
});

const envelope = seal(protocol, 'user.created', { id: 7 }, { id: 'msg-1' });
assert.deepEqual(envelope, {
  [WAYBILL_MARK]: 1,
  type: 'user.created',
  v: 2,
  payload: { id: 7 },
  id: 'msg-1',
});
assert.deepEqual(JSON.parse(JSON.stringify(envelope)), envelope);
console.log(envelope);
```

`seal` accepts an optional `{ version, id }` options object. Use `version` to seal a payload with an
older definition's encoder. Payloads must be JSON-safe; otherwise `seal` throws a coded error
(`BAD_PAYLOAD`, `BAD_VERSION`, `UNKNOWN_TYPE`, `BAD_ENVELOPE`).

## Open and migrate an older envelope

```js
import assert from 'node:assert/strict';
import { defineMessage, createProtocol, seal, open } from 'waybill';

const protocol = createProtocol({
  messages: [
    defineMessage({ type: 'ping', version: 1, encode: (p) => ({ ...p, v1: true }) }),
    defineMessage({ type: 'ping', version: 2, migrate: (p) => ({ ...p, v2: true }) }),
  ],
});

const envelope = seal(protocol, 'ping', { n: 1 }, { version: 1 });
const result = open(protocol, envelope);
assert.deepEqual(result, {
  ok: true,
  type: 'ping',
  v: 1,
  payload: { n: 1, v1: true, v2: true },
});
console.log(result);
```

`open` never throws on hostile data. It returns `{ ok: false, code, message }` instead, with codes
`BAD_ENVELOPE`, `UNKNOWN_TYPE`, `BAD_VERSION`, `FUTURE_VERSION`, `BAD_PAYLOAD` and `MIGRATION_FAILED`.
The `v` in a successful result is the envelope's version; `payload` has already been migrated to the
protocol's current version.

Migrations live on the *destination* version. Every type needs definitions at versions `1..protocol.version`,
and every version above 1 needs a `migrate` function.

## Handshake

```js
import assert from 'node:assert/strict';
import { handshake } from 'waybill';

const objectForm = handshake(
  { version: 3, capabilities: ['trace', 'binary'] },
  { version: 2, capabilities: ['trace', 'stream'] },
);
assert.equal(objectForm.agreedVersion, 2); // always a version both sides declared
assert.deepEqual(objectForm.common, ['trace']);
assert.deepEqual(objectForm.missing, ['binary']); // also available as onlyLocal
assert.deepEqual(objectForm.extra, ['stream']); // also available as onlyRemote

const listForm = handshake(['trace', 'binary'], ['trace', 'stream']);
assert.equal(listForm.agreedVersion, null); // no versions were supplied
assert.deepEqual(listForm.common, ['trace']);
assert.deepEqual(listForm.missing, ['binary']);
console.log(objectForm, listForm);
```

`handshake` takes either two `{ version, capabilities }` objects (to negotiate a version) or two bare
capability arrays (the capabilities-only form). Mixing the two shapes is invalid. Invalid or missing
versions produce `ok: false` and `agreedVersion: null` — a version neither side supports is never chosen.

## Describe a protocol

```js
import { defineMessage, createProtocol, describe } from 'waybill';

const protocol = createProtocol({
  version: 2,
  messages: [
    defineMessage({ type: 'a', version: 1 }),
    defineMessage({ type: 'a', version: 2, migrate: (payload) => payload }),
  ],
  capabilities: ['x'],
});
console.log(JSON.stringify(describe(protocol)));
// {"version":2,"types":[{"type":"a","versions":[1,2]}],"capabilities":["x"]}
```

## Coded errors

```js
import assert from 'node:assert/strict';
import { defineMessage, createProtocol, open, WAYBILL_MARK } from 'waybill';

const protocol = createProtocol({ messages: [defineMessage({ type: 't', version: 1 })] });
const result = open(protocol, { [WAYBILL_MARK]: 1, type: 't', v: 9, payload: {} });
assert.deepEqual(result, {
  ok: false,
  code: 'FUTURE_VERSION',
  message: 'open: version 9 exceeds protocol version 1',
});
console.log(result);
```

## CLI

```sh
printf '%s' '{"version":1,"messages":[{"type":"t","version":1}]}' > /tmp/waybill-protocol.json
node src/cli.js check /tmp/waybill-protocol.json
# {"ok":true}
node src/cli.js describe /tmp/waybill-protocol.json
# {"version":1,"types":[{"type":"t","versions":[1]}],"capabilities":[]}
```

`check` prints `{"ok":true}` or `{"ok":false,"errors":[...]}` to stdout and exits 1 on failure.
`describe` prints a compact JSON summary on success and diagnostics on stderr on failure. In an
installed package, use the `waybill` binary in place of `node src/cli.js`.

## API

- `defineMessage({ type, version, encode?, decode?, migrate? })` → frozen definition. `type` matches
  `/^[a-z][a-z0-9._-]*$/i`; codecs default to identity.
- `validateDefinition(def)` → array of validation messages (never throws).
- `createProtocol({ messages, version?, capabilities? })` → frozen protocol with read-only type maps.
- `seal(protocol, type, payload, options?)` → JSON-safe envelope.
- `open(protocol, envelope)` → `{ ok: true, type, v, payload }` or `{ ok: false, code, message }`.
- `handshake(local, remote)` → `{ ok, agreedVersion, common, missing, extra, onlyLocal, onlyRemote }`.
- `describe(protocol)` → `{ version, types: [{ type, versions }], capabilities }`.
- `WAYBILL_MARK` — the envelope marker key (`"__waybill"`).

## License

MIT
