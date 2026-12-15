// One cooldown for every newly dealt answer, even if its spelling, category,
// or news headline changes. The first 147 puzzles are frozen in the deal oracle.
import { distanceKm } from './geo.js';
import { LOCATIONS } from './locations.js';
import { FEATURES } from './features.js';
import { NEWS } from './news.js';

export const STRICT_START = 148;
export const YEAR_WINDOW = 365;
export const placeKey = name => name.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export function samePlace(a, b) {
  return placeKey(a.name) === placeKey(b.name) ||
    (Math.abs(a.lat - b.lat) < 0.05 && distanceKm(a.lat, a.lng, b.lat, b.lng) < 5);
}

// Cache the small list of aliases per place. Include news even if "force" is
// set. Never use a future entry to cluster two different past locations.
const aliases = new Map();
const catalog = [...LOCATIONS, ...FEATURES, ...NEWS];
const keyed = new Map();
for (const loc of catalog) {
  const key = placeKey(loc.name);
  if (!keyed.has(key)) keyed.set(key, []);
  keyed.get(key).push(loc.name);
}
export function blockedNames(recent) {
  const blocked = new Set();
  for (const loc of recent) {
    if (!aliases.has(loc.name)) {
      const near = catalog.filter(x => Math.abs(x.lat - loc.lat) < 0.05 && samePlace(loc, x));
      aliases.set(loc.name, [...keyed.get(placeKey(loc.name)), ...near.map(x => x.name)]);
    }
    for (const name of aliases.get(loc.name)) blocked.add(name);
  }
  return blocked;
}

// Append-only list indices. Practice has its own supply, so one device's
// practice history can never alter the shared daily or give away a future clue.
export const practiceFeatures = new Set(FEATURES.slice(0, 173).filter((_, i) => i % 43 === 9));
// Las Vegas Strip (#98) shares a cooldown with LAS. Keep both in daily.
export const practicePoints = new Set(LOCATIONS.slice(0, 2079).filter((_, i) => i % 15 === 8 && i !== 98));
