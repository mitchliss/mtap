import { combineDays, ownerKey } from './history.js';
// Local redundancy only. No identifiers in cookies, tracking URLs or shared scores.
let database;
const keys = ['social.active', 'social.players', 'history', 'historyOwner', 'dailyProgress'];
const pending = new Map();
const prefix = 'marctap.';

export function remember(key, raw) {
  if (!keys.includes(key)) return;
  if (!database) { pending.set(key, raw); return; }
  try {
    database.transaction('backup', 'readwrite').objectStore('backup').put(raw, key);
  } catch { /* localStorage remains the primary store */ }
}

export async function restoreMemory() {
  if (!globalThis.indexedDB) return;
  await new Promise(resolve => {
    let expired = false;
    const timer = setTimeout(() => { expired = true; resolve(); }, 1500);
    const done = () => { clearTimeout(timer); resolve(); };
    const req = indexedDB.open('mtap-player', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('backup');
    req.onerror = done;
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('backup');
      const backup = new Map();
      for (const key of keys) {
        const read = tx.objectStore('backup').get(key);
        read.onsuccess = () => { if (read.result) backup.set(key, read.result); };
      }
      tx.onabort = done;
      tx.oncomplete = () => {
        if (expired) { db.close(); return; }
        try {
          const local = key => pending.get(key) ?? localStorage.getItem(prefix + key);
          const prior = ownerKey(JSON.parse(backup.get('historyOwner') || 'null'));
          const current = ownerKey(JSON.parse(local('historyOwner') || 'null'));
          const active = ownerKey(JSON.parse(local('social.active') || 'null'));
          const primary = current || prior || active;
          // If the primary metadata disappeared, the backup owner takes
          // precedence over whoever happens to be playing now.
          if (backup.has('social.players') && local('social.players')) {
            const players = JSON.parse(local('social.players'));
            for (const [id, old] of Object.entries(JSON.parse(backup.get('social.players')))) {
              if (!old?.isLocal || Object.hasOwn(Object.prototype, id)) continue;
              const recent = players[id];
              players[id] = { ...old, ...recent, isLocal: true, results: { ...old.results, ...recent?.results } };
            }
            localStorage.setItem(prefix + 'social.players', JSON.stringify(players));
          }
          if (primary && !current) localStorage.setItem(prefix + 'historyOwner', JSON.stringify(primary));
          if (backup.has('history') && local('history') && prior && primary) {
            const merged = combineDays(JSON.parse(local('history')), primary,
              JSON.parse(backup.get('history')), prior);
            const raw = JSON.stringify(merged);
            localStorage.setItem(prefix + 'history', raw);
            pending.set('history', raw);
          }
          for (const key of keys) {
            const raw = local(key);
            if (raw !== null) pending.set(key, raw);
            else if (backup.has(key)) {
              if (key === 'dailyProgress' && prior !== primary) continue;
              if (key === 'history' && prior !== primary) {
                const recovered = combineDays({}, primary, JSON.parse(backup.get(key)), prior);
                const restored = JSON.stringify(recovered);
                localStorage.setItem(prefix + key, restored);
                pending.set(key, restored);
              } else localStorage.setItem(prefix + key, backup.get(key));
            }
          }
        } catch { /* Never replace a backup with a failed recovery. */ done(); db.close(); return; }
        database = db;
        for (const [key, raw] of pending) remember(key, raw);
        pending.clear();
        done();
      };
    };
  }).catch(() => {});
}
