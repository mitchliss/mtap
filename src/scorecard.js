import { ROUND_MULTIPLIERS, MAX_ROUND_SCORE } from './game.js';

// Count only the scored rounds. A tie needs one more point, and a final
// triple can only land on a multiple of three.
export function challengeHint(rival, total, index) {
  const remaining = ROUND_MULTIPLIERS.slice(index);
  if (!rival || !remaining.length) return '';
  const available = remaining.reduce((sum, m) => sum + m * MAX_ROUND_SCORE, 0);
  const gap = rival.score - total;
  if (gap < 0) return `Ahead of ${rival.name} by ${-gap}`;
  if (gap > available) return `${rival.name} scored ${rival.score} · Aim for ${total + available}`;
  if (gap === available) return `Perfect ${remaining.length === 1 ? 'pin' : 'pins'} to tie ${rival.name}`;
  if (remaining.length === 1) return `${Math.ceil((gap + 1) / remaining[0])}% to beat ${rival.name}’s ${rival.score}`;
  return `Beat ${rival.name}’s ${rival.score} · ${available} points left`;
}

export function biggestMiss(rounds) {
  let index = -1, loss = 0;
  rounds.forEach((r, i) => {
    const missed = (MAX_ROUND_SCORE - r.score) * (r.multiplier || 1);
    if (!r.b && missed > loss) { index = i; loss = missed; }
  });
  return index;
}
