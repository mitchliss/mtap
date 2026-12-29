import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { NEWS, NEWS_START, newsRollFor, newsEligible } from '../src/news.js';
import { buildChallengePayload, importChallengePayload, visitedPlaces } from '../src/archive.js';
import { HERITAGE, HIKE, AIRPORT } from '../src/collections.js';
import { LOCATIONS } from '../src/locations.js';
import { placeKey, practicePoints, practiceFeatures, samePlace } from '../src/rotation.js';
import { biggestMiss, challengeHint } from '../src/scorecard.js';
import { scoreGuess, GameSession, saveJSON, practiceExcludeSet, noteLocationsSeen, dailyPicksFor, isHeritageDay, HERITAGE_SCHEDULE_START, DAILY_HERITAGE_START, pickLocations, injectNewsIntoDeal, MAX_GAME_SCORE, ROUND_MULTIPLIERS } from '../src/game.js';
import { tagsFor } from '../src/themes.js';
import { countryAt, distanceKm, prepareCountries } from '../src/geo.js';
import { K_ROT, basePushedBack, rotationSpeedForAltitude, selectTextureTier, smoothingAlpha, subsolarPoint } from '../src/graphics.js';
import { HEADLINE_START, headlineErrors, puzzleStartUtcMs, reportOutlet } from '../src/headlines.js';
import { validateNewsEntries } from '../scripts/validate-news.mjs';

let passed = 0;
function test(name, fn) {
  try { fn(); console.log(`PASS ${name}`); passed++; }
  catch (error) { console.error(`FAIL ${name}\n${error.stack || error}`); process.exitCode = 1; }
}

const geojson = JSON.parse(await readFile(path.resolve('public/data/countries-50m.geojson'), 'utf8'));
prepareCountries(geojson);

test('base globe is pushed behind the satellite patch whenever the patch shows (no vertex diamonds)', () => {
  assert.equal(basePushedBack(1.02, false), true, 'street level, as before');
  assert.equal(basePushedBack(1.15, true), true, 'reveal distance with a patch on screen');
  assert.equal(basePushedBack(1.15, false), false);
  assert.equal(basePushedBack(2.9, false), false, 'whole-globe view keeps normal depth');
});

test('three spaced news opportunities per week, with varying weekdays', () => {
  const patterns = new Set();
  let previous = 147;
  for (let monday = 146; monday < 5000; monday += 7) {
    const week = Array.from({ length: 7 }, (_, i) => monday + i);
    const days = week.filter(newsRollFor);
    assert.deepEqual(week.filter(newsRollFor), days);
    assert.equal(days.length, 3);
    patterns.add(days.map(n => n - monday).join());
    for (const n of days.filter(n => n >= HEADLINE_START)) {
      assert.ok(n - previous >= 2, 'back-to-back news on #' + n);
      previous = n;
    }
  }
  assert.ok(patterns.size >= 4);
});

test('published news passes validation and actually appears in the puzzle', () => {
  // Committed entries may have aged into the archive.
  assert.deepEqual(validateNewsEntries(NEWS, { currentPuzzle: 0 }), []);
  for (const e of NEWS.filter(e => e.pn >= HEADLINE_START)) {
    assert.ok(dailyPicksFor(e.pn).some(l => l.isNews && l.name === e.name), 'missing headline #' + e.pn);
  }
});

let validPn = NEWS_START;
while (!newsRollFor(validPn)) validPn++;
let land = null;
for (let lat = -70; lat <= 70 && !land; lat += 7) for (let lng = -175; lng <= 175; lng += 11) {
  const country = countryAt(lat, lng);
  if (country && LOCATIONS.every((l) => distanceKm(lat, lng, l.lat, l.lng) >= 5)) { land = { lat, lng, country }; break; }
}
const entry = {
  pn: validPn, slot: 2, name: 'Validator Test Place', prompt: 'A test event', lat: land.lat, lng: land.lng,
  country: land.country.name, continent: land.country.continent, diff: 2, fact: 'Test fact.', allowNear: true, justification: 'Unit fixture.',
};

test('only fresh, prominent, independently reported world headlines qualify, even with force', () => {
  const pn = 149;
  const hoursAgo = n => new Date(puzzleStartUtcMs(pn) - n * 3600000).toISOString();
  const headline = {
    id: 'unit-test-event', kind: 'flood', lead: 'Reuters',
    impact: 'Synthetic fixture for a major cross-border emergency.',
    reports: [
      { url: 'https://www.reuters.com/world/test-article', published: hoursAgo(48) },
      { url: 'https://www.bbc.com/news/test-article', published: hoursAgo(30) },
    ],
  };
  const candidate = { ...entry, pn, headline, force: true };
  assert.equal(newsEligible(candidate), true);
  assert.equal(newsEligible({ ...candidate, pn: 148 }), false);
  assert.equal(newsEligible({ ...candidate, headline: undefined }), false);
  for (const patch of [
    { kind: 'earthquake' }, { kind: 'local' }, { impact: '' }, { lead: 'AP' },
    { reports: headline.reports.slice(1) },
    { reports: [{ ...headline.reports[0], published: hoursAgo(73) }, headline.reports[1]] },
    { reports: [{ ...headline.reports[0], published: hoursAgo(-1) }, headline.reports[1]] },
    { lead: 'BBC', reports: [{ ...headline.reports[0], url: 'https://bbc.co.uk/news/test-headline' }, headline.reports[1]] },
  ]) assert.equal(newsEligible({ ...candidate, headline: { ...headline, ...patch } }), false);
  assert.match(headlineErrors(candidate, [{ ...candidate, pn: 148 }]).join(), /repeated/);
  for (const url of ['https://www.reuters.com/', 'http://bbc.com/test-story',
    'https://bbc.com.evil.example/test-article', 'javascript:alert(1)', 'https://user@bbc.com/test-article']) {
    assert.equal(reportOutlet(url), null);
  }
  const quake = { mag: 7.3, usgs: 'us123456', depthKm: 25, time: hoursAgo(60) };
  const earthquake = { ...candidate, quake, headline: { ...headline, kind: 'earthquake' } };
  assert.equal(newsEligible(earthquake), true);
  assert.equal(newsEligible({ ...earthquake, quake: { ...quake, time: hoursAgo(28) } }), false);
});

test('validator accepts a valid future entry', () => assert.deepEqual(validateNewsEntries([entry], { currentPuzzle: 43 }), []));
for (const [name, mutate, expected] of [
  ['bad country', (e) => { e.country = 'Atlantis'; }, 'country mismatch'],
  ['duplicate name', (e) => { e.name = LOCATIONS[0].name; }, 'duplicate name'],
  ['static neighbor under 5km', (e) => Object.assign(e, { lat: LOCATIONS[0].lat, lng: LOCATIONS[0].lng, country: LOCATIONS[0].country }), 'within 5km'],
  ['past puzzle number', (e) => { e.pn = 43; e.force = true; }, 'pn must be after'],
  ['bad slot', (e) => { e.slot = 5; }, 'slot must be 0..4'],
]) test(`validator rejects ${name}`, () => {
  const bad = structuredClone(entry); mutate(bad);
  assert.ok(validateNewsEntries([bad], { currentPuzzle: 43 }).some((x) => x.includes(expected)));
});

test('validator rejects off-roll without force', () => {
  const bad = structuredClone(entry); while (newsRollFor(++bad.pn));
  assert.ok(validateNewsEntries([bad], { currentPuzzle: 43 }).some((x) => x.includes('off-roll')));
});
test('validator rejects a recent-chain neighbor under 100km', () => {
  const bad = structuredClone(entry); bad.allowNear = false; delete bad.justification;
  const recent = dailyPicksFor(bad.pn - 1)[0]; Object.assign(bad, { lat: recent.lat, lng: recent.lng, country: recent.country, continent: recent.continent });
  assert.ok(validateNewsEntries([bad], { currentPuzzle: 43 }).some((x) => x.includes('within 100km')));
});

const base = [
  { name: 'a', country: 'A', continent: 'X', lat: 0, lng: 0 }, { name: 'b', country: 'B', continent: 'Y', lat: 20, lng: 20 },
  { name: 'c', country: 'C', continent: 'Z', lat: -20, lng: 40 }, { name: 'd', country: 'D', continent: 'X', lat: 40, lng: -60 },
  { name: 'e', country: 'E', continent: 'Y', lat: -40, lng: -100 },
];
test('slot fallback order handles country duplicate', () => {
  const r = injectNewsIntoDeal(base, { ...entry, slot: 0, country: 'B', continent: 'Y', lat: 65, lng: 120 });
  assert.equal(r.slot, 1);
});
test('slot fallback order handles under-100km sibling', () => {
  const r = injectNewsIntoDeal(base, { ...entry, slot: 0, country: 'N', continent: 'X', lat: 20, lng: 20.1 });
  assert.equal(r.slot, 1);
});
test('slot fallback order handles continent degradation', () => {
  const r = injectNewsIntoDeal(base, { ...entry, slot: 2, country: 'N', continent: 'X', lat: 65, lng: 120 });
  assert.equal(r.slot, 0);
});
test('injection is deterministic and preserves five rounds / 1000-point ladder', () => {
  assert.deepEqual(injectNewsIntoDeal(base, entry), injectNewsIntoDeal(base, entry));
  assert.equal(injectNewsIntoDeal(base, entry).picks.length, 5);
  assert.deepEqual(ROUND_MULTIPLIERS, [1, 1, 2, 3, 3]); assert.equal(MAX_GAME_SCORE, 1000);
});

test('K_ROT follows the fov derivation and is altitude proportional', () => {
  const expected = 1.1 * 2 * Math.tan(45 * Math.PI / 360) / (2 * Math.PI);
  assert.ok(Math.abs(K_ROT - expected) < 1e-12);
  assert.ok(Math.abs(rotationSpeedForAltitude(1) / rotationSpeedForAltitude(0.5) - 2) < 1e-12);
});
test('dt-correct smoothing has matching per-second convergence', () => {
  const remain = (dt) => Math.pow(1 - smoothingAlpha(dt, 0.045), Math.round(1 / dt));
  assert.ok(Math.abs(remain(1 / 60) - remain(1 / 120)) < 1e-12);
});
test('texture tiers are conservative on mobile and capped by hardware', () => {
  assert.deepEqual(selectTextureTier({ mobile: true, maxTextureSize: 4096 }).base, [4096, 2048]);
  assert.equal(selectTextureTier({ mobile: true, maxTextureSize: 8192, promoted: true }).name, 'high');
  assert.deepEqual(selectTextureTier({ mobile: false, maxTextureSize: 2048 }).night, [2048, 1024]);
});
test('subsolar calculation is finite and bounded', () => {
  const sun = subsolarPoint(new Date('2026-09-02T12:00:00Z'));
  assert.ok(Number.isFinite(sun.lat) && Number.isFinite(sun.lng)); assert.ok(Math.abs(sun.lat) <= 23.5 && Math.abs(sun.lng) <= 180);
});
test('pool is large enough for the 365-day no-repeat window', () => {
  // 5 slots/day * 365-day window + margin for the country/diff filters.
  assert.ok(LOCATIONS.length >= 5 * 365 + 45, `pool=${LOCATIONS.length}`);
});
// Two-year horizon: starvation of the general pool only shows up after the
// first full year of exclusions has accumulated.
test('no location repeats within any 365-day span from puzzle 48 onward', function () {
  const lastSeen = new Map();
  for (let k = 1; k <= 840; k++) {
    for (const p of dailyPicksFor(k)) {
      const prev = lastSeen.get(p.name);
      if (prev !== undefined && k >= 48) {
        assert.ok(k - prev >= 366, `${p.name} dealt at #${prev} and again at #${k} (${k - prev} days)`);
      }
      lastSeen.set(p.name, k);
    }
  }
});
test('every rolling week from the schedule start has at least 3 Jewish-heritage places', () => {
  const count = (k) => dailyPicksFor(k).filter((l) => tagsFor(l).has('jewish')).length;
  for (let k = HERITAGE_SCHEDULE_START; k <= 840; k++) {
    if (isHeritageDay(k)) assert.ok(count(k) >= 1, `heritage day #${k} has none`);
  }
  for (let s = HERITAGE_SCHEDULE_START; s + 6 <= 840; s++) {
    let c = 0;
    for (let k = s; k < s + 7; k++) c += count(k);
    assert.ok(c >= (s >= DAILY_HERITAGE_START ? 7 : 3), `week starting #${s} has only ${c}`);
  }
});
test('year-window deals stay deterministic and well-formed', () => {
  for (const k of [48, 100, 250, 448]) {
    const a = dailyPicksFor(k), b = dailyPicksFor(k);
    assert.deepEqual(a.map((p) => p.name), b.map((p) => p.name));
    assert.equal(a.length, 5);
    assert.equal(new Set(a.map((p) => p.country)).size, 5, `country dupe on #${k}`);
  }
});
test('every music style composes a deterministic, well-formed song', async () => {
  const { composeSong, MUSIC_STYLES } = await import('../src/music.js');
  assert.equal(MUSIC_STYLES.length, 6);
  for (const style of MUSIC_STYLES) {
    const a = composeSong(style, 97), b = composeSong(style, 97);
    assert.deepEqual(a, b, `${style} not deterministic`);
    assert.ok(a.bpm >= 90 && a.bpm <= 180, `${style} bpm=${a.bpm}`);
    assert.equal(a.totalSteps, 24 * 16);
    assert.equal(a.bars.length, 4);
    for (const bar of a.bars) assert.ok(bar.tones.length >= 3);
  }
});
test('Hatikvah transcription is complete, bar-aligned and in D minor', async () => {
  const { HATIKVAH_SCORE, composeSong } = await import('../src/music.js');
  const { melody, chords, bars } = HATIKVAH_SCORE;
  const total = melody.reduce((s, [, len]) => s + len, 0);
  assert.equal(total, bars * 16, 'melody length must fill exactly ' + bars + ' bars');
  let at = 0;
  for (const [, len] of melody) { const end = at + len; assert.ok(Math.floor(at / 16) === Math.floor((end - 1) / 16), 'note crosses a barline at ' + at); at = end; }
  const dMinor = new Set([2, 4, 5, 7, 9, 10, 0]);
  for (const [midi] of melody) assert.ok(dMinor.has(midi % 12), 'out-of-key note ' + midi);
  assert.equal(chords.length, bars * 2);
  assert.equal(melody[0][0], 62); assert.equal(melody.at(-1)[0], 62); // starts and ends on D
  const song = composeSong('hatikvah', 1);
  assert.equal(song.style, 'hatikvah'); assert.equal(song.melody.size, melody.length);
});
test('reveal headline names the country the pin landed in', async () => {
  const { guessRelationship } = await import('../src/discovery.js');
  const target = { lat: 48.8566, lng: 2.3522 };
  const withCountry = guessRelationship({ lat: 52.52, lng: 13.405 }, target, false, 'Germany');
  assert.ok(withCountry.includes('landed in Germany'), withCountry);
  const noCountry = guessRelationship({ lat: 52.52, lng: 13.405 }, target, false, null);
  assert.ok(!noCountry.includes('landed in') && noCountry.includes('of the destination'), noCountry);
});
test('immutable deal oracle remains byte-identical through puzzle 147', () => {
  const out = execFileSync(process.execPath, ['scripts/capture-deal-oracle.mjs', '--check'], { cwd: process.cwd(), encoding: 'utf8' });
  assert.match(out, /PASS deal oracle/);
});

test('future daily games cap water at two across a full year', () => {
  for (let n = 53; n <= 448; n++) {
    const picks = dailyPicksFor(n);
    assert.equal(picks.length, 5);
    assert.ok(picks.filter((l) => tagsFor(l).has('water')).length <= 2, `water cap on #${n}`);
  }
});
test('balanced selection prioritizes heritage and handles exhausted heritage pool', () => {
  const heritage = LOCATIONS.filter((l) => tagsFor(l).has('jewish'));
  for (const seed of [53, 54, 70, 100]) {
    const picks = pickLocations(seed, null, { balanced: true });
    assert.ok(picks.some((l) => tagsFor(l).has('jewish')));
    const exhausted = pickLocations(seed, new Set(heritage.map((l) => l.name)), { balanced: true });
    assert.equal(exhausted.length, 5);
    assert.ok(exhausted.every((l) => !tagsFor(l).has('jewish')));
  }
});
test('a full year excludes both aliases and close pins in every new deal', () => {
  const names = new Map(), recent = [];
  for (let n = 1; n <= 1400; n++) {
    while (recent.length && recent[0].n < n - 365) recent.shift();
    const picks = dailyPicksFor(n);
    assert.equal(picks.length, 5);
    for (const loc of picks) {
      const key = placeKey(loc.name);
      if (n >= 148) {
        assert.ok(!names.has(key) || n - names.get(key) > 365, loc.name + ' repeated on #' + n);
        for (const prior of recent) {
          const p = prior.loc;
          if (Math.abs(loc.lat - p.lat) > 0.05) continue;
          assert.ok(distanceKm(loc.lat, loc.lng, p.lat, p.lng) >= 5,
            loc.name + ' on #' + n + ' overlaps ' + p.name + ' on #' + prior.n);
        }
        assert.ok(!practicePoints.has(loc) && ![...practiceFeatures].some(f => f.name === loc.name));
      }
      names.set(key, n);
      recent.push({ n, loc });
    }
  }
});

test('French Quarter on #146 stays protected through #511, including renamed clues', () => {
  const target = dailyPicksFor(146)[2];
  assert.equal(target.name, 'New Orleans French Quarter');
  const nearby = { ...target, name: 'Vieux Carré', lat: target.lat + 0.01 };
  assert.ok(samePlace(target, nearby));
  for (let n = 147; n <= 511; n++) assert.ok(!dailyPicksFor(n).some(l => samePlace(l, target)));
  const errors = validateNewsEntries([{ ...entry, ...nearby, pn: 511, force: true, allowNear: true }], { currentPuzzle: 510 });
  assert.ok(errors.some(e => e.includes('repeat of #146')));
});

test('even with fewer than 40 candidates the dealer cannot restore exclusions', () => {
  const pool = LOCATIONS.slice(0, 20);
  const blocked = new Set(pool.slice(5).map(l => l.name));
  const picks = pickLocations(300, blocked, { pool, strict: true });
  assert.ok(picks.every(l => !blocked.has(l.name)));
  blocked.add(pool[0].name);
  assert.throws(() => pickLocations(300, blocked, { pool, strict: true }), /fresh locations/);
});

test('family bonuses cannot leak into the shared daily cache', () => {
  const s = new GameSession(146, false);
  s.appendFamilyRound({ name: 'Example', lat: 0, lng: 0 });
  assert.equal(s.locations.length, 6);
  assert.equal(dailyPicksFor(146).length, 5);
});

test('practice migrates old names, lasts 365 days and deals a year of fresh games', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v) };
  try {
    saveJSON('recentLocations', ['Legacy']);
    noteLocationsSeen(['New'], 150);
    assert.ok(practiceExcludeSet(515).has('Legacy'));
    assert.ok(practiceExcludeSet(515).has('New'));
    assert.ok(!practiceExcludeSet(516).has('New'));
    const seen = new Set();
    for (let n = 150; n <= 515; n++) {
      const session = new GameSession(10000 + n, true, practiceExcludeSet(n));
      const names = session.locations.map(l => l.name);
      assert.equal(names.length, 5);
      for (const name of names) {
        assert.ok(!seen.has(name), name);
        seen.add(name);
      }
      noteLocationsSeen(names, n);
    }
  } finally { delete globalThis.localStorage; }
});

test('challenge targets respect triples, ties and the separate family round', () => {
  const rival = { name: 'Player', score: 940 };
  assert.match(challengeHint(rival, 648, 4), /^98%/);
  assert.match(challengeHint(rival, 640, 4), /tie/);
  assert.match(challengeHint(rival, 639, 4), /Aim for 939/);
  assert.equal(challengeHint(rival, 995, 5), '');
  assert.equal(biggestMiss([{ score: 40 }, { score: 70, multiplier: 3 }, { b: 1, score: 0 }]), 1);
  assert.equal(biggestMiss([{ score: 100 }]), -1);
});

test('the three world collections have unique named targets, countries and sources', () => {
  const sites = [...HERITAGE, ...HIKE, ...AIRPORT];
  assert.deepEqual([HERITAGE.length, HIKE.length, AIRPORT.length], [200, 100, 50]);
  assert.deepEqual(LOCATIONS.slice(2079, 2429), sites);
  assert.equal(new Set(LOCATIONS.map(l => l.name)).size, LOCATIONS.length);
  assert.equal(new Set([...HERITAGE, ...HIKE].map(l => l.wikidata)).size, 300);
  assert.ok(HERITAGE.every(l => tagsFor(l).has('jewish')));
  const reclaimed = new Set(['HND', 'PVG', 'ICN', 'SIN', 'SZX', 'HKG', 'DOH']);
  for (const [i, l] of sites.entries()) {
    assert.ok(l.wiki && l.fact.length >= 15 && l.fact.length <= 220 && l.country && l.continent, l.name);
    assert.ok([1, 2, 3].includes(l.diff) && Math.abs(l.lat) <= 90 && Math.abs(l.lng) <= 180);
    assert.ok(!sites.slice(0, i).some(p => samePlace(l, p)), l.name);
    const resolved = countryAt(l.lat, l.lng);
    if (resolved) assert.equal(resolved.name, l.country, l.name);
    else assert.ok(reclaimed.has(l.code), l.name);
    if (l.pack !== 'airport') assert.match(l.wikidata, /^Q[0-9]+$/);
    const result = scoreGuess(l.lat, l.lng, l);
    assert.equal(result.score, 100);
    assert.ok(result.countryMatch, l.name);
  }
  assert.equal(new Set(AIRPORT.map(l => l.code)).size, 50);
  for (const [i, l] of AIRPORT.entries()) {
    assert.equal(l.rank, i + 1);
    assert.ok(l.prompt.startsWith(l.code) && l.fact.includes('2025'));
  }
});

test('each world collection reaches daily play without displacing heritage or nature', () => {
  const visited = new Set();
  for (let n = 148; n <= 1400; n++) {
    const picks = dailyPicksFor(n);
    assert.ok(picks.some(l => tagsFor(l).has('jewish')), 'heritage missing on #' + n);
    assert.ok(picks.filter(l => l.pack === 'airport' || l.pack === 'hike').length <= 1);
    assert.ok(picks.filter(l => tagsFor(l).has('water')).length <= 2);
    if (![2, 4, 6].includes(n % 7)) assert.ok(!picks.some(l => l.isFeature));
    for (const l of picks) if (l.pack) visited.add(l.name);
  }
  assert.equal(visited.size, 350, 'no permanently shadowed places');
});

test('collections deduplicate daily pins and challenge links preserve clues', () => {
  const store = new Map();
  globalThis.localStorage = { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v) };
  try {
    const locations = [HERITAGE[0], HIKE[0], AIRPORT[0], HIKE[15], HERITAGE[50]];
    const session = new GameSession(148, true, null, { locations });
    for (const l of locations) { session.submitGuess(l.lat, l.lng); session.nextRound(); }
    const payload = buildChallengePayload('Player', session);
    assert.deepEqual(importChallengePayload(payload).locations, locations);
    assert.equal(visitedPlaces().pinned, 0);
    const rounds = locations.map(l => ({ name: l.name, score: 85 }));
    saveJSON('history', { 148: { rounds }, 149: { rounds } });
    assert.deepEqual(visitedPlaces().collections.map(c => c.pinned), [2, 2, 1]);
  } finally { delete globalThis.localStorage; }
});

import { dailyAlreadyPlayed, recordDailyResult, loadHistory, DAILY_GENERATION } from '../src/game.js';
import { getActivePlayer, setActivePlayer, importResultPayload } from '../src/social.js';
import { mergeRemoteIntoLocal } from '../src/account.js';

test('group links never set identity, and the first daily sticks per player across switches and sync', () => {
  const storage = new Map();
  globalThis.localStorage = { getItem: k => storage.get(k), setItem: (k,v) => storage.set(k,v) };
  try {
    const result = total => ({ total, rounds: [], gen: DAILY_GENERATION });
    for (const bad of ['  SoMeOnE ', 'Guest', 'Anonymous', '  ', '\u200b', 123]) {
      saveJSON('social.active', bad);
      assert.equal(getActivePlayer(), null);
      assert.equal(setActivePlayer(bad), null);
    }
    saveJSON('history', { 159: result(920) });
    importResultPayload({t:'r',n:'David',p:159,s:916});
    assert.equal(getActivePlayer(), null);
    setActivePlayer('Mitch');
    storage.delete('marctap.social.active');
    assert.equal(getActivePlayer(), null, 'ask before choosing even the only local profile');
    setActivePlayer('Mitch');
    assert.equal(getActivePlayer(), 'Mitch');
    recordDailyResult(159, [], 995);
    assert.equal(dailyAlreadyPlayed(159).total, 920);
    setActivePlayer('David');
    assert.equal(dailyAlreadyPlayed(159), null);
    recordDailyResult(159, [], 916);
    setActivePlayer(' MITCH ');
    mergeRemoteIntoLocal({active:'David',history:{159:result(998),160:result(700),'mitch|158':result(901)}});
    assert.equal(dailyAlreadyPlayed(159).total,920);
    assert.equal(dailyAlreadyPlayed(158).total,901);
    assert.equal(dailyAlreadyPlayed(160),null);
    setActivePlayer('David');
    assert.equal(dailyAlreadyPlayed(159).total,916);
    assert.equal(dailyAlreadyPlayed(160).total,700);
    assert.equal(loadHistory()[158],undefined);
    assert.equal(setActivePlayer('Someone'),null);
  } finally { delete globalThis.localStorage; }
});

import { backupGames, restoreGames } from '../src/backup.js';
import { computeStreak, dailySeed as todayNumber } from '../src/game.js';

test('recover a split profile without overwriting days or importing another player', () => {
  const storage = new Map();
  globalThis.localStorage = { getItem: k => storage.get(k), setItem: (k,v) => storage.set(k,v) };
  try {
    const today = todayNumber();
    const result = total => ({ total, gen: DAILY_GENERATION, rounds: Array(5).fill({name:'Place',score:75}) });
    setActivePlayer('Mitch');
    saveJSON('history', { [today - 10]:result(740), ['mitch|' + (today - 9)]:result(750),
      ['other|' + (today - 8)]:result(900), [today]:result(990) });
    const backup = backupGames();
    assert.equal(computeStreak().played, 3);
    storage.clear();
    setActivePlayer('Other');
    assert.throws(() => restoreGames(backup));
    setActivePlayer(' MITCH ');
    for (let i=0; i<3; i++) recordDailyResult(today-i, result(888).rounds, 888);
    assert.throws(() => restoreGames('bad file'));
    assert.equal(restoreGames(backup), 2);
    assert.equal(restoreGames(backup), 0);
    assert.equal(computeStreak().first, today - 10);
    assert.equal(computeStreak().played, 5);
    assert.equal(computeStreak().streak, 3);
    assert.equal(dailyAlreadyPlayed(today).total, 888);
    setActivePlayer('Other');
    assert.equal(computeStreak().played, 0);
  } finally { delete globalThis.localStorage; }
});

import { combineDays } from '../src/history.js';

test('consolidation keeps each primary and secondary daily separate across browsers', () => {
  const r = total => ({ total, rounds: [] });
  const phone = {160:r(888), 'david|160':r(561)};
  const backup = {160:r(960), 'mitch|160':r(990), 159:r(700), 'Mitch|12':r(750)};
  const both = combineDays(phone, 'mitch', backup, 'david');
  assert.deepEqual(both, {...phone, 'david|159':r(700), 12:r(750)});
  assert.deepEqual(combineDays(both, 'mitch', backup, 'david'), both);
  assert.deepEqual(combineDays({}, 'david', both, 'mitch', 'mitch'), {'mitch|160':r(888), 'mitch|12':r(750)});
  assert.deepEqual(combineDays(phone, 'mitch', {15:r(799)}, ''), phone);
});

import { performanceReport } from '../src/performance.js';

test('performance compares calendar periods, preserves zero scores and breaks streaks at gaps', () => {
  const history = Object.fromEntries([[1,300],[2,500],[7,700],[8,0],[9,800],[11,900],[14,900],[15,1000]]
    .map(([day,total]) => [day, {total,bonus:100}]));
  const week = performanceReport(history, 14, 7);
  assert.equal(week.start, 8);
  assert.equal(week.rows.length, 4);
  assert.equal(week.average, 650);
  assert.equal(week.previous, 500);
  assert.equal(week.best.day, 14);
  assert.equal(week.longest, 2);
  const all = performanceReport(history, 14, 0);
  assert.equal(all.longest, 3);
  assert.equal(all.rows.length, 7);
  assert.equal(all.previous, null);
  assert.equal(performanceReport(history, 30, 7).average, null);
  assert.equal(performanceReport({}, 14, 30).hasHistory, false);
});

if (!process.exitCode) console.log(`PASS all ${passed} Node gates`);
