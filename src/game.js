import { remember } from './remember.js';
import { landmarkBonus } from './landmarks.js';
// MarcTap game logic: daily round selection, scoring, persistence, share text.

import { YEAR_WINDOW, STRICT_START, blockedNames, samePlace, practicePoints, practiceFeatures } from './rotation.js';
import cities from './practice.json' with { type: 'json' };
import { HERITAGE, HIKE, AIRPORT } from './collections.js';
import { LOCATIONS } from './locations.js';
import { distanceKm, countryAt } from './geo.js';
import { mulberry32, seededShuffle, puzzleNumberForToday, todayKey } from './rng.js';
import { themeForPuzzle, tagsFor } from './themes.js';
import { NEWS, NEWS_START, newsRollFor, newsEligible } from './news.js';
import { FEATURES } from './features.js';
import { featureDistanceKm } from './featureshape.js';

export const ROUNDS_PER_GAME = 5;
export const MAX_ROUND_SCORE = 100;
// MapTap-style round weighting: early rounds are easy and worth x1,
// round 3 is medium x2, rounds 4-5 are hard and worth TRIPLE.
export const ROUND_MULTIPLIERS = [1, 1, 2, 3, 3];
export const MAX_GAME_SCORE = ROUND_MULTIPLIERS.reduce((a, m) => a + m * MAX_ROUND_SCORE, 0); // 1000

// ---------- round selection ----------

// Bump this to re-deal every daily puzzle (e.g. after a scoring change, so the
// day can be retested with fresh locations). A stored daily result from an older
// generation no longer counts as "already played".
export const DAILY_GENERATION = 2;

// Deterministic daily pick: 5 locations, easy -> hard, deduplicating countries
// except for the explicit themed-day allowance. Local device history must
// never affect a shared daily deal.
// Pool-expansion guard: growing the database changes every seeded deal, which
// would RE-DEAL the current day mid-day (non-comparable scores). Each tier pins
// the pool size that was live through that puzzle number; new locations join
// the rotation with the NEXT puzzle. Add a tier on every future expansion
// (upToPuzzle = today's puzzle number, size = pool length before adding).
const POOL_TIERS = [
  { upToPuzzle: 4, size: 205 }, // through Jul 25, 2026
  { upToPuzzle: 6, size: 276 }, // through Jul 27, 2026
  { upToPuzzle: 33, size: 332 }, // through Aug 23, 2026 (waterways pack lands on #34)
  // (the v3.8 waterways and v3.9 Jewish packs both shipped on #33 — one tier covers both)
  { upToPuzzle: 47, size: 453 }, // through Sep 6, 2026 (v4.1 world pack lands on #48)
  { upToPuzzle: 109, size: 1891 }, // through Nov 7, 2026 (v4.3 heritage pack lands on #110)
  { upToPuzzle: 128, size: 2047 }, // through Nov 26, 2026 (v5.6 military & strategic pack lands on #129)
  { upToPuzzle: 147, size: 2079 }, // World collections join on #148
];

function poolForPuzzle(seed) {
  for (const tier of POOL_TIERS) {
    if (seed <= tier.upToPuzzle) return LOCATIONS.slice(0, tier.size);
  }
  return LOCATIONS;
}

// opts.preferTag: on a themed day, fill slots from that tag first (same
// difficulty ladder and no-same-country rule); untagged places fill whatever
// the tag pool cannot, so a thin tag never breaks the deal.
export function pickLocations(seed, excludeNames = null, opts = {}) {
  const rng = mulberry32((seed + DAILY_GENERATION * 1000003) * 7919 + 13);
  let pool = opts.pool || poolForPuzzle(seed);
  if (excludeNames && excludeNames.size) {
    const filtered = pool.filter((l) => !excludeNames.has(l.name));
    // Only published legacy deals may relax this filter.
    if (opts.strict || filtered.length >= 40) pool = filtered;
  }
  const shuffled = seededShuffle(pool, rng);
  const wantDiff = [1, 1, 2, 3, 3]; // ramp difficulty to match the x1/x1/x2/x3/x3 multipliers
  const picked = [];
  const balanced = !!opts.balanced;
  const reserved = opts.reserved || null;
  const waterCount = () => picked.filter((l) => tagsFor(l).has('water')).length;
  const allowed = (l) => (!balanced || !tagsFor(l).has('water') || waterCount() < 2) &&
    (!opts.strict || ((!reserved || !samePlace(reserved, l)) && !picked.some(p => samePlace(p, l))));

  const tag = opts.preferTag || null;
  const hasTag = (l) => tag && tagsFor(l).has(tag);
  // Themed days may take up to THEME_MAX_PER_COUNTRY tagged places from one
  // country (most Jewish-heritage sites are in Israel); mixed days keep the
  // strict one-per-country rule.
  const countryCount = new Map();
  const countOf = (l) => countryCount.get(l.country || l.name) || 0;
  const okMixed = (l, d) => !picked.includes(l) && allowed(l) && (d === null || l.diff === d) && countOf(l) === 0;
  const okTag = (l, d) => !picked.includes(l) && allowed(l) && (d === null || l.diff === d) && hasTag(l) && countOf(l) < THEME_MAX_PER_COUNTRY;

  // opts.reserved (v4.3 heritage days): a pre-chosen place that takes the slot
  // matching its difficulty; its country is claimed before the others fill.
  const reservedSlot = reserved ? Math.max(0, wantDiff.indexOf(reserved.diff)) : -1;
  if (reserved) countryCount.set(reserved.country || reserved.name, 1);
  for (const [slot, targetDiff] of wantDiff.entries()) {
    if (slot === reservedSlot) { picked.push(reserved); continue; }
    // Reserve a heritage place before the other slots consume its country
    // (the pre-v4.3 every-day rule; scheduled days pass `reserved` instead).
    const heritage = balanced && !opts.scheduled && picked.length === 0
      ? shuffled.find((l) => tagsFor(l).has('jewish') && allowed(l)) : null;
    let choice = heritage ||
      (tag && (shuffled.find((l) => okTag(l, targetDiff)) || shuffled.find((l) => okTag(l, null)))) ||
      shuffled.find((l) => okMixed(l, targetDiff)) ||
      shuffled.find((l) => okMixed(l, null)) ||
      shuffled.find((l) => !picked.includes(l) && allowed(l));
    if (!choice) throw new RangeError('No fresh locations left for a full game');
    picked.push(choice);
    countryCount.set(choice.country || choice.name, countOf(choice) + 1);
  }
  return picked;
}
const THEME_MAX_PER_COUNTRY = 3;
const THEME_MIN_POOL = 10; // a thin tag (after the no-repeat exclusions) means a mixed day instead

const dailyThemeCache = new Map();
// The theme a daily ACTUALLY used (null = mixed). Computed by dailyPicksFor.
export function dailyThemeFor(n) {
  if (!dailyThemeCache.has(n)) dailyPicksFor(n);
  return dailyThemeCache.get(n) || null;
}

export function dailySeed() { return puzzleNumberForToday(); }

// ---------- daily picks: historical rules, then one rolling year ----------
// From NO_REPEAT_START onward, each daily excludes every location dealt in the
// previous 29 days. The chain is computed iteratively from the regime start, so
// it is fully deterministic - every player derives the identical sequence.
const NO_REPEAT_WINDOW = 30;      // days in the rolling window (incl. today)
const NO_REPEAT_START = 7;        // puzzle #7 = Jul 28, 2026 (earlier days stay as dealt)
// v4.1 (feedback: "Pyramids of Giza three times"): from #48 the window is a full
// year. That only works with a pool comfortably above 5*365 names — the
// year-window Node gate asserts the margin on every run. Gated by puzzle number
// so no already-dealt day changes.

const YEAR_WINDOW_START = 48;     // puzzle #48 = Sep 7, 2026
// The exclusion pass covers (days - 1) prior deals, so the year regime passes
// YEAR_WINDOW + 1 to exclude a full 365 previous days (min repeat gap: 366).
const windowDaysFor = (k) => (k >= YEAR_WINDOW_START ? YEAR_WINDOW + 1 : NO_REPEAT_WINDOW);
// Updated only when computing a NEW puzzle, never by an archive read.
const lastDaily = new Map();
const dailyPickCache = new Map(); // puzzle number -> picks (avoids re-walking the chain)

// v4.3 (family request: "at least 3 Jewish-related locations each week"). The
// old rule reserved one heritage place EVERY day, which drained the pool under
// the year-long no-repeat window (none were dealt from #86 on). From #110 a
// fixed schedule deals exactly one on Sunday, Tuesday and Friday — any 7
// consecutive puzzles cover each weekday once, so every rolling week gets 3.
// Puzzle #1 (Jul 22, 2026) was a Wednesday: pn % 7 → 5 = Sun, 0 = Tue, 3 = Fri.
export const HERITAGE_SCHEDULE_START = 110; // Nov 8, 2026
const HERITAGE_WEEKDAYS = new Set([5, 0, 3]);
// Published puzzles #111–147 included a heritage round every day.
export const DAILY_HERITAGE_START = 111; // Nov 9, 2026
// The 200 new places make a daily heritage round sustainable for a full year.
export const isHeritageDay = k => k >= DAILY_HERITAGE_START || (k >= HERITAGE_SCHEDULE_START && HERITAGE_WEEKDAYS.has(k % 7));
export const isNatureDay = k => k >= FEATURE_START && (k < STRICT_START || [2, 4, 6].includes(k % 7));

// The heritage place for day k: never one dealt inside the no-repeat year
// (by name — the 100km proximity rule is skipped here, since most heritage
// sites cluster in Israel), preferring one not near anything from the last
// 30 days. Seeded, so every player gets the same place.
function pickHeritage(k, pool, window, hardBlock = null) {
  const days = hardBlock ? 30 : windowDaysFor(k);
  const blocked = new Set();
  const recent = [];
  for (const w of window) {
    if (w.n < k - (days - 1)) continue;
    if (!hardBlock) for (const l of w.picks) blocked.add(l.name);
    if (w.n >= k - 29) recent.push(...w.picks);
  }
  const open = pool.filter((l) => tagsFor(l).has('jewish') && !(hardBlock || blocked).has(l.name));
  if (!open.length) return null;
  // Without a turn for the least recently seen places, the distance
  // preference can keep a whole cluster (e.g. Galilee) out indefinitely.
  const waiting = hardBlock ? open.filter(l => !lastDaily.has(l.name) || k - lastDaily.get(l.name) > 465) : [];
  const priority = waiting.length ? waiting : open;
  const fresh = priority.filter(l => !nearAny(l, recent));
  const from = fresh.length ? fresh : priority;
  return from[Math.floor(mulberry32(k * 7907 + 101)() * from.length)];
}

// From puzzle #34 the window also excludes anything within NEAR_KM of a recent
// pick: "Bosporus Strait" and "Istanbul" are different names for the same spot
// on the globe, and a player experiences that as a repeat. Gated by puzzle
// number so no already-dealt day changes.
const PROXIMITY_START = 34;
const NEAR_KM = 100;

function nearAny(loc, picks) {
  for (const q of picks) {
    if (Math.abs(loc.lat - q.lat) > 0.91) continue; // > ~101km of latitude alone: can't be near
    if (distanceKm(loc.lat, loc.lng, q.lat, q.lng) < NEAR_KM) return true;
  }
  return false;
}

function continentCount(picks) {
  return new Set(picks.map((l) => l.continent).filter(Boolean)).size;
}

export function injectNewsIntoDeal(base, entry) {
  if (!entry) return { picks: base, slot: null, reason: 'no-entry' };
  const order = [entry.slot, 0, 1, 2, 3, 4].filter((slot, i, a) => Number.isInteger(slot) && slot >= 0 && slot < 5 && a.indexOf(slot) === i);
  const minContinents = Math.min(3, continentCount(base));
  for (const slot of order) {
    const others = base.filter((_, i) => i !== slot);
    if (entry.country && others.some((l) => l.country === entry.country)) continue;
    if (others.some((l) => distanceKm(entry.lat, entry.lng, l.lat, l.lng) < NEAR_KM)) continue;
    const candidate = base.slice();
    candidate[slot] = { ...entry, isNews: true };
    if (continentCount(candidate) < minContinents) continue;
    return { picks: candidate, slot, reason: slot === entry.slot ? 'injected' : 'slot-fallback' };
  }
  return { picks: base, slot: null, reason: 'deal-invariant' };
}

// ---------- nature rounds (v5.6) ----------
// #129–147 included a nature round every day. From #148 use the year
// window across all categories and schedule nature three times a week.
export const FEATURE_START = 129; // Nov 27, 2026
const WANT_DIFF = [1, 1, 2, 3, 3];

export const featureLoc = (f) => (f ? { ...f, country: null, isFeature: true } : null);
const inBox = (f, l, pad = 1) => {
  const [w, s, e, n] = f.bbox;
  if (l.lat < s - pad || l.lat > n + pad) return false;
  for (const x of [l.lng, l.lng + 360, l.lng - 360]) if (x >= w - pad && x <= e + pad) return true;
  return false;
};

function recentFeatureNames(window) {
  const names = new Set();
  for (const w of window) for (const l of w.picks) if (l.isFeature) names.add(l.name);
  return names;
}

// Replace one slot of `picks` with a nature round. rng: the day's seeded generator.
export function injectFeature(picks, rng, recent = new Set(), features = FEATURES) {
  const fixed = (l) => l.isNews || l.isFamily || l.pack || tagsFor(l).has('jewish');
  const slots = picks.map((l, i) => i).filter((i) => !fixed(picks[i]));
  if (!slots.length) return picks;
  const slot = slots[Math.floor(rng() * slots.length)];
  const others = picks.filter((_, i) => i !== slot);
  const waterFull = others.filter((l) => tagsFor(l).has('water')).length >= 2;
  const ok = (f) => !recent.has(f.name) && !others.some((l) => inBox(f, l)) &&
    !(waterFull && tagsFor(f).has('water')) && !others.some((l) => samePlace(l, f));
  const byDiff = features.filter((f) => f.diff === WANT_DIFF[slot] && ok(f));
  const pool = byDiff.length ? byDiff : features.filter(ok);
  if (!pool.length) return picks;
  const out = picks.slice();
  out[slot] = featureLoc(pool[Math.floor(rng() * pool.length)]);
  return out;
}

const practiceOnly = blockedNames([...practicePoints, ...practiceFeatures]);
const heritage = new Set(LOCATIONS.filter(l => tagsFor(l).has('jewish')));
// A handful of existing places share a city block with a new landmark.
// Give the new one a turn before allowing its neighbor to start another year.
const neighbors = new Map();
for (const site of [...HERITAGE, ...AIRPORT]) {
  for (const l of LOCATIONS) {
    if (!l.pack && Math.abs(l.lat - site.lat) < 0.05 && samePlace(l, site)) neighbors.set(l.name, site.name);
  }
}
const dailyFeatures = FEATURES.filter(f => !practiceOnly.has(f.name));

// Two walks and one airport every eight days fit their pools (at most
// 92 and 46 slots per 366 days). Reserve these before the nature overlay.
// Prefer a fresh region and a matching difficulty. No eligible place means
// the ordinary round survives, never an exception to the annual cooldown.
function addTravelRound(picks, k, blocked, recent) {
  const pool = k % 8 === 5 ? AIRPORT : [0, 3].includes(k % 8) ? HIKE : null;
  if (!pool) return picks;
  const candidates = seededShuffle(pool.filter(l => !blocked.has(l.name)), mulberry32(k * 617 + 29));
  const slots = seededShuffle([0, 1, 2, 3, 4], mulberry32(k * 617 + 31))
    .filter(i => !picks[i].isNews && !heritage.has(picks[i]));
  const lastMonth = recent.slice(-150);
  const fresh = candidates.filter(l => !nearAny(l, lastMonth));
  const waiting = candidates.filter(l => !lastDaily.has(l.name) || k - lastDaily.get(l.name) > 430);
  for (const choices of [waiting, fresh, candidates]) {
    for (const match of [true, false]) {
      for (const i of slots) {
        const others = picks.filter((_, j) => j !== i);
        const place = choices.find(l => (!match || l.diff === WANT_DIFF[i]) &&
          !others.some(p => p.country === l.country) && !nearAny(l, others) &&
          (!tagsFor(l).has('water') || others.filter(p => tagsFor(p).has('water')).length < 2));
        if (place) return picks.map((p, j) => j === i ? place : p);
      }
    }
  }
  return picks;
}

export function dailyPicksFor(n) {
  if (n < NO_REPEAT_START) return pickLocations(n);
  if (dailyPickCache.has(n)) return dailyPickCache.get(n);

  // Seed the window with the fixed pre-regime days that fall inside it.
  const window = [];
  for (let k = Math.max(1, NO_REPEAT_START - (NO_REPEAT_WINDOW - 1)); k < NO_REPEAT_START; k++) {
    window.push({ n: k, picks: pickLocations(k) });
  }
  let picks = null;
  for (let k = NO_REPEAT_START; k <= n; k++) {
    if (dailyPickCache.has(k)) {
      picks = dailyPickCache.get(k);
    } else {
      const days = windowDaysFor(k);
      const exclude = new Set();
      const recent = [];
      for (const w of window) {
        if (w.n >= k - (days - 1)) for (const l of w.picks) { exclude.add(l.name); recent.push(l); }
      }
      const strict = k >= STRICT_START;
      const blocked = strict ? blockedNames(recent) : null;
      if (strict) {
        for (const [name, site] of neighbors) {
          if ((lastDaily.get(name) || 0) >= (lastDaily.get(site) || 0)) blocked.add(name);
        }
        for (const name of blocked) exclude.add(name);
        for (const name of practiceOnly) exclude.add(name);
        for (const l of HIKE) exclude.add(l.name);
        for (const l of AIRPORT) exclude.add(l.name);
      }
      // Heritage places leave the general pool (they are dealt only through the
      // schedule below). This must happen BEFORE the proximity starvation guard,
      // or the guard undercounts and pickLocations drops every exclusion.
      if (k >= HERITAGE_SCHEDULE_START) {
        for (const l of poolForPuzzle(k)) if (heritage.has(l)) exclude.add(l.name);
      }
      if (k >= PROXIMITY_START && k < YEAR_WINDOW_START) {
        for (const l of poolForPuzzle(k)) if (!exclude.has(l.name) && nearAny(l, recent)) exclude.add(l.name);
      } else if (k >= YEAR_WINDOW_START) {
        // Name exclusions are the hard no-repeat contract; the proximity pass is
        // best-effort on top and is skipped (or discarded) whenever it would
        // starve pickLocations into dropping the whole exclusion set.
        const pool = poolForPuzzle(k);
        // Future news and nature aliases do not consume point slots. Counting
        // them here could change today's puzzle when tomorrow's news is added.
        const available = blockedSet => strict ? pool.filter(l => !blockedSet.has(l.name)).length
          : pool.length - blockedSet.size;
        if (available(exclude) >= 140) {
          const withProx = new Set(exclude);
          for (const l of pool) if (!withProx.has(l.name) && nearAny(l, recent)) withProx.add(l.name);
          if (available(withProx) >= 40) for (const name of withProx) exclude.add(name);
        }
      }
      // Starts Sep 12, 2026: preserve today's already-dealt game and history.
      const balanced = k >= 53;
      let theme = balanced ? null : themeForPuzzle(k);
      if (theme) {
        const avail = poolForPuzzle(k).filter((l) => !exclude.has(l.name) && tagsFor(l).has(theme.key)).length;
        if (avail < THEME_MIN_POOL) theme = null;
      }
      let opts = balanced ? { balanced: true } : theme ? { preferTag: theme.key } : {};
      if (k >= HERITAGE_SCHEDULE_START) {
        // Heritage places are dealt ONLY through the schedule, so the pool lasts
        // the full no-repeat year instead of draining one-a-day.
        const eligible = strict ? poolForPuzzle(k).filter(l => heritage.has(l) && !practiceOnly.has(l.name)) : poolForPuzzle(k);
        const reserved = isHeritageDay(k) ? pickHeritage(k, eligible, window, blocked) : null;
        opts = { ...opts, scheduled: true, reserved, strict };
      }
      picks = pickLocations(k, exclude, opts);
      const news = k >= NEWS_START ? NEWS.find((entry) => entry.pn === k) : null;
      if (news && newsEligible(news) &&
          (!strict || (!blocked.has(news.name) && !practiceOnly.has(news.name) &&
            !PRACTICE_CITIES.some(city => samePlace(city, news))))) {
        const keepsHeritage = (c) => !picks.some((l) => tagsFor(l).has('jewish')) || c.some((l) => tagsFor(l).has('jewish'));
        let candidate = injectNewsIntoDeal(picks, news).picks;
        // A heritage day keeps its heritage slot: steer the news round into
        // another slot rather than dropping the news (or the heritage place).
        if (k >= HERITAGE_SCHEDULE_START && !keepsHeritage(candidate)) {
          candidate = picks;
          for (const slot of [news.slot, 0, 1, 2, 3, 4]) {
            const r = injectNewsIntoDeal(picks, { ...news, slot });
            if (r.slot !== null && keepsHeritage(r.picks)) { candidate = r.picks; break; }
          }
        }
        if (!balanced || (candidate.filter((l) => tagsFor(l).has('water')).length <= 2 && keepsHeritage(candidate))) picks = candidate;
      }
      if (strict) {
        picks = addTravelRound(picks, k, blocked, recent);
        if (isNatureDay(k)) picks = injectFeature(picks, mulberry32(k * 104729 + 77), blocked, dailyFeatures);
      } else if (k >= FEATURE_START) {
        picks = injectFeature(picks, mulberry32(k * 104729 + 77), recentFeatureNames(window));
      }
      for (const l of picks) lastDaily.set(l.name, k);
      dailyPickCache.set(k, picks);
      dailyThemeCache.set(k, theme);
    }
    window.push({ n: k, picks });
    while (window.length > YEAR_WINDOW) window.shift();
  }
  return picks;
}

export function newsDecisionFor(n) {
  const entry = n >= NEWS_START ? NEWS.find((item) => item.pn === n) : null;
  const roll = newsRollFor(n);
  if (!entry) return { pn: n, roll, entry: false, injected: false, reason: 'no-entry' };
  if (!newsEligible(entry)) return { pn: n, roll, entry: true, injected: false, reason: roll ? 'headline-policy' : 'off-roll' };
  const pick = dailyPicksFor(n).find((loc) => loc.isNews && loc.name === entry.name);
  return { pn: n, roll, entry: true, injected: !!pick, reason: pick ? 'injected' : 'deal-invariant' };
}

export function practiceSeed() {
  return (Date.now() % 2147483647) ^ Math.floor(Math.random() * 1e9);
}

// Dedicated practice cities, sourced from the existing offline city tiles.
// Their row order is permanent because challenge links carry indices.
export const PRACTICE_CITIES = cities.map(([city, lat, lng, country, continent, population]) => ({
  name: city + ', ' + country, lat, lng, country, continent,
  diff: population >= 700000 ? 1 : population >= 300000 ? 2 : 3,
  fact: 'Population in the city atlas: ' + population.toLocaleString('en-US') + '.',
}));
const practicePool = [...practicePoints, ...PRACTICE_CITIES];

// Migrate the old undated list conservatively. Keep dates, not just 60 names.
function recentLocations(today) {
  const stored = loadJSON('recentLocations', []);
  const entries = Array.isArray(stored) ? stored.map(name => [name, today]) : Object.entries(stored || {});
  return new Map(entries.filter(([, day]) => today - day <= YEAR_WINDOW));
}

export function practiceExcludeSet(today = puzzleNumberForToday()) {
  const exclude = new Set(recentLocations(today).keys());
  const seen = [...practicePoints, ...practiceFeatures].filter(l => exclude.has(l.name));
  for (const name of blockedNames(seen)) exclude.add(name);
  // Some practice-only places were in the shared pool before the switch.
  for (let n = Math.max(1, today - YEAR_WINDOW); n < STRICT_START; n++) {
    for (const name of blockedNames(dailyPicksFor(n))) exclude.add(name);
  }
  return exclude;
}

export function noteLocationsSeen(names, today = puzzleNumberForToday()) {
  const recent = recentLocations(today);
  for (const name of names) recent.set(name, today);
  saveJSON('recentLocations', Object.fromEntries(recent));
}

// ---------- scoring ----------

// Calibrated 1:1 against maptap.gg (probed live 2026-07-23):
//   - accuracy = 100 * e^(-d/4643) -> the score halves every ~3,219 km (2,000 mi).
//     286 km away = 94, 1,000 km = 81, 2,800 km = 55, 5,000 km = 34.
//   - landing in the right country lifts low scores toward a floor of 25; the
//     right continent (on land) toward 10. The lift rescales accuracy into
//     [floor, 100] but is capped at 80 - and never LOWERS a good raw score.
const DECAY_KM = 4643;
const COUNTRY_FLOOR = 25;
const CONTINENT_FLOOR = 10;
const FLOOR_CAP = 80;

export function scoreGuess(guessLat, guessLng, target) {
  // A nature round is scored on the distance to the nearest edge of its outline:
  // anywhere inside the Sahara is a bullseye.
  const d = target.isFeature ? featureDistanceKm(target, guessLat, guessLng, distanceKm) : distanceKm(guessLat, guessLng, target.lat, target.lng);
  const accuracy = Math.round(Math.max(0, Math.min(100, 100 * Math.exp(-d / DECAY_KM))));

  // The simplified coast omits parts of reclaimed runways. A precise pin
  // on a mapped airport still belongs to its country. Never move the pin.
  const guessCountry = countryAt(guessLat, guessLng) ||
    (target.pack === 'airport' && d <= 1.5 ? { name: target.country, continent: target.continent } : null);
  let floor = 0;
  let countryMatch = false;
  let continentMatch = false;
  if (guessCountry && target.country && guessCountry.name === target.country) {
    floor = COUNTRY_FLOOR;
    countryMatch = true;
  } else if (guessCountry && target.continent && guessCountry.continent === target.continent) {
    // guessCountry non-null = tap was on land; open-ocean taps get no continent bonus.
    floor = CONTINENT_FLOOR;
    continentMatch = true;
  }

  const boosted = floor + (accuracy / 100) * (100 - floor);
  const score = Math.round(Math.max(accuracy, Math.min(boosted, FLOOR_CAP)));
  const bullseye = accuracy >= 100; // within ~23 km rounds to a perfect 100

  return { distanceKm: d, score, bullseye, countryMatch, continentMatch, guessCountry };
}

export function emojiForScore(score) {
  if (score >= 100) return '🎯';
  if (score >= 90) return '🏆';
  if (score >= 80) return '⭐';
  if (score >= 70) return '🔥';
  if (score >= 55) return '😄';
  if (score >= 40) return '👍';
  if (score >= 25) return '😑';
  if (score >= 15) return '🥲';
  return '🌍';
}

// Always encouraging, always informative: names the country the pin actually
// landed in and how far off it was, so every miss teaches some geography.
export function verdictForResult(r, distText) {
  const pinned = r.guessCountry ? r.guessCountry.name : null;
  const d = distText || 'a stretch';
  if (r.bullseye) {
    return pinned ? `🎯 Dead on — right there in ${pinned}!` : '🎯 Dead on!';
  }
  if (r.score >= 85) {
    return pinned
      ? `🔥 So close! Your pin landed in ${pinned}, just ${d} from the spot.`
      : `🔥 So close — just ${d} from the spot!`;
  }
  if (r.countryMatch) {
    return `🗺️ Right country! Your pin was in ${pinned}, ${d} from the exact spot — nice.`;
  }
  if (r.continentMatch) {
    return `🌎 Getting warmer — you pinned ${pinned}, same continent, ${d} away.`;
  }
  if (!pinned) {
    return `⚓ Your pin landed in open water, ${d} from the answer — bold call, sailor!`;
  }
  if (r.score >= 40) {
    return `👍 Good instincts — ${pinned} is ${d} from the answer. You're circling it!`;
  }
  return `🌍 You pinned ${pinned}, ${d} away — now you'll never forget where this one is!`;
}

// ---------- persistence ----------

// Deliberately unchanged after the MTap rename - keeps existing streaks/history.
const LS_PREFIX = 'marctap.';

export function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJSON(key, value) {
  const raw = JSON.stringify(value);
  remember(key, raw);
  try { localStorage.setItem(LS_PREFIX + key, raw); } catch { /* private mode */ }
}

export function loadSettings() {
  const stored = loadJSON('settings', {});
  // v2 migration (2026-07-27): hold-to-place and double-tap-confirm were retired
  // in favor of tap+confirm with double-tap-to-zoom. Old keys are dropped so a
  // stale 'hold' preference can never resurrect a removed mode.
  if (!stored.v || stored.v < 2) {
    delete stored.guessMode;
    delete stored.doubleTap;
    stored.v = 2;
    saveJSON('settings', stored);
  }
  // v3 migration (2026-09-05): the family voted day/night lighting off. Wipe the
  // value once so devices that stored the old ON default flip back to daytime;
  // anyone who re-enables it afterward saves v3 and keeps their choice.
  if (stored.v < 3) {
    delete stored.realisticLighting;
    stored.v = 3;
    saveJSON('settings', stored);
  }
  // v4 migration (2026-11-07): the family asked for Hatikvah as the game music.
  // Clear any old genre pick once so every device switches; a later manual
  // pick saves v4 and sticks.
  if (stored.v < 4) {
    delete stored.musicStyle;
    stored.v = 4;
    saveJSON('settings', stored);
  }
  return Object.assign(
    { miles: false, sound: true, music: true, musicStyle: 'hatikvah', autoRotate: true, realisticLighting: false, v: 4 },
    stored
  );
}
export function saveSettings(s) { saveJSON('settings', s); }

// Keep legacy numeric keys for the first profile. A second player gets a
// separate namespace, including on a shared phone. Leaderboard links never
// write to this store.
// Apply the same rules to typed names, restored profiles and outgoing scores.
export function playerName(raw) {
  if (typeof raw !== 'string') return '';
  const name = raw.replace(/[\u200b\u2060\ufeff]/g, '').trim().slice(0, 24).trim();
  if (/^(someone|guest|anonymous)$/i.test(name) || Object.hasOwn(Object.prototype, name.toLowerCase())) return '';
  return name;
}

export function profileKey() {
  return playerName(loadJSON('social.active', '')).toLowerCase();
}

export function claimHistory() {
  const owner = playerName(loadJSON('historyOwner', '')).toLowerCase() || profileKey();
  if (owner && !loadJSON('historyOwner', '')) saveJSON('historyOwner', owner);
  return owner;
}

export function loadHistory() {
  const history = loadJSON('history', {});
  const key = profileKey();
  // A player's games may have been saved as both primary and secondary
  // on different devices. Prefer the current primary entry for duplicates.
  const visible = {};
  const primary = key === claimHistory();
  for (const [id, rec] of Object.entries(history)) {
    const match = /^(?:(.+)\|)?([1-9]\d*)$/.exec(id);
    if (!match) continue;
    const [, owner, puzzle] = match;
    if (owner ? !key || owner.trim().toLowerCase() !== key : !primary) continue;
    if (!visible[puzzle] || !owner) visible[puzzle] = rec;
  }
  return visible;
}

export function recordDailyResult(puzzleNumber, rounds, total) {
  if (dailyAlreadyPlayed(puzzleNumber)) return loadHistory();
  const history = loadJSON('history', {});
  const key = profileKey();
  const id = key === claimHistory() ? puzzleNumber : key + '|' + puzzleNumber;
  history[id] = { date: todayKey(), total, rounds, gen: DAILY_GENERATION };
  saveJSON('history', history);
  return loadHistory();
}

export function dailyAlreadyPlayed(puzzleNumber) {
  const history = loadHistory();
  const rec = history[puzzleNumber] || null;
  // A result recorded under an older generation doesn't block a replay
  // (the day was re-dealt with different locations).
  if (rec && (rec.gen || 1) !== DAILY_GENERATION) return null;
  return rec;
}

export function computeStreak() {
  const history = loadHistory();
  const nums = Object.keys(history).map(Number).sort((a, b) => b - a);
  if (!nums.length) return { streak: 0, played: 0, best: 0, average: 0 };
  const today = puzzleNumberForToday();
  let streak = 0;
  let cursor = history[today] ? today : today - 1;
  while (history[cursor]) { streak++; cursor--; }
  const totals = nums.map((n) => history[n].total);
  const best = Math.max(...totals);
  const average = Math.round(totals.reduce((a, b) => a + b, 0) / totals.length);
  return { streak, first: nums.at(-1), played: nums.length, best, average };
}

// ---------- share ----------

export function buildShareText(puzzleNumber, rounds, total, isPractice) {
  const emojis = rounds.map((r) => emojiForScore(r.score)).join('');
  const title = isPractice ? 'MTap practice' : `MTap #${puzzleNumber}`;
  const news = rounds.some((r) => r.isNews || r.target?.isNews) ? ' 📰' : '';
  return `${title}${news} 🌍 ${total}/${MAX_GAME_SCORE}\n${emojis}`;
}

// Multiplier for a given 0-based round index (shared by UI + reconstruction).
export function multiplierForRound(i) { return ROUND_MULTIPLIERS[i] || 1; }

// ---------- game state machine ----------

export const FAMILY_ROUND_MULTIPLIER = 2;

export class GameSession {
  // opts.locations: an explicit deal (a replayed prior day, or the five places
  // carried in a head-to-head link). opts.replayOf / opts.challenge are labels
  // the UI reads; a session with either is always isPractice (never recorded).
  constructor(seed, isPractice, excludeNames = null, opts = {}) {
    this.seed = seed;
    this.isPractice = isPractice;
    this.replayOf = opts.replayOf || null;
    this.challenge = opts.challenge || null;
    // A family bonus must never mutate the shared daily cache.
    this.locations = opts.locations ? opts.locations.slice() : isPractice
      ? pickLocations(seed, excludeNames, { pool: practicePool, strict: true })
      : dailyPicksFor(seed).slice();
    // Use a practice-only nature shape while fresh shapes are available.
    if (isPractice && !opts.locations) {
      this.locations = injectFeature(this.locations, mulberry32(seed * 31 + 5), new Set(excludeNames || []), [...practiceFeatures]);
    }
    this.roundIndex = 0;
    this.results = [];
  }

  // Adds a 6th "Family Round" from the shared family places pack. Its points are
  // a BONUS tracked separately so leaderboard totals stay comparable (/1000)
  // between family members with and without the pack.
  appendFamilyRound(place) {
    if (!place || this.locations.some((l) => l.isFamily)) return;
    this.locations.push({
      name: place.name,
      lat: place.lat,
      lng: place.lng,
      country: place.country,
      continent: place.continent,
      fact: place.fact || '',
      by: place.by || '',
      hint: place.hint || '',
      photo: place.photo || null,
      photoId: place.photoId || null,
      date: place.date || null,
      isFamily: true,
    });
  }

  get currentLocation() { return this.locations[this.roundIndex]; }
  get currentMultiplier() {
    const loc = this.currentLocation;
    if (loc && loc.isFamily) return FAMILY_ROUND_MULTIPLIER;
    return ROUND_MULTIPLIERS[this.roundIndex] || 1;
  }
  get totalScore() { return this.results.filter((r) => !r.isBonus).reduce((a, r) => a + r.points, 0); }
  get bonusScore() { return this.results.filter((r) => r.isBonus).reduce((a, r) => a + r.points, 0); }
  get isOver() { return this.roundIndex >= this.locations.length; }

  submitGuess(lat, lng) {
    const target = this.currentLocation;
    const result = scoreGuess(lat, lng, target);
    result.target = target;
    result.guess = { lat, lng };
    // score = base accuracy 0-100; points = score x round multiplier (what totals up).
    result.multiplier = this.currentMultiplier;
    result.points = result.score * result.multiplier;
    result.isBonus = !!target.isFamily;
    result.precisionBonus = landmarkBonus(target, result.distanceKm);
    this.results.push(result);
    return result;
  }

  nextRound() { this.roundIndex++; }
}
