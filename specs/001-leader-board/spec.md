# Feature Specification: Leader Board

**Feature branch**: `001-leader-board`
**Status**: Draft
**Created**: 2026-07-20

## Overview

Leader Board is a browser-based, cross-game results board for the PartyGames
portfolio. Every quiz game in the portfolio (game-house, trivia-time,
one-percent, partyof-two, and any future host-authoritative show) records a
compact result entry on the Host's device when a show ends. The Leader Board
site aggregates those entries and renders a filterable standings view: who
won, in which game, on which date, with what score.

All data resides in the Host's browser only. There is no server, no account,
and no network storage — consistent with the rest of this portfolio's
static-GitHub-Pages, zero-backend shape. A leaderboard is therefore local to
the device that hosted the shows (the family tablet, the party laptop), which
matches how these games are actually played: one device hosts, everyone else
joins from phones.

## Key constraint: one origin per game

Each game deploys to its own domain (`game-house.gondoit.work`,
`partyof-two.gondoit.work`, …) and `localStorage` is per-origin. A result
recorded by Party of Two is not directly readable by a page on the Leader
Board's own origin. The design must bridge this without a server:

- Each game stores its own results under its own origin, in a shared schema.
- The Leader Board page embeds a hidden, allow-listed bridge iframe from each
  registered game origin; each bridge reads its origin's results and replies
  over `postMessage`.
- When the Leader Board and a game happen to share an origin (local
  development from one static server), the board also reads that game's key
  directly, no iframe needed.

## User stories

### US-1: Record results automatically

As a Host, when a show I am hosting ends, its result is recorded on my device
automatically so that the leaderboard fills up without anyone doing anything.

Acceptance criteria:

- A result entry is written exactly once per finished show, at the moment the
  game transitions to its final/over phase, on the Host device only.
- Contestant devices never record entries (the Host's copy is authoritative,
  same as live game state).
- An entry records: schema version, game id, game display name, an entry id
  (unique, stable), finish timestamp, the final per-player and per-team
  scores with display names, and the winner(s).
- Rematches record a fresh entry per finished show.
- Recording must never break the game: storage errors (quota, disabled
  localStorage, malformed existing data) are swallowed after a console
  warning, and the reveal/final screen renders as before.
- The store is capped (oldest entries dropped beyond a fixed limit) so a
  device that hosts hundreds of shows never grows unbounded.

### US-2: View the leaderboard

As a Host, I can open the Leader Board site on the same device I host games
from and see standings aggregated across every game I have hosted.

Acceptance criteria:

- The board loads entries from every registered game origin via its bridge,
  merges them, and dedupes by entry id.
- A game whose bridge fails to answer (origin unreachable, old deploy without
  a bridge) is skipped with a visible per-game status note — never a blank
  page or a crash.
- The default view is a ranked player standings table: total wins, total
  shows played, and win rate per player display name, most wins first.
- A recent-results view lists individual finished shows (game, date, players,
  scores, winners), newest first.

### US-3: Filter the leaderboard

As a viewer, I can narrow the board so that standings answer the question I
actually have ("who won the most Party of Two games this month?").

Acceptance criteria:

- Filter by game: any subset of registered games.
- Filter by date: preset ranges (today, last 7 days, last 30 days, all time)
  plus a custom from/to date pair.
- Filter by player display name: free-text match against recorded names.
- Filters combine (AND) and update both the standings and recent-results
  views without a page reload.
- An empty filter result states plainly that no recorded shows match, and
  which filters are active.

### US-4: Wire a game to the leaderboard quickly

As the portfolio owner, I can run a repeatable setup procedure against any
game folder so that adding leaderboard support is minutes of mechanical work,
not a re-design.

Acceptance criteria:

- A `setup-leaderboard [folder name]` skill walks through: adding the shared
  recorder module, calling it at the game's over-phase transition, adding the
  bridge page, and registering the game in the Leader Board's game registry.
- The procedure works for any game following this portfolio's conventions
  (host-authoritative state, an over/final phase, `js/storage.js`-style
  namespaced localStorage) without modifying the game's rules engine
  semantics.
- The procedure ends with verification: engine tests still pass, and a
  recorded entry appears after a finished show.

### US-5: Manage and reset stored data

As a Host, I can see, reset, and control what the leaderboard has stored on
my device.

Acceptance criteria:

- The board shows per-game entry counts and the total.
- A per-game clear action and a full **Reset leaderboard** action (clears
  every registered game's history at once) exist, each behind a confirm step
  that states how many entries will be deleted.
- Clearing is performed via the same bridge (each origin clears its own key);
  the board never pretends to have cleared data it could not reach. After a
  full reset, any game whose bridge was unavailable is listed as NOT cleared.
- Resetting is destructive and immediate — there is no undo — and the
  confirm step says so.
- Each wired game's vendored recorder also exposes a reset helper for its
  own origin's history, so a game may offer "reset local leaderboard
  history" in its own Host settings without involving the board.

## Out of scope

- Any server, sync, or sharing between devices. A leaderboard is one
  device's history.
- Editing or hand-adding entries.
- Player identity beyond display names. The same person typing "Bob" and
  "bob" is merged case-insensitively; beyond that, names are taken as-is.
- Recording partial/abandoned shows.
- Non-quiz games in the portfolio (single-purpose toys with no scored end
  state) — they may adopt the schema later but are not part of this feature.

## Recorded entry schema (v1)

```json
{
  "v": 1,
  "id": "pot2-1750000000000-x7f3",
  "game": "partyof-two",
  "gameName": "Party of Two",
  "at": 1750000000000,
  "players": [ { "name": "Alice", "score": 4 }, { "name": "Bob", "score": 4 } ],
  "teams": [ { "name": "Alice + Bob", "members": ["Alice", "Bob"], "score": 4 } ],
  "winners": ["Alice", "Bob"],
  "meta": { "modes": ["averages", "emojis"], "questions": 10 }
}
```

- `teams` is optional (games without team play omit it); `winners` always
  lists player display names, so cross-game standings need only `players`
  and `winners`.
- Each game stores an array of these under its own origin at the shared key
  `partyGames.leaderboard.v1`.
- `meta` is a free-form, game-specific object; the board displays it
  opportunistically and never depends on it.
