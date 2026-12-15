# MTap 🌍 (formerly MarcTap)

A daily 3D-globe geography guessing game, inspired by the tap-the-map genre but built
from scratch with original code, data, and design.

Five places a day. Spin the globe, drop a pin, fine-tune it, confirm your guess.
The closer you are, the more points you score — up to 100 per round before multipliers, 1,000 per game.

## The MTap twist: no accidental guesses

Unlike most tap-the-map games where one stray touch locks in your answer:

- **Tap** drops a *candidate* pin — nothing is submitted yet.
- **Drag the pin** anywhere, or use the **nudge pad** (or arrow keys) for metre-level precision.
- Press **Confirm** (or Enter) to lock it in — or **double-tap** to place-and-confirm in one go.
- **Clear** (or Esc) removes the pin so you can rethink.

## Scoring

Base accuracy per round — calibrated 1:1 against maptap.gg (probed live 2026-07-23):

| Result | Base points |
|---|---|
| Distance d | `round(100 · e^(−d/4643 km))` — halves every ~3,200 km |
| Within ~23 km | **100** (bullseye) |
| 300 km away | ≈**94** |
| 1,000 km away | ≈**81** |
| Right country | accuracy rescaled into [25, 100], boost capped at **80** |
| Right continent (on land) | same rescale with floor **10**, capped at **80** |

The country/continent boost never lowers a good raw distance score.

Rounds ramp in difficulty and the base score is multiplied MapTap-style:
rounds 1–2 (easy) **×1**, round 3 (medium) **×2**, rounds 4–5 (hard) **×3**.
Perfect game = **1000**.

Everyone in the world gets the same 5 places each day (deterministic date-seeded pick
from more than 2,000 locations). Practice draws from its own pool.
Results, streaks, and stats persist in `localStorage`. Share button copies an emoji
scorecard to the clipboard. After a game, **Explore the locations** puts numbered
markers on the globe — spin it, tap a marker (or use ‹ › / arrow keys), and read
about each place and how close you got.

## World headlines

From puzzle #148 the daily publisher checks three spaced days each Monday–Sunday
week. The days vary. One of the five rounds can feature a major world headline,
especially an earthquake, flood or volcanic eruption. Two independent international
reports from the preceding 72 hours are required, including a lead world story.
After guessing, players can open both reports. When nothing qualifies the regular
puzzle stands. The [publisher guide](CLAUDE.md) covers selection and validation.

## Keeping places fresh

Starting with puzzle #148, every daily answer is checked against the previous
365 puzzles. A name match (ignoring case, accents and punctuation) or a pin
less than 5 km away blocks the place. A place used on #146 is next eligible
on #512. Broader spacing of 100 km is a preference. The expanded catalogue supports
a daily Jewish heritage round plus three nature rounds each week. Every
eight puzzles there are two hiking slots and one airport slot. If a special
slot has no eligible answer, a fresh ordinary place stays in the game.
Even forced news is subject to the year rule.

**My globe & collections** tracks places from the three new sets in
[World collections](docs/collections.md). Choose one to see only those
pins. Select it again to return to the full globe.

Practice draws from a separate selection of curated places and 2,000 cities
from the existing Wikidata tiles. Practice and family bonus history are kept
on each device. Explicit replays and challenge links reproduce the requested
game. If practice runs out of fresh places it offers the archive.

Before changing the deal, preserve the last published puzzle with a new
fixture in `scripts/capture-deal-oracle.mjs`. Keep all catalogues append-only
and add a pool tier before expanding the daily list. For practice additions,
raise the limit in `scripts/build-practice.mjs` and run it to append cities.
Run `node scripts/validate-news.mjs` before scheduling news and `npm test`
before publishing. The deployment tests verify frozen puzzles, 1,400 daily
deals and a full year of practice.

## Desktop shortcut

`scripts\install-shortcut.ps1` creates an **MTap** icon on the Desktop. It launches
`scripts\launch-marctap.vbs`, which silently starts the local server (serving `dist/`)
if it isn't already running and opens the game in the default browser.
`scripts\make-icon.ps1` regenerates `assets\marctap.ico`.

## Social features (serverless by design)

The Liss & Spellman family layer — everything lives in each device's `localStorage`
and travels between family members as base64 payloads in share-link URL hashes
(`#mt=...`). The family group chat IS the network: no server, no accounts, nothing
personal in this public repo.

- **Profiles** — "Who's playing?" on first visit; returning players get greeted by
  name with their streak. Multiple players per device; switch in Settings.
- **Leaderboard** — 🏆 per-player today/best/avg/streak. Opening anyone's shared
  result link merges their score into your board, so everyone converges.
- **Challenges** — every shared score doubles as a challenge link; the recipient
  sees "beat it!" before playing and a head-to-head verdict after.
- **Family places** — 🏠 anyone can pin a meaningful spot (name-as-clue + fun fact
  + "added by"), share it as a link, and every family member's daily game gains a
  ×2 **Family Round**. Its points are a separate bonus so leaderboard totals stay
  comparable (/1000) whether or not you have the pack.

## Accounts (optional, off by default)

The Settings screen has an email/password Account section for cross-device sync
(scores, streaks, family places, crew). It stays hidden-as-"coming soon" until
Firebase is configured — a one-time free setup (~5 minutes): follow the numbered
steps in [src/firebase-config.js](src/firebase-config.js), paste the web config
into that file, and push. The Firebase SDK loads from Google's CDN only when
configured; with it off, the game remains fully serverless. Sync is a two-way
merge (best score per puzzle wins, places/crew union), so no device loses data.

## Run it locally

```
npm install
npm run dev
```

Open http://localhost:5210

## Move it to a hosted website

The game is a **fully static site** — no server, no database, no accounts. Any static
host works (Netlify, Vercel, GitHub Pages, Cloudflare Pages, an S3 bucket, or a plain
folder on any web server).

```
npm run build
```

Then upload the contents of `dist/` anywhere. That's it. The build uses relative paths
(`base: './'`), so it works from a domain root **or** a subdirectory. Three concurrent
users? It would shrug at three thousand — it's just files.

To test the production build locally first: `npm run preview`

## Tech

- [three.js](https://threejs.org/) — WebGL globe, pins, arcs, camera flights
- [Vite](https://vitejs.dev/) — dev server & bundler
- [NASA Blue Marble](https://visibleearth.nasa.gov/) topography + bathymetry imagery
  (public domain) — the globe surface, with country borders and a faint graticule
  composited on at load; oceans get a specular sun glint via a generated water mask
- [Sentinel-2 cloudless](https://s2maps.eu) by EOX IT Services GmbH (free for
  non-commercial use with attribution) — streamed as zoom detail: when the camera
  gets close, visible-region tiles are fetched, resampled from mercator onto an
  equirectangular patch (borders redrawn), and cross-faded over the base globe.
  Self-disables gracefully when offline.
- [Natural Earth](https://www.naturalearthdata.com/) 1:50m country boundaries (public domain) —
  border overlay + point-in-polygon country detection (and a painted-map fallback if the
  imagery can't load)
- No other runtime dependencies; sounds are synthesized with WebAudio, icons are emoji

## Project layout

```
index.html            app shell (screens, modals, HUD)
src/main.js           boot + UI wiring
src/globe.js          three.js globe, picking, draggable pin, arcs, camera flights
src/game.js           rounds, scoring, persistence, share text
src/geo.js            haversine, point-in-polygon country lookup
src/locations.js      curated location database (edit me to add places!)
src/rng.js            seeded RNG + daily puzzle number
public/data/          Natural Earth countries GeoJSON
```

### Adding locations

Append to `src/locations.js`. `country` must match the Natural Earth `NAME` property
for the right-country bonus to trigger (check `public/data/countries-50m.geojson`).
`diff` is 1 (famous) to 3 (tricky). The target difficulty order is `[1,1,2,3,3]`.
