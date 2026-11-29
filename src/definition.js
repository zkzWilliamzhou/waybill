const TYPE_PATTERN = /^[a-z][a-z0-9._-]*$/i;

const identity = (value) => value;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function collectErrors(def) {
  if (!isObject(def)) return ['definition must be a non-null object'];

  const errors = [];
  const { type, version, encode, decode, migrate } = def;

  if (typeof type !== 'string' || !TYPE_PATTERN.test(type)) {
    errors.push('type must be a non-empty string matching /^[a-z][a-z0-9._-]*$/i');
  }
  if (!Number.isInteger(version) || version < 1) {
    errors.push('version must be a positive integer');
  }
  if (encode !== undefined && typeof encode !== 'function') {
    errors.push('encode must be a function');
  }
  if (decode !== undefined && typeof decode !== 'function') {
    errors.push('decode must be a function');
  }
  if (migrate !== undefined && migrate !== null && typeof migrate !== 'function') {
    errors.push('migrate must be a function or null');
  }
  return errors;
}

export function defineMessage(input) {
  const errors = collectErrors(input);
  if (errors.length > 0) {
    throw new TypeError(`defineMessage: ${errors.join('; ')}`);
  }
  const { type, version } = input;
  const { encode = identity, decode = identity, migrate = null } = input;
  return Object.freeze({ type, version, encode, decode, migrate });
}

export function validateDefinition(def) {
  try {
    return collectErrors(def);
  } catch (err) {
    return ['definition could not be inspected'];
  }
}
