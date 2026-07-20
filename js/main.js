import { GAMES } from './games.js';
import { fetchAllEntries, resetAllEntries, resetOneGame } from './bridge-client.js';
import { mergeEntries, filterEntries, standings, gameSummary } from './board.js';

const $ = (id) => document.getElementById(id);

let allEntries = [];      // merged, validated, all games, unfiltered
let fetchResults = [];    // [{id, name, ok, entries}] per registered game
let filters = { games: new Set(), from: null, to: null, player: '' };

// Safari's Intelligent Tracking Prevention blocks the hidden bridge
// iframes (js/bridge-client.js) from reading a game's localStorage as a
// third-party context -- confirmed against real Safari (Chrome and
// Playwright's own WebKit build do NOT reproduce this; it's an
// Apple-specific heuristic on top of generic WebKit). Every browser on
// iOS is affected too, since Apple requires them all to use Safari's
// engine regardless of the app name. No code fix exists for this without
// a server -- surface it instead of silently under-reporting results.
function isSafariOrIOS() {
  const ua = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (isIOS) return true;
  return /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(ua);
}
if (isSafariOrIOS()) document.getElementById('browser-note').classList.remove('hidden');

function dayStartMs(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); }
function dayEndMs(d) { const x = new Date(d); x.setHours(23, 59, 59, 999); return x.getTime(); }

function applyPresetRange(key) {
  const now = Date.now();
  if (key === 'today') { filters.from = dayStartMs(now); filters.to = dayEndMs(now); }
  else if (key === '7') { filters.from = now - 7 * 86400000; filters.to = now; }
  else if (key === '30') { filters.from = now - 30 * 86400000; filters.to = now; }
  else { filters.from = null; filters.to = null; }
  $('filter-from').value = ''; $('filter-to').value = '';
  document.querySelectorAll('.chip[data-range]').forEach((c) => c.classList.toggle('is-active', c.dataset.range === key));
  render();
}

function renderGameChips() {
  const row = $('filter-games');
  row.replaceChildren(...GAMES.map((g) => {
    const btn = document.createElement('button');
    btn.className = 'chip'; btn.type = 'button'; btn.textContent = g.name;
    btn.classList.toggle('is-active', filters.games.has(g.id));
    btn.onclick = () => { filters.games.has(g.id) ? filters.games.delete(g.id) : filters.games.add(g.id); renderGameChips(); render(); };
    return btn;
  }));
}

function medal(rank) { return rank === 0 ? '🥇' : rank === 1 ? '🥈' : rank === 2 ? '🥉' : ''; }

function renderStandingsRows(rows) {
  $('standings-count').textContent = rows.length ? `${rows.length} player${rows.length === 1 ? '' : 's'}` : '';
  $('standings-body').replaceChildren(...rows.map((r, i) => {
    const tr = document.createElement('tr');
    const pct = Math.round(r.winRate * 100);
    tr.innerHTML = `<td class="rank">${i + 1}</td><td class="name"><span class="medal">${medal(i)}</span></td><td class="num">${r.wins}</td><td class="num">${r.played}</td><td class="num">${pct}%</td>`;
    tr.querySelector('.name').append(r.name);
    return tr;
  }));
  $('standings-empty').classList.toggle('hidden', rows.length > 0);
}

function renderRecent(entries) {
  $('recent-count').textContent = entries.length ? `${entries.length} show${entries.length === 1 ? '' : 's'}` : '';
  $('recent-list').replaceChildren(...entries.slice(0, 100).map((e) => {
    const row = document.createElement('div'); row.className = 'recent-row';
    const top = document.createElement('div'); top.className = 'top-line';
    const gameName = document.createElement('span'); gameName.className = 'game-name'; gameName.textContent = e.gameName || e.game;
    const when = document.createElement('span'); when.className = 'when'; when.textContent = new Date(e.at).toLocaleString();
    top.append(gameName, when);
    const players = document.createElement('div'); players.className = 'players';
    players.textContent = (e.players || []).map((p) => `${p.name} (${p.score})`).join(' · ');
    const winners = document.createElement('div'); winners.className = 'winners';
    winners.textContent = `🏆 ${(e.winners || []).join(' & ') || '—'}`;
    row.append(top, players, winners);
    return row;
  }));
  $('recent-empty').classList.toggle('hidden', entries.length > 0);
}

function renderStorage() {
  const summary = gameSummary(allEntries);
  const byGame = Object.fromEntries(summary.map((s) => [s.game, s]));
  $('storage-rows').replaceChildren(...fetchResults.map((r) => {
    const s = byGame[r.id];
    const row = document.createElement('div'); row.className = 'storage-row' + (r.ok ? '' : ' unavailable');
    const label = document.createElement('span');
    label.innerHTML = `<span class="status-dot"></span>`;
    label.append(`${r.name}: ${r.ok ? `${s ? s.count : 0} shows` : 'unavailable'}`);
    const clearBtn = document.createElement('button'); clearBtn.className = 'btn btn-ghost btn-small'; clearBtn.textContent = 'Clear';
    clearBtn.disabled = !r.ok || !s || !s.count;
    clearBtn.onclick = () => confirmThen(`Clear ${r.name}'s history?`, `This deletes ${s ? s.count : 0} recorded show${s && s.count === 1 ? '' : 's'} for ${r.name} on this device. This cannot be undone.`, async () => {
      const ok = await resetOneGame(GAMES.find((g) => g.id === r.id));
      $('reset-report').classList.remove('hidden');
      $('reset-report').textContent = ok ? `Cleared ${r.name}.` : `Could not reach ${r.name} to clear it.`;
      await load();
    });
    row.append(label, clearBtn);
    return row;
  }));
}

function currentFilters() {
  return { games: filters.games, from: filters.from, to: filters.to, player: filters.player };
}

function render() {
  // The player filter narrows recent-results to shows that player was
  // actually in -- but for standings, "who's shown when I search Alice"
  // should be Alice's own row, not everyone who ever shared a show with
  // her (trivially everyone, in a paired game). So standings are computed
  // from the game/date filters only, then the rows themselves are
  // narrowed by name.
  const gameAndDate = filterEntries(allEntries, { games: filters.games, from: filters.from, to: filters.to });
  const withPlayer = filterEntries(allEntries, currentFilters());
  const rows = standings(gameAndDate).filter((r) => !filters.player || r.name.toLowerCase().includes(filters.player.trim().toLowerCase()));
  renderStandingsRows(rows);
  renderRecent(withPlayer);
  renderStorage();
  const unavailable = fetchResults.filter((r) => !r.ok);
  $('status-line').innerHTML = unavailable.length
    ? `<span class="warn">${unavailable.map((r) => r.name).join(', ')} unavailable — showing everything else.</span>`
    : `Loaded ${allEntries.length} recorded show${allEntries.length === 1 ? '' : 's'} from ${fetchResults.length} game${fetchResults.length === 1 ? '' : 's'}.`;
}

async function load() {
  $('status-line').textContent = 'Loading…';
  const { results, arrays } = await fetchAllEntries(GAMES);
  fetchResults = results;
  allEntries = mergeEntries(arrays);
  render();
}

function confirmThen(title, body, onConfirm) {
  const dialog = $('confirm-dialog');
  $('confirm-title').textContent = title;
  $('confirm-body').textContent = body;
  dialog.showModal();
  dialog.onclose = () => { if (dialog.returnValue === 'confirm') onConfirm(); };
}

$('filter-player').oninput = (e) => { filters.player = e.target.value; render(); };
$('filter-from').onchange = () => { document.querySelectorAll('.chip[data-range]').forEach((c) => c.classList.remove('is-active')); filters.from = $('filter-from').value ? dayStartMs($('filter-from').value) : null; render(); };
$('filter-to').onchange = () => { document.querySelectorAll('.chip[data-range]').forEach((c) => c.classList.remove('is-active')); filters.to = $('filter-to').value ? dayEndMs($('filter-to').value) : null; render(); };
document.querySelectorAll('.chip[data-range]').forEach((c) => c.onclick = () => applyPresetRange(c.dataset.range));
$('clear-filters-btn').onclick = () => { filters = { games: new Set(), from: null, to: null, player: '' }; $('filter-player').value = ''; $('filter-from').value = ''; $('filter-to').value = ''; renderGameChips(); applyPresetRange('all'); };
$('refresh-btn').onclick = load;
$('reset-all-btn').onclick = () => {
  const total = allEntries.length;
  confirmThen('Reset the entire leaderboard?', `This deletes all ${total} recorded show${total === 1 ? '' : 's'} across every game on this device. This cannot be undone.`, async () => {
    const results = await resetAllEntries(GAMES);
    const failed = results.filter((r) => !r.ok);
    $('reset-report').classList.remove('hidden');
    $('reset-report').innerHTML = failed.length
      ? `Reset ${results.length - failed.length}/${results.length} games. <span class="fail">Could not reach: ${failed.map((r) => r.name).join(', ')}.</span>`
      : `Reset all ${results.length} games.`;
    await load();
  });
};

renderGameChips();
load();
