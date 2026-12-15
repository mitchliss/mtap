# MTap daily news publisher

The owner updated the news policy for puzzle 148 onward. These rules supersede the earlier roll, source and override rules in PLAN.md. Use the existing daily run. No change to its clock, deployment or separate live map feed.

1. Check tomorrow's puzzle in America/New_York. Use the actual exported `newsRollFor(pn)` in `src/news.js` each day. Ignore any old inline probability formula. Stop if false or already scheduled. Never edit a published game or backfill a missed day.
2. Review the leading world stories on major international news services. Prioritize consequential earthquakes, floods, eruptions, tsunamis, cyclones and wildfires. Other exceptional world events qualify if they make a compelling geography clue. Require prominent placement among a major outlet's top world headlines and independent confirmation by a second international newsroom. Open and verify both reports. Two copies of one wire story count once. A syndicated item, automated alert, routine weather, local record or unconfirmed claim alone never qualifies. Skip routine conflict updates and sensational descriptions.
3. Identify the concrete impact that made it world news, such as widespread evacuations or cross-border disruption. Confirm the affected place using authoritative information, including USGS for quakes. Use a point a player could reasonably locate. Never move a pin to evade spacing. Avoid repeating an incident under another name. No qualifying event or uncertain details means no edit. Leave the normal five rounds intact.
4. Append just one entry to NEWS in `src/news.js` with the usual location fields, a concise clue that leaves the answer open and a dated factual reveal. Add this nested field, replacing each placeholder with verified data.

```js
headline: {
  id: '<stable-lowercase-incident-slug>',
  kind: '<earthquake|flood|eruption|tsunami|storm|wildfire|landslide|world>',
  lead: '<outlet name as returned by reportOutlet(url)>',
  impact: '<one sentence on why the event is a leading world story>',
  reports: [
    { url: '<direct HTTPS article>', published: '<UTC timestamp ending in Z>' },
    { url: '<second article>', published: '<UTC timestamp ending in Z>' },
  ],
},
```

Both articles must already be published and fall within 72 hours before the puzzle date at 00:00 UTC. See `src/headlines.js` for supported outlets. For an earthquake include the top-level `quake` field with USGS mag, depthKm, time (UTC ending in Z) and usgs event ID. The quake must also fall within those 72 hours and precede both articles. Check actual publication times. Never invent timestamps, headlines or sources.

5. Run `node scripts/validate-news.mjs`, `npm test` and `npm run build` before publishing. If a candidate fails, fix verified metadata, find another qualifying story or skip. Never relax the checks. Commit only the scheduled data, with the article links in the commit body. Keep live map updates separate.
