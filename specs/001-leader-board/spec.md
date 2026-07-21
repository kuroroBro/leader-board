# Feature Specification: Leader Board

**Feature branch**: `001-leader-board`
**Status**: Implemented (Firestore-backed, v2 architecture)
**Created**: 2026-07-20
**Revised**: 2026-07-20 — migrated from per-device localStorage + cross-origin
bridge iframes to a shared Firestore database. See
[tasks.md](./tasks.md)'s "Migration" section for the full history and why.

## Overview

Leader Board is a cross-game results board for the PartyGames portfolio.
Every quiz game in the portfolio (game-house, trivia-time, one-percent,
partyof-two, and any future host-authoritative show) records a compact
result entry when a show ends. The Leader Board site reads those entries and
renders a filterable standings view: who won, in which game, on which date,
with what score.

No game-specific server or account system exists — this project does not
run or maintain any backend of its own. Results are written directly from
each game's browser to a shared **Firestore** database (an existing Firebase
project already used by a sibling project, `narabu`) and read directly by
the board from the same database. This means results are visible from *any*
device, not just the device that hosted the show — a meaningful change from
the original per-device design (see below).

## Shared database, not per-device storage

The original design stored results in each game's own `localStorage` (one
origin per game) and had the board pull from every registered game via a
hidden cross-origin `<iframe>` + `postMessage` bridge. That had a real,
unfixable-without-a-server flaw: Safari's Intelligent Tracking Prevention
silently blocked the bridge iframes from reading a game's storage as a
third-party context, so results never showed up for Safari/iOS visitors —
confirmed against production. Full history in tasks.md.

The current design instead has every wired game write directly to one
shared Firestore collection (`leaderboardShows`), and the board reads
directly from that same collection:

- No per-origin storage, no bridge, no browser-engine-specific blocking.
- Results are visible from any device/browser, not just the Host's own.
- Public write access is schema-validated by Firestore Security Rules (see
  `README.md`'s "Firestore setup"), not by an account system — there is no
  login anywhere in this project.
- No delete path exists anywhere, on the board or in any game's recorder
  (see US-5 below) — an explicit product decision, not a technical limit.

## User stories

### US-1: Record results automatically

As a Host, when a show I am hosting ends, its result is recorded
automatically so that the leaderboard fills up without anyone doing
anything.

Acceptance criteria:

- A result entry is written exactly once per finished show, at the moment
  the game transitions to its final/over phase, on the Host device only.
- Contestant devices never record entries (the Host's copy is authoritative,
  same as live game state).
- An entry records: schema version, game id, game display name, finish
  timestamp, the final per-player and per-team scores with display names,
  and the winner(s). (Firestore assigns its own document id — the schema no
  longer needs to generate one.)
- Rematches record a fresh entry per finished show.
- Recording must never break the game: write failures (offline, network,
  quota, or — before the Security Rule is live — a rejected write) are
  swallowed after a console warning, and the reveal/final screen renders as
  before.

### US-2: View the leaderboard

As anyone, I can open the Leader Board site from any device and see
standings aggregated across every wired game.

Acceptance criteria:

- The board reads every entry from the shared Firestore collection and
  merges/dedupes by document id.
- If the read fails (offline, misconfigured rule), the board shows a plain
  status message — never a blank page or a crash.
- The standings table shows each player's total points, wins, shows played,
  and win rate. It can be ranked by total points (default) or by wins —
  a toggle switches between them without reloading; whichever isn't active
  is still visible as a column either way.
- A recent-results view lists the 3 most recently finished shows matching
  the active filters (game, date, players, scores, winners), newest first.
  If more than 3 shows match, the panel says how many are hidden (e.g.
  "last 3 of 12 games").

### US-3: Filter the leaderboard

As a viewer, I can narrow the board so that standings answer the question I
actually have ("who won the most Party of Two games this month?").

Acceptance criteria:

- Filter by game: any subset of registered games.
- Filter by date: preset ranges (today, last 7 days, last 30 days, all time)
  plus a custom from/to date pair.
- Filter by player display name: free-text match against recorded names.
  For standings specifically, this narrows the table to the matched
  player's own row(s) rather than every co-player who ever shared a show
  with them (which would otherwise be everyone, in a paired game).
- Filters combine (AND) and update both the standings and recent-results
  views without a page reload.
- An empty filter result states plainly that no recorded shows match, and
  which filters are active.

### US-4: Wire a game to the leaderboard quickly

As the portfolio owner, I can run a repeatable setup procedure against any
game folder so that adding leaderboard support is minutes of mechanical work,
not a re-design.

Acceptance criteria:

- A `setup-leaderboard [folder name]` skill walks through: vendoring the
  shared recorder module and Firebase config, calling the recorder at the
  game's over-phase transition, and registering the game in the Leader
  Board's game registry.
- The procedure works for any game following this portfolio's conventions
  (host-authoritative state, an over/final phase) without modifying the
  game's rules engine semantics.
- The procedure ends with verification: engine tests still pass, and a
  recorded entry appears after a finished show.

### US-5: No reset, by design

There is no reset/delete functionality anywhere in this project — not on
the board, not in any game's recorder. This was an explicit product
decision when moving to a shared database (owner choice, 2026-07-20):
Firestore Security Rules deny client-side delete outright, matching the
same pattern the shared project (`narabu`) already uses for its own data.
Clearing entries, if ever needed, is a manual Firebase console action, not
an in-app feature.

## Out of scope

- A game-specific server, accounts, or login of any kind.
- Editing or hand-adding entries.
- Player identity beyond display names. The same person typing "Bob" and
  "bob" is merged case-insensitively; beyond that, names are taken as-is.
- Recording partial/abandoned shows.
- Non-quiz games in the portfolio (single-purpose toys with no scored end
  state) — they may adopt the schema later but are not part of this feature.
- Deep abuse protection (rate limiting, Firebase App Check) — assessed and
  deliberately deferred; see tasks.md's "Abuse protection" section for the
  reasoning and what a future pass would add.
- Read optimization (`limit()`/`orderBy` queries, pre-aggregated stats,
  persistent local cache) — the board currently reads the whole
  `leaderboardShows` collection on every load; assessed and deliberately
  deferred, see tasks.md's "Read optimization" section.

## Recorded entry schema (v1)

```json
{
  "v": 1,
  "game": "partyof-two",
  "gameName": "Party of Two",
  "at": 1750000000000,
  "players": [ { "name": "Alice", "score": 4 }, { "name": "Bob", "score": 4 } ],
  "teams": [ { "name": "Alice + Bob", "members": ["Alice", "Bob"], "score": 4 } ],
  "winners": ["Alice", "Bob"],
  "meta": { "modes": ["averages", "emojis"], "questions": 10 }
}
```

- One Firestore document per finished show, in the `leaderboardShows`
  collection — the document id (Firestore's own auto-generated id) serves
  the same role the old schema's hand-generated `id` field did.
- `teams` is optional (games without team play omit it); `winners` always
  lists player display names, so cross-game standings need only `players`
  and `winners`.
- `meta` is a free-form, game-specific object; the board displays it
  opportunistically and never depends on it.
