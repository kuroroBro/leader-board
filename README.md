# Leader Board

A cross-game, filterable results board for the PartyGames portfolio. Every
quiz game writes its finished shows directly to a shared Firestore
collection; this site reads from that same collection — no game-specific
server, no accounts, no per-device storage.

Live at [leaderboard.gondoit.work](https://leaderboard.gondoit.work/).
Wired games: Party of Two, Game House, Trivia Time, The One Percent Club.
The design lives in [`specs/001-leader-board/`](specs/001-leader-board/):

- [spec.md](specs/001-leader-board/spec.md) — product behavior and acceptance criteria
- [plan.md](specs/001-leader-board/plan.md) — architecture and decisions
- [tasks.md](specs/001-leader-board/tasks.md) — implementation checklist

Filters: game, date range (presets + custom), and player name — all
combinable. Standings rank players by wins across every wired game.

To wire a game to the board, use the `setup-leaderboard <folder>` skill
(`.claude/skills/setup-leaderboard/` at the portfolio root), which vendors
the recorder module and registers the game with the board.

Run the automated checks with:

```sh
node --test tests/*.test.mjs
```

## Firestore setup

This reuses **narabu's existing Firebase project** (`narabu-500814`) rather
than a dedicated one — see `js/firebase-config.js`. Results live in a new
top-level collection, `leaderboardShows`, alongside narabu's own
`events`/`responses`/`games` collections in the same database.

**The security rule below is not deployed automatically.** Add it to
`narabu.gondoit.work/firestore.rules`, inside the existing `match
/databases/{database}/documents { ... }` block (alongside, not replacing,
narabu's own `events` match), then deploy it however you normally deploy
narabu's rules (Firebase console, or `firebase deploy --only
firestore:rules` from within narabu's own repo). Until this rule exists
live, the real board will show nothing and every game's recorder will
silently fail to write (it never throws — see `js/leaderboard.js` — so the
game itself is unaffected, but nothing gets recorded).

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

This mirrors narabu's own `responses` subcollection rules exactly: public
read, schema-validated create, no update, no delete. There is **no reset or
delete path anywhere** in this design, on the board or in any game's own
recorder — an earlier per-device localStorage version had reset buttons,
but they don't carry over to a shared database without either a real
backend or a much weaker "client sends a shared passphrase" scheme, and
neither seemed worth it for a casual party-game leaderboard. If entries
ever need clearing, do it directly in the Firebase console.

### Local development

Test against the [Firebase Local Emulator Suite](https://firebase.google.com/docs/emulator-suite)
rather than the real project, so nothing you do locally touches narabu's
live data:

```sh
firebase emulators:start --only firestore
```

Point a local build at the emulator by calling `connectFirestoreEmulator`
before the first Firestore call (see the Firebase docs) — not wired in by
default, since this site normally talks to the real project.
