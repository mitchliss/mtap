// Numeric keys belong to the primary profile of the *source* store.
// A phone can have a different primary player from its backup.
export function ownerKey(name) {
  if (typeof name !== 'string') return '';
  const id = name.trim().toLowerCase();
  return /^(someone|guest|anonymous)$/.test(id) ? '' : id;
}

export function combineDays(local, primary, incoming, source, only = '') {
  const merged = { ...local };
  const seen = new Set();
  function parse(key, fallback) {
    const match = /^(?:(.+)\|)?([1-9]\d*)$/.exec(key);
    if (!match) return null;
    const player = ownerKey(match[1] || fallback);
    return player ? { player, day: match[2], id: player + '|' + match[2] } : null;
  }
  for (const key of Object.keys(local)) {
    const row = parse(key, primary);
    if (row) seen.add(row.id);
  }
  for (const [key, record] of Object.entries(incoming || {})) {
    const row = parse(key, source);
    if (!row || (only && row.player !== only) || !Array.isArray(record?.rounds)) continue;
    if (seen.has(row.id)) continue;
    merged[row.player === primary ? row.day : row.id] = record;
    seen.add(row.id);
  }
  return merged;
}
