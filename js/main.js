import { initializeApp, getApps } from 'https://www.gstatic.com/firebasejs/12.15.0/firebase-app.js';
import { getFirestore, collection, getDocs } from 'https://www.gstatic.com/firebasejs/12.15.0/firebase-firestore.js';
import { firebaseConfig, LEADERBOARD_COLLECTION } from './firebase-config.js';
import { GAMES } from './games.js';
import { mergeEntries, filterEntries, standings, gameSummary } from './board.js';

const $ = (id) => document.getElementById(id);

function db() {
  const app = getApps()[0] || initializeApp(firebaseConfig);
  return getFirestore(app);
}

let allEntries = [];      // merged, validated, all games, unfiltered
let filters = { games: new Set(), from: null, to: null, player: '' };
let standingsSortBy = 'points';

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
    tr.innerHTML = `<td class="rank">${i + 1}</td><td class="name"><span class="medal">${medal(i)}</span></td><td class="num">${r.points}</td><td class="num">${r.wins}</td><td class="num">${r.played}</td><td class="num">${pct}%</td>`;
    tr.querySelector('.name').append(r.name);
    return tr;
  }));
  $('standings-empty').classList.toggle('hidden', rows.length > 0);
}

const RECENT_LIMIT = 3;

function renderRecent(entries) {
  $('recent-count').textContent = entries.length
    ? entries.length > RECENT_LIMIT
      ? `last ${RECENT_LIMIT} of ${entries.length} game${entries.length === 1 ? '' : 's'}`
      : `${entries.length} game${entries.length === 1 ? '' : 's'}`
    : '';
  $('recent-list').replaceChildren(...entries.slice(0, RECENT_LIMIT).map((e) => {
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

// Read-only: every wired game shares one Firestore collection now, so
// there's no per-origin availability to report and no client-side delete
// (Firestore rules deny it -- see README.md's "Firestore setup" section).
function renderStorage() {
  const summary = gameSummary(allEntries);
  const byGame = Object.fromEntries(summary.map((s) => [s.game, s]));
  $('storage-rows').replaceChildren(...GAMES.map((g) => {
    const s = byGame[g.id];
    const row = document.createElement('div'); row.className = 'storage-row';
    const label = document.createElement('span');
    label.innerHTML = `<span class="status-dot"></span>`;
    const count = s ? s.count : 0;
    label.append(`${g.name}: ${count} game${count === 1 ? '' : 's'}`);
    row.append(label);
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
  const rows = standings(gameAndDate, { sortBy: standingsSortBy }).filter((r) => !filters.player || r.name.toLowerCase().includes(filters.player.trim().toLowerCase()));
  renderStandingsRows(rows);
  renderRecent(withPlayer);
  renderStorage();
  $('status-line').textContent = `Loaded ${allEntries.length} recorded game${allEntries.length === 1 ? '' : 's'} across ${GAMES.length} title${GAMES.length === 1 ? '' : 's'}.`;
}

async function load() {
  $('status-line').textContent = 'Loading…';
  try {
    const snap = await getDocs(collection(db(), LEADERBOARD_COLLECTION));
    const raw = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    allEntries = mergeEntries([raw]);
    render();
  } catch (e) {
    console.warn('leaderboard: could not load entries', e);
    $('status-line').innerHTML = `<span class="warn">Could not load the leaderboard right now. Check your connection and try again.</span>`;
  }
}

$('filter-player').oninput = (e) => { filters.player = e.target.value; render(); };
$('filter-from').onchange = () => { document.querySelectorAll('.chip[data-range]').forEach((c) => c.classList.remove('is-active')); filters.from = $('filter-from').value ? dayStartMs($('filter-from').value) : null; render(); };
$('filter-to').onchange = () => { document.querySelectorAll('.chip[data-range]').forEach((c) => c.classList.remove('is-active')); filters.to = $('filter-to').value ? dayEndMs($('filter-to').value) : null; render(); };
document.querySelectorAll('.chip[data-range]').forEach((c) => c.onclick = () => applyPresetRange(c.dataset.range));
document.querySelectorAll('.chip[data-sort]').forEach((c) => c.onclick = () => {
  standingsSortBy = c.dataset.sort;
  document.querySelectorAll('.chip[data-sort]').forEach((x) => x.classList.toggle('is-active', x === c));
  render();
});
$('clear-filters-btn').onclick = () => { filters = { games: new Set(), from: null, to: null, player: '' }; $('filter-player').value = ''; $('filter-from').value = ''; $('filter-to').value = ''; renderGameChips(); applyPresetRange('all'); };
$('refresh-btn').onclick = load;

renderGameChips();
load();
