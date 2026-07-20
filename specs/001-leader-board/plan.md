# Implementation Plan: Leader Board

**Spec**: [spec.md](./spec.md)

Status: v2 (Firestore). See tasks.md's "Migration" section for the full
history of why the original localStorage/bridge-iframe design (v1) was
replaced, and the older commits/tasks entries for its architecture if ever
needed for reference.

## Technical context

| Area | Choice | Rationale |
| --- | --- | --- |
| Runtime | Vanilla ES modules, HTML, CSS | Same static GitHub Pages shape as every game; no build step. |
| Persistence | Firestore, one shared `leaderboardShows` collection | Removes the per-device/cross-origin problem at the root — every device reads/writes the same real database. |
| Firebase project | Reuses narabu's existing project (`narabu-500814`) | Owner's explicit choice — no dedicated project for this. |
| SDK loading | Firebase modular SDK via `gstatic.com` CDN ES modules | Keeps this project (and every vendored game copy) build-free, matching the portfolio's zero-bundler convention. |
| Registry | Static `js/games.js` list of `{id, name}` | Adding a game to the board is a one-line, reviewable change. No `origin` needed — every game shares one collection now. |
| Tests | Node built-in test runner | Pure merge/dedupe/filter/standings logic tests, no DOM; separately verified against the real Firestore Local Emulator Suite (see tasks.md). |
| Deploy | `leaderboard.gondoit.work` via CNAME | Matches the portfolio's per-project subdomain convention. |

## Architecture

```text
leader-board/
  index.html                       board shell: filters, standings, recent results, storage panel
  css/style.css                    its own visual identity (not a game-house clone)
  js/board.js                      PURE aggregation: merge, dedupe by id, filters, standings math
  js/games.js                      registry: [{ id, name }]
  js/firebase-config.js            public Firebase client config + LEADERBOARD_COLLECTION name
  js/main.js                       Firestore reads (getDocs) + DOM rendering + filter state
  shared/leaderboard-recorder.js   canonical copy of the recorder each game vendors in
  tests/board.test.mjs             merge/dedupe/filter/standings tests
  specs/001-leader-board/{spec,plan,tasks}.md

each wired game gains:
  js/leaderboard.js                vendored recorder (Firestore addDoc), configured via firebase-config.js
  js/firebase-config.js            vendored copy of the same public config (relative import from leaderboard.js)
  one call site                    recordShowResult(...) at the host's over-phase transition
```

## Data flow

### Recording (inside a game, Host device only)

1. The game's host-authoritative code reaches its over transition (the same
   place it computes `winnerIds`/final standings today).
2. It calls `recordShowResult({game, gameName, players, teams, winners, meta})`
   from the vendored `js/leaderboard.js`.
3. The recorder builds the entry object (stamps `v`, `at`), and calls
   `addDoc(collection(db, "leaderboardShows"), entry)`. Firestore assigns
   the document id. Every step is wrapped: any write failure (offline,
   network, quota, or a Security Rule rejection) logs a warning and
   returns — the game's own flow is never interrupted.
4. Only the Host runs this code path (it lives next to the host-only state
   transition, mirroring how `markQuestionsUsed` is host-only today).

### Reading (the board)

1. `js/main.js` calls `getDocs(collection(db, "leaderboardShows"))` — one
   query, no per-game fan-out, no timeouts, no per-origin "unavailable"
   status (there's only one collection to read now).
2. Each returned document is mapped to `{id: doc.id, ...doc.data()}` and
   handed to `board.js`'s unchanged `mergeEntries` (validates shape, drops
   malformed/wrong-version entries, dedupes by id, sorts by `at` desc).
3. `filterEntries`/`standings`/`gameSummary` operate on that array exactly
   as before the migration — these functions never knew or cared where the
   array came from.

### No clearing/reset

Firestore Security Rules deny delete outright (`allow delete: if false`).
There is no reset path anywhere — not on the board, not in any game's
recorder. See spec.md's US-5 and tasks.md's "No reset" note for the
reasoning.

## Pure board logic (`js/board.js`)

Unchanged by the migration. No DOM, no storage, no network — mirrors the
`game.js` convention used by every game in the portfolio so it can be
tested with Node's test runner.

```text
mergeEntries(arrays)                  -> entries (validated, deduped by id, sorted by at desc)
filterEntries(entries, {games, from, to, player}) -> entries
standings(entries)                    -> [{name, wins, played, winRate}] (case-insensitive name merge,
                                          most wins first, then win rate, then name)
gameSummary(entries)                  -> [{game, gameName, count, lastAt}]
```

Filter semantics: `games` is a set of game ids (empty = all); `from`/`to`
are inclusive epoch-ms bounds; `player` is a case-insensitive substring
match against any recorded player name in the entry. Filters AND together.

## Firestore Security Rules

Documented in `README.md` (not deployed by this project — added manually to
narabu's `firestore.rules` by the owner, since this reuses narabu's shared
project rather than a dedicated one):

```
match /leaderboardShows/{showId} {
  allow read: if true;
  allow create: if request.resource.data.keys().hasAll(['v', 'game', 'gameName', 'at', 'players', 'winners'])
    && request.resource.data.v == 1
    && request.resource.data.game is string && request.resource.data.game.size() > 0
    && request.resource.data.players is list
    && request.resource.data.winners is list;
  allow update: if false;
  allow delete: if false;
}
```

Mirrors narabu's own `responses` subcollection pattern exactly: public
read, schema-validated create, no update, no delete. This validates *shape*
only, not origin or rate — see tasks.md's "Abuse protection" section for
what was assessed and deliberately deferred (size caps on the rule, API key
referrer restriction, Firebase App Check), and why none of it blocks
shipping this for a casual, low-stakes, no-accounts project.

## Security and privacy notes

- The Firebase client config (`js/firebase-config.js`) is intentionally
  public — this is standard, correct Firebase practice; security is
  enforced by the Security Rules above, not by hiding the config.
- Display names are the only personal data stored anywhere in this design.
- No accounts, no auth, no PII beyond what a player types as their own
  display name.

## Decisions taken

- **Firestore over the original localStorage + bridge-iframe design**: the
  bridge design had a real, unfixable-without-a-server flaw (Safari's ITP
  blocking third-party storage reads — see tasks.md). Firestore removes
  the cross-origin problem at the root instead of working around it.
- **Reuse narabu's existing Firebase project, not a dedicated one**:
  owner's explicit choice, over creating a fresh project.
- **No reset/delete anywhere**: owner's explicit choice, over either
  building real backend-gated delete (a Cloud Function) or a weak
  client-side-passphrase scheme.
- **Vendored recorder + config over a shared CDN import**: each game
  copies `leaderboard.js` and `firebase-config.js` in, exactly like the
  PeerJS room wrapper is copied per game today — keeps every game's
  dependency footprint self-contained and reviewable per-repo.
- **Winners by display name, not seat id**: seat ids are meaningless across
  shows; names are what a family leaderboard actually ranks.
- **Basic schema validation now, deeper abuse protection deferred**: size
  caps, API key referrer restriction, and Firebase App Check were all
  assessed (see tasks.md) and judged not worth the setup cost/narabu
  blast-radius for this project's actual stakes today.
