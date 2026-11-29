import { defineMessage, validateDefinition } from './definition.js';

export const WAYBILL_MARK = '__waybill';

let idCounter = 0;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function errorMessage(err) {
  try {
    if (isObject(err) && 'message' in err) return String(err.message);
    return String(err);
  } catch {
    return 'unknown error';
  }
}

function safeString(value) {
  try {
    return String(value);
  } catch {
    return '[unprintable]';
  }
}

function codedError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

// Iterative walk: no arbitrary depth cap (JSON.stringify handles far deeper
// structures than the old limit of 64) and no risk of recursion overflow.
function classifyJsonValue(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value !== 'object') return false;
  return null; // an object still needs to be traversed
}

function makeJsonFrame(value) {
  const isArray = Array.isArray(value);
  if (!isArray) {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return null;
  }
  const items = isArray ? value : Object.values(value);
  return { value, items, index: 0 };
}

function isJsonSafe(root) {
  const rootKind = classifyJsonValue(root);
  if (rootKind !== null) return rootKind;

  const rootFrame = makeJsonFrame(root);
  if (!rootFrame) return false;

  const visiting = new Set([root]);
  const stack = [rootFrame];
  while (stack.length > 0) {
    const frame = stack[stack.length - 1];
    if (frame.index >= frame.items.length) {
      visiting.delete(frame.value);
      stack.pop();
      continue;
    }
    const child = frame.items[frame.index++];
    const kind = classifyJsonValue(child);
    if (kind === false) return false;
    if (kind === true) continue;
    if (visiting.has(child)) return false; // cycle on the current path
    const childFrame = makeJsonFrame(child);
    if (!childFrame) return false;
    visiting.add(child);
    stack.push(childFrame);
  }
  return true;
}

function jsonSafe(value) {
  try {
    return isJsonSafe(value);
  } catch {
    return false;
  }
}

function readOnlyMap(entries) {
  const map = new Map(entries);
  for (const method of ['set', 'delete', 'clear']) {
    Object.defineProperty(map, method, {
      value() {
        throw new TypeError('protocol.types is read-only');
      },
    });
  }
  return Object.freeze(map);
}

function makeId(options) {
  if (options.id !== undefined && options.id !== null) {
    try {
      const id = String(options.id);
      if (id.length > 0) return id;
    } catch {}
  }
  return `${Date.now().toString(36)}-${(idCounter++).toString(36)}`;
}

export function createProtocol(input) {
  if (!isObject(input)) throw new TypeError('createProtocol: expected an options object');

  const { messages, version } = input;
  if (!Array.isArray(messages) || messages.length === 0) {
    throw new TypeError('createProtocol: messages must be a non-empty array');
  }

  const definitions = messages.map((candidate, index) => {
    const errors = validateDefinition(candidate);
    if (errors.length > 0) {
      throw new TypeError(`createProtocol: messages[${index}]: ${errors.join('; ')}`);
    }
    return defineMessage(candidate);
  });

  if (version !== undefined && (!Number.isInteger(version) || version < 1)) {
    throw new TypeError('createProtocol: version must be a positive integer');
  }
  const protocolVersion = version === undefined
    ? Math.max(...definitions.map((def) => def.version))
    : version;

  const types = new Map();
  for (const def of definitions) {
    if (def.version > protocolVersion) {
      throw new TypeError(
        `createProtocol: type "${def.type}" defines version ${def.version} above protocol version ${protocolVersion}`,
      );
    }
    let versions = types.get(def.type);
    if (!versions) {
      versions = new Map();
      types.set(def.type, versions);
    }
    if (versions.has(def.version)) {
      throw new TypeError(
        `createProtocol: duplicate definition for type "${def.type}" version ${def.version}`,
      );
    }
    versions.set(def.version, def);
  }

  for (const [type, versions] of types) {
    for (let v = 1; v <= protocolVersion; v++) {
      const def = versions.get(v);
      if (!def) {
        throw new TypeError(
          `createProtocol: type "${type}" needs a definition at version ${v} (contiguous chain 1..${protocolVersion})`,
        );
      }
      if (v > 1 && typeof def.migrate !== 'function') {
        throw new TypeError(
          `createProtocol: type "${type}" version ${v} needs a migrate function`,
        );
      }
    }
  }

  const rawCapabilities = input.capabilities === undefined ? [] : input.capabilities;
  if (!Array.isArray(rawCapabilities)) {
    throw new TypeError('createProtocol: capabilities must be an array');
  }
  const seen = new Set();
  const capabilities = [];
  for (const capability of rawCapabilities) {
    if (typeof capability !== 'string' || capability.length === 0) {
      throw new TypeError('createProtocol: capabilities must be non-empty strings');
    }
    if (seen.has(capability)) {
      throw new TypeError(`createProtocol: duplicate capability "${capability}"`);
    }
    seen.add(capability);
    capabilities.push(capability);
  }

  return Object.freeze({
    version: protocolVersion,
    capabilities: Object.freeze(capabilities),
    types: readOnlyMap([...types].map(([type, versions]) => [type, readOnlyMap(versions)])),
  });
}

export function seal(protocol, type, payload, options = {}) {
  const types = isObject(protocol) ? protocol.types : null;
  if (!(types instanceof Map)) throw codedError('BAD_ENVELOPE', 'seal: invalid protocol');

  const versions = types.get(type);
  if (!(versions instanceof Map)) {
    throw codedError('UNKNOWN_TYPE', `seal: unknown message type "${safeString(type)}"`);
  }

  const opts = isObject(options) ? options : {};
  const v = opts.version === undefined ? protocol.version : opts.version;
  if (!Number.isInteger(v) || v < 1) {
    throw codedError('BAD_VERSION', `seal: version ${safeString(v)} is not a positive integer`);
  }
  const def = versions.get(v);
  if (!def) {
    throw codedError('BAD_VERSION', `seal: type "${String(type)}" has no version ${v}`);
  }

  let encoded;
  try {
    encoded = def.encode(payload);
  } catch (err) {
    throw new Error(
      `seal: encode failed for ${String(type)}@${v}: ${errorMessage(err)}`,
      { cause: err },
    );
  }
  if (!jsonSafe(encoded)) {
    throw codedError('BAD_PAYLOAD', `seal: encoded payload for ${String(type)}@${v} is not JSON-safe`);
  }

  return {
    [WAYBILL_MARK]: 1,
    type: def.type,
    v,
    payload: encoded,
    id: makeId(opts),
  };
}

export function open(protocol, envelope) {
  const fail = (code, message) => ({ ok: false, code, message });

  try {
    if (!isObject(envelope)) return fail('BAD_ENVELOPE', 'open: envelope must be an object');
    if (envelope[WAYBILL_MARK] !== 1) {
      return fail('BAD_ENVELOPE', 'open: missing or invalid waybill marker');
    }

    const type = envelope.type;
    if (typeof type !== 'string' || type.length === 0) {
      return fail('BAD_ENVELOPE', 'open: envelope.type must be a non-empty string');
    }
    const types = isObject(protocol) ? protocol.types : null;
    if (!(types instanceof Map)) return fail('BAD_ENVELOPE', 'open: invalid protocol');
    const versions = types.get(type);
    if (!(versions instanceof Map)) {
      return fail('UNKNOWN_TYPE', `open: unknown message type "${type}"`);
    }

    const v = envelope.v;
    const protocolVersion = protocol.version;
    if (!Number.isInteger(protocolVersion) || protocolVersion < 1) {
      return fail('BAD_ENVELOPE', 'open: invalid protocol version');
    }
    if (!Number.isInteger(v)) return fail('BAD_VERSION', 'open: envelope.v must be an integer');
    if (v < 1) return fail('BAD_VERSION', 'open: envelope.v must be at least 1');
    if (v > protocolVersion) {
      return fail('FUTURE_VERSION', `open: version ${v} exceeds protocol version ${protocolVersion}`);
    }
    const def = versions.get(v);
    if (!def) return fail('BAD_VERSION', `open: type "${type}" has no version ${v}`);

    if (!Object.prototype.hasOwnProperty.call(envelope, 'payload')) {
      return fail('BAD_PAYLOAD', 'open: envelope.payload is missing');
    }
    if (!jsonSafe(envelope.payload)) {
      return fail('BAD_PAYLOAD', 'open: envelope.payload is not JSON-safe');
    }

    let current;
    try {
      current = def.decode(envelope.payload);
    } catch (err) {
      return fail('BAD_PAYLOAD', `open: decode failed for ${type}@${v}: ${errorMessage(err)}`);
    }

    for (let step = v; step < protocolVersion; step++) {
      const to = versions.get(step + 1);
      const migrate = to && to.migrate;
      if (typeof migrate !== 'function') {
        return fail(
          'MIGRATION_FAILED',
          `open: missing migration from ${step} to ${step + 1} for type "${type}"`,
        );
      }
      try {
        current = migrate(current);
      } catch (err) {
        return fail(
          'MIGRATION_FAILED',
          `open: migration from ${step} to ${step + 1} failed for ${type}: ${errorMessage(err)}`,
        );
      }
    }

    if (!jsonSafe(current)) {
      return fail('BAD_PAYLOAD', `open: migrated payload for ${type} is not JSON-safe`);
    }
    return { ok: true, type, v, payload: current };
  } catch (err) {
    return fail('BAD_ENVELOPE', `open: ${errorMessage(err)}`);
  }
}

export function describe(protocol) {
  const types = [];
  for (const [type, versions] of protocol.types) {
    types.push({ type, versions: [...versions.keys()].sort((a, b) => a - b) });
  }
  return {
    version: protocol.version,
    types,
    capabilities: [...protocol.capabilities],
  };
}
