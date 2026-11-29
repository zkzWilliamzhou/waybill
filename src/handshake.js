function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

function usefulCapabilities(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item) => typeof item === 'string' && item.length > 0);
}

// PLAN.md specifies handshake(localCapabilities, remoteCapabilities): bare arrays.
// The object form { version, capabilities } is also accepted so a version can be
// negotiated. Mixing the two shapes is invalid: a bare list carries no version.
function capabilitiesOf(party) {
  if (Array.isArray(party)) return usefulCapabilities(party);
  return isObject(party) ? usefulCapabilities(party.capabilities) : [];
}

function versionOf(party) {
  return Array.isArray(party) || !isObject(party) ? undefined : party.version;
}

export function handshake(local, remote) {
  const bothLists = Array.isArray(local) && Array.isArray(remote);
  const bothParties = isObject(local) && isObject(remote);
  const wellFormed = bothLists || bothParties;

  const localVersion = versionOf(local);
  const remoteVersion = versionOf(remote);
  const versionsAgree = isPositiveInteger(localVersion) && isPositiveInteger(remoteVersion);
  const ok = wellFormed && (bothLists || versionsAgree);

  const localCapabilities = capabilitiesOf(local);
  const remoteCapabilities = capabilitiesOf(remote);
  const localSet = new Set(localCapabilities);
  const remoteSet = new Set(remoteCapabilities);

  const onlyLocal = localCapabilities.filter((capability) => !remoteSet.has(capability));
  const onlyRemote = remoteCapabilities.filter((capability) => !localSet.has(capability));

  return {
    ok,
    agreedVersion: ok && versionsAgree ? Math.min(localVersion, remoteVersion) : null,
    common: localCapabilities.filter((capability) => remoteSet.has(capability)),
    onlyLocal,
    onlyRemote,
    // PLAN.md names for the same partitions, kept as first-class fields.
    missing: onlyLocal,
    extra: onlyRemote,
  };
}
