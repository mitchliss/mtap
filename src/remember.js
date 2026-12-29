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
      for (const key of keys) {
        const read = tx.objectStore('backup').get(key);
        read.onsuccess = () => {
          if (expired || pending.has(key)) return;
          try {
            const local = localStorage.getItem(prefix + key);
            if (local !== null) pending.set(key, local);
            else if (read.result) localStorage.setItem(prefix + key, read.result);
          } catch { /* storage may be restricted */ }
        };
      }
      tx.onabort = done;
      tx.oncomplete = () => {
        database = db;
        for (const [key, raw] of pending) remember(key, raw);
        pending.clear();
        done();
      };
    };
  }).catch(() => {});
}
