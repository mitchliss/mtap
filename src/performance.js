import { dateForPuzzle } from './themes.js';

const mean = rows => rows.length ? rows.reduce((sum, r) => sum + r.total, 0) / rows.length : null;

// Puzzle numbers advance by local calendar day. Missing days break streaks
// and leave gaps in the plot, but never count as zero-point games.
export function performanceReport(history, today, days) {
  const all = Object.entries(history)
    .map(([key, rec]) => ({ day: Number(key), total: rec?.total, rounds: rec?.rounds }))
    .filter(r => Number.isInteger(r.day) && r.day > 0 && r.day <= today &&
      Number.isFinite(r.total) && r.total >= 0 && r.total <= 1000)
    .sort((a, b) => a.day - b.day);
  const start = days ? Math.max(1, today - days + 1) : all[0]?.day ?? today;
  const rows = all.filter(r => r.day >= start);
  const prior = days ? all.filter(r => r.day >= start - days && r.day < start) : [];
  let longest = 0, run = 0, previous = null, best = null;
  for (const row of rows) {
    run = row.day === previous + 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = row.day;
    if (!best || row.total >= best.total) best = row;
  }
  return { start, rows, best, longest, average: mean(rows), previous: mean(prior), hasHistory: !!all.length };
}

const short = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' });
const full = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const date = (day, fmt = short) => fmt.format(dateForPuzzle(day));

export function initPerformance(read) {
  const dialog = document.getElementById('performance');
  const el = id => dialog.querySelector('#perf-' + id);
  const ranges = [...dialog.querySelectorAll('[data-days]')];
  let days = 30, selected, report, today;

  function inspect(index) {
    const rows = report.rows;
    selected = Math.max(0, Math.min(index, rows.length - 1));
    const row = rows[selected];
    el('prev').disabled = selected === 0;
    el('next').disabled = selected === rows.length - 1;
    el('date').textContent = date(row.day, full) + ' · #' + row.day;
    el('score').textContent = row.total + ' / 1,000';
    el('plot').querySelector('.selected')?.classList.remove('selected');
    el('plot').children[selected].classList.add('selected');
    const rounds = Array.isArray(row.rounds) ? row.rounds.filter(r => r && !r.b) : [];
    el('rounds').replaceChildren();
    el('details').hidden = !rounds.length;
    for (const r of rounds) {
      const line = document.createElement('li');
      const points = document.createElement('b');
      points.textContent = r.points != null ? '+' + r.points : r.score + '%';
      line.append(r.name || 'Round', points);
      el('rounds').append(line);
    }
  }

  function render() {
    const source = read();
    today = source.today;
    el('name').textContent = source.name;
    report = performanceReport(source.history, today, days);
    const { start, rows, best, longest, average, previous, hasHistory } = report;
    ranges.forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.days) === days));
    el('empty').hidden = !!rows.length;
    el('data').hidden = !rows.length;
    el('empty').textContent = hasHistory ? 'No games in this period. Try All time.' :
      'Finish a daily game to see your first score here.';
    if (!rows.length) return;
    el('average').textContent = Math.round(average);
    el('games').textContent = rows.length;
    el('best').textContent = best.total;
    el('run').textContent = longest + (longest === 1 ? ' day' : ' days');
    const diff = Math.round(average - previous);
    el('change').textContent = !days ? 'First game · ' + date(start, full) :
      previous === null ? 'No games in the previous ' + days + ' days' :
      (diff === 0 ? 'Same average as' : Math.abs(diff) + (diff > 0 ? ' points above' : ' points below')) +
      ' the previous ' + days + ' days';
    const count = today - start + 1;
    el('first').textContent = date(start);
    el('last').textContent = count > 1 ? date(today) : '';
    el('mean').style.bottom = average / 10 + '%';
    el('plot').replaceChildren();
    rows.forEach(row => {
      const bar = document.createElement('i');
      bar.style.left = (row.day - start + .5) / count * 100 + '%';
      bar.style.width = Math.min(9, 75 / count) + '%';
      bar.style.height = row.total / 10 + '%';
      el('plot').append(bar);
    });
    el('details').open = false;
    inspect(rows.length - 1);
  }

  el('plot').onclick = e => {
    const box = el('plot').getBoundingClientRect();
    const target = report.start - .5 + (e.clientX - box.left) / box.width * (today - report.start + 1);
    let nearest = 0;
    report.rows.forEach((row, i, rows) => {
      if (Math.abs(row.day - target) < Math.abs(rows[nearest].day - target)) nearest = i;
    });
    inspect(nearest);
  };
  el('prev').onclick = () => inspect(selected - 1);
  el('next').onclick = () => inspect(selected + 1);
  el('best-day').onclick = () => inspect(report.rows.indexOf(report.best));
  ranges.forEach(b => b.onclick = () => { days = Number(b.dataset.days); render(); });
  el('close').onclick = () => dialog.close();
  return {
    open() {
      days = 30;
      render();
      dialog.showModal();
      dialog.scrollTop = 0;
    },
    refresh() {
      if (!dialog.open) return;
      if (!read().name) dialog.close();
      else render();
    },
  };
}
