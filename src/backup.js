// Transfer one player's daily records between isolated browser stores.
// Never include accounts, the family pack, other players or shared scores.
import { claimHistory, loadHistory, loadJSON, saveJSON, profileKey, playerName, dailySeed, MAX_GAME_SCORE } from './game.js';

export function backupGames() {
  const player = profileKey();
  const games = loadHistory();
  if (!player || !Object.keys(games).length) throw Error('Select a player with saved games first.');
  return JSON.stringify({ format: 'mtap-days-1', player, games });
}

export function restoreGames(raw) {
  const invalid = () => { throw Error('Select a valid MTap games backup.'); };
  if (raw.length > 4000000) invalid();
  let data;
  try { data = JSON.parse(raw); } catch { invalid(); }
  if (data?.format !== 'mtap-days-1' || !data.games || !playerName(data.player)) invalid();
  const player = profileKey();
  if (!player || player !== data.player) throw Error('Switch to the player who saved this backup first.');
  const existing = loadHistory();
  const history = loadJSON('history', {});
  const prefix = player === claimHistory() ? '' : player + '|';
  const today = dailySeed();
  let added = 0;
  for (const [day, rec] of Object.entries(data.games)) {
    if (!/^[1-9]\d*$/.test(day) || Number(day) > today || !Number.isInteger(rec?.total)
      || rec.total < 0 || rec.total > MAX_GAME_SCORE || !Array.isArray(rec.rounds)
      || rec.rounds.length > 6 || rec.rounds.filter(r => !r?.b).length !== 5
      || rec.rounds.some(r => typeof r?.name !== 'string' || !Number.isFinite(r.score)
        || r.score < 0 || r.score > 100 || (r.points != null && !Number.isFinite(r.points))
        || (r.precisionBonus != null && !Number.isFinite(r.precisionBonus)))) invalid();
    if (existing[day]) continue;
    history[prefix + day] = rec;
    added++;
  }
  if (added) {
    saveJSON('history', history);
    if (Object.keys(loadHistory()).length !== Object.keys(existing).length + added)
      throw Error('Could not save these games. Keep the backup and check your browser storage.');
  }
  return added;
}
