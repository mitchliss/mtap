// Validate against the puzzle date, never the player's clock. Replays and
// challenge links must still work long after the reports leave the front page.
export const HEADLINE_START = 148;
const DAY = 86400000;
export const puzzleStartUtcMs = pn => Date.UTC(2026, 6, 22) + (pn - 1) * DAY;

const outlets = {
  'reuters.com': 'Reuters', 'apnews.com': 'AP', 'bbc.com': 'BBC', 'bbc.co.uk': 'BBC',
  'aljazeera.com': 'Al Jazeera', 'cnn.com': 'CNN', 'theguardian.com': 'The Guardian',
  'france24.com': 'France 24', 'dw.com': 'DW', 'nytimes.com': 'NY Times',
  'washingtonpost.com': 'Washington Post', 'abc.net.au': 'ABC Australia',
  'nhk.or.jp': 'NHK', 'cbc.ca': 'CBC', 'npr.org': 'NPR', 'euronews.com': 'Euronews',
  'ft.com': 'Financial Times', 'news.sky.com': 'Sky News', 'cbsnews.com': 'CBS News',
  'nbcnews.com': 'NBC News', 'abcnews.go.com': 'ABC News', 'scmp.com': 'SCMP',
};

export function reportOutlet(url) {
  if (typeof url !== 'string') return null;
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || u.port ||
        !u.pathname.split('/').some(s => s.length >= 8)) return null;
    const host = u.hostname.replace(/^www\./, '');
    return Object.hasOwn(outlets, host) ? outlets[host] : null;
  } catch { return null; }
}

export const headlineLabels = {
  earthquake: 'Earthquake', flood: 'Flood', eruption: 'Volcanic eruption',
  storm: 'Major storm', wildfire: 'Wildfire', tsunami: 'Tsunami',
  landslide: 'Landslide', world: 'World headline',
};

// Prominence and independent reporting require editorial review by the daily
// routine. Enforce the evidence it must supply, even on manual submissions.
export function headlineErrors(entry, history = []) {
  if (entry.pn < HEADLINE_START) return [];
  const errors = [];
  const { headline: h, pn, quake } = entry;
  if (!h || typeof h !== 'object') return ['major world headline required (see CLAUDE.md for evidence and format)'];
  if (!Object.hasOwn(headlineLabels, h.kind)) errors.push('invalid headline kind');
  if (h.kind === 'earthquake' ? !quake : quake !== undefined) errors.push('earthquake headlines require USGS quake data and matching kind');
  if (typeof h.id !== 'string' || !/^[a-z0-9-]{6,80}$/.test(h.id)) errors.push('missing stable event id');
  if (typeof h.impact !== 'string' || h.impact.trim().length < 30) errors.push('explain the major impact');
  const start = puzzleStartUtcMs(pn);
  const recent = time => Number.isFinite(time) && time <= start && time >= start - 3 * DAY;
  if (quake && !recent(Date.parse(quake.time))) errors.push('earthquake must be within 72 hours before puzzle');
  const reports = Array.isArray(h.reports) ? h.reports : [];
  const publishers = reports.map(r => reportOutlet(r?.url));
  if (!h.lead || !publishers.includes(h.lead)) errors.push('name the reporting outlet that featured this as a lead world story');
  if (reports.length !== 2 || publishers.includes(null) || new Set(publishers).size !== 2) {
    errors.push('provide two independent international article URLs');
  }
  for (const r of reports) {
    if (typeof r?.published !== 'string' || !r.published.endsWith('Z') || !recent(Date.parse(r.published))) {
      errors.push('reports must be published within 72 hours before puzzle (UTC ending Z)');
    }
    if (quake && Date.parse(r?.published) < Date.parse(quake.time)) errors.push('report predates earthquake');
  }
  for (const prior of history) {
    if (!prior?.headline || prior.pn >= pn) continue;
    if (prior.headline.id === h.id || (quake && prior.quake?.usgs === quake.usgs) ||
        reports.some(r => prior.headline.reports?.some?.(p => p?.url === r?.url))) {
      errors.push('repeated event or article from #' + prior.pn);
      break;
    }
  }
  return errors;
}
