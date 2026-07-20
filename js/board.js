// Pure Leader Board aggregation logic. No DOM, no storage, no iframes --
// mirrors the game.js convention used across this portfolio so it can be
// tested with Node's test runner in isolation from bridge-client.js.

function isValidEntry(e) {
  return e && typeof e === 'object'
    && e.v === 1
    && typeof e.id === 'string' && e.id
    && typeof e.game === 'string' && e.game
    && typeof e.at === 'number' && Number.isFinite(e.at)
    && Array.isArray(e.winners);
}

// Flattens per-game entry arrays into one list: drops malformed entries
// (wrong version, missing required fields), dedupes by id (first copy
// wins), sorted newest first.
export function mergeEntries(arrays) {
  const seen = new Set();
  const out = [];
  for (const arr of arrays || []) {
    if (!Array.isArray(arr)) continue;
    for (const e of arr) {
      if (!isValidEntry(e) || seen.has(e.id)) continue;
      seen.add(e.id);
      out.push(e);
    }
  }
  out.sort((a, b) => b.at - a.at);
  return out;
}

function entryPlayerNames(entry) {
  const names = (entry.players || []).map((p) => p.name);
  for (const t of entry.teams || []) for (const m of t.members || []) names.push(m);
  return names;
}

// filters: { games?: Set<string>|string[], from?: epochMs, to?: epochMs, player?: string }
// All provided filters AND together. `games` empty/undefined means all.
export function filterEntries(entries, filters = {}) {
  const games = filters.games ? new Set(filters.games) : null;
  const from = typeof filters.from === 'number' ? filters.from : null;
  const to = typeof filters.to === 'number' ? filters.to : null;
  const player = filters.player ? String(filters.player).trim().toLowerCase() : null;
  return entries.filter((e) => {
    if (games && games.size && !games.has(e.game)) return false;
    if (from !== null && e.at < from) return false;
    if (to !== null && e.at > to) return false;
    if (player) {
      const hit = entryPlayerNames(e).some((n) => n.toLowerCase().includes(player));
      if (!hit) return false;
    }
    return true;
  });
}

// Ranked player standings: total wins, shows played, win rate. Player
// names merge case-insensitively (first-seen casing is the display form).
// `sortBy` picks the ranking: 'points' (default -- total score summed
// across every recorded show desc, then wins desc, then name asc) or
// 'wins' (wins desc, then win rate desc, then name asc). Both `wins` and
// `points` are always computed regardless of `sortBy`, so callers can
// switch sort order without re-deriving standings from entries again.
export function standings(entries, { sortBy = 'points' } = {}) {
  const byKey = new Map();
  const bump = (name, won, score) => {
    const key = name.trim().toLowerCase();
    if (!key) return;
    let s = byKey.get(key);
    if (!s) { s = { name: name.trim(), wins: 0, played: 0, points: 0 }; byKey.set(key, s); }
    s.played += 1;
    if (won) s.wins += 1;
    s.points += Number(score) || 0;
  };
  for (const e of entries) {
    const winnerKeys = new Set((e.winners || []).map((w) => w.trim().toLowerCase()));
    for (const p of e.players || []) bump(p.name, winnerKeys.has(String(p.name).trim().toLowerCase()), p.score);
  }
  const rows = [...byKey.values()].map((s) => ({ ...s, winRate: s.played ? s.wins / s.played : 0 }));
  if (sortBy === 'points') rows.sort((a, b) => b.points - a.points || b.wins - a.wins || a.name.localeCompare(b.name));
  else rows.sort((a, b) => b.wins - a.wins || b.winRate - a.winRate || a.name.localeCompare(b.name));
  return rows;
}

// Per-game summary for the storage/status panel: entry count and most
// recent finish time seen in the given entries.
export function gameSummary(entries) {
  const byGame = new Map();
  for (const e of entries) {
    let g = byGame.get(e.game);
    if (!g) { g = { game: e.game, gameName: e.gameName || e.game, count: 0, lastAt: 0 }; byGame.set(e.game, g); }
    g.count += 1;
    if (e.at > g.lastAt) g.lastAt = e.at;
    if (e.gameName) g.gameName = e.gameName;
  }
  return [...byGame.values()].sort((a, b) => b.count - a.count);
}
