// Append only: challenge links identify a practice city by its row number.
// Use the existing CC0 city tiles and Natural Earth polygons, offline.
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { countryAt, distanceKm, prepareCountries } from '../src/geo.js';
import { LOCATIONS } from '../src/locations.js';
import { FEATURES } from '../src/features.js';
import { NEWS } from '../src/news.js';
import { placeKey } from '../src/rotation.js';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const file = 'src/practice.json';
const rows = existsSync(file) ? read(file) : [];
prepareCountries(read('public/data/countries-50m.geojson'));
const tiles = 'public/data/cities/';
const towns = readdirSync(tiles).filter(x => x.endsWith('.json')).sort()
  .flatMap(x => read(tiles + x)).sort((a, b) => b[3] - a[3]);
const used = [...LOCATIONS, ...FEATURES, ...NEWS, ...rows.map(([name, lat, lng]) => ({ name, lat, lng }))];
const names = new Set(used.map(x => placeKey(x.name.split(',')[0])));
for (const [name, lat, lng, pop] of towns) {
  if (rows.length >= 2000) break;
  if (!name || names.has(placeKey(name)) || /district|county|borough|oblast|municipality|prefecture|province/i.test(name)) continue;
  if (used.some(p => Math.abs(p.lat - lat) < 0.23 && distanceKm(lat, lng, p.lat, p.lng) < 25)) continue;
  const country = countryAt(lat, lng);
  if (!country) continue;
  names.add(placeKey(name));
  used.push({ name, lat, lng });
  rows.push([name, lat, lng, country.name, country.continent, pop]);
}
writeFileSync(file, '[\n' + rows.map(r => JSON.stringify(r)).join(',\n') + '\n]\n');
console.log(rows.length, 'practice cities');
