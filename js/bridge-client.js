// Aggregates leaderboard entries across every registered game origin.
// Same-origin games (local dev serving the board from a game's own
// server) are read directly; everything else goes through a hidden
// leaderboard-bridge.html iframe over postMessage, per game.
const KEY = 'partyGames.leaderboard.v1';
const TIMEOUT_MS = 3000;

function readLocal() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function fetchViaBridge(origin, message) {
  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.style.display = 'none';
    iframe.src = `${origin}/leaderboard-bridge.html`;
    let done = false;
    const cleanup = () => { window.removeEventListener('message', onMessage); clearTimeout(timer); if (iframe.parentNode) iframe.parentNode.removeChild(iframe); };
    const finish = (result) => { if (done) return; done = true; cleanup(); resolve(result); };
    const onMessage = (event) => {
      if (event.origin !== origin || !event.data || event.data.type !== 'lb:entries') return;
      finish({ ok: true, entries: Array.isArray(event.data.entries) ? event.data.entries : [] });
    };
    const timer = setTimeout(() => finish({ ok: false, entries: [] }), TIMEOUT_MS);
    window.addEventListener('message', onMessage);
    iframe.onload = () => { try { iframe.contentWindow.postMessage(message, origin); } catch { finish({ ok: false, entries: [] }); } };
    iframe.onerror = () => finish({ ok: false, entries: [] });
    document.body.appendChild(iframe);
  });
}

// Returns { results: [{id, name, ok, entries}], entries: mergedRawArrays }
export async function fetchAllEntries(games) {
  const results = await Promise.all(games.map(async (g) => {
    if (g.origin === location.origin) {
      return { id: g.id, name: g.name, ok: true, entries: readLocal() };
    }
    const { ok, entries } = await fetchViaBridge(g.origin, { type: 'lb:request' });
    return { id: g.id, name: g.name, ok, entries };
  }));
  return { results, arrays: results.map((r) => r.entries) };
}

// Clears every registered game's history. Returns per-game outcomes so the
// UI can report any origin it could NOT reach/clear -- never silently
// assumes success.
export async function resetAllEntries(games) {
  const results = await Promise.all(games.map(async (g) => {
    if (g.origin === location.origin) {
      try { localStorage.removeItem(KEY); return { id: g.id, name: g.name, ok: true }; }
      catch { return { id: g.id, name: g.name, ok: false }; }
    }
    const { ok } = await fetchViaBridge(g.origin, { type: 'lb:clear' });
    return { id: g.id, name: g.name, ok };
  }));
  return results;
}

// Clears a single registered game's history.
export async function resetOneGame(game) {
  if (game.origin === location.origin) {
    try { localStorage.removeItem(KEY); return true; } catch { return false; }
  }
  const { ok } = await fetchViaBridge(game.origin, { type: 'lb:clear' });
  return ok;
}
