# Implementation Plan: Leader Board

**Spec**: [spec.md](./spec.md)

## Technical context

| Area | Choice | Rationale |
| --- | --- | --- |
| Runtime | Vanilla ES modules, HTML, CSS | Same static GitHub Pages shape as every game; no build step. |
| Persistence | `localStorage`, one array per game origin | Data lives on the Host device only, per the spec. |
| Cross-origin read | Hidden bridge iframe per game + `postMessage` | The only serverless way to aggregate per-origin storage. |
| Registry | Static `js/games.js` list of `{id, name, origin}` | Adding a game to the board is a one-line, reviewable change. |
| Tests | Node built-in test runner | Pure merge/dedupe/filter/standings logic tests, no DOM. |
| Deploy | `leaderboard.gondoit.work` via CNAME | Matches the portfolio's per-project subdomain convention. |

## Architecture

```text
leader-board/
  index.html                       board shell: filters, standings, recent results, storage panel
  css/style.css                    its own visual identity (not a game-house clone)
  js/board.js                      PURE aggregation: merge, dedupe by id, filters, standings math
  js/games.js                      registry: [{ id, name, origin }]
  js/bridge-client.js              embeds per-game bridge iframes, request/reply over postMessage,
                                   timeouts, same-origin direct-read fast path
  js/main.js                       DOM rendering and filter state only
  shared/leaderboard-recorder.js   canonical copy of the recorder each game vendors in
  shared/leaderboard-bridge.html   canonical copy of the bridge page each game vendors in
  tests/board.test.mjs             merge/dedupe/filter/standings tests
  specs/001-leader-board/{spec,plan,tasks}.md

each wired game gains:
  js/leaderboard.js                vendored recorder, configured with {id, name}
  leaderboard-bridge.html          vendored bridge page (reads its own origin's key)
  one call site                    record(...) at the host's over-phase transition
```

## Data flow

### Recording (inside a game, Host device only)

1. The game's host-authoritative code reaches its over transition (the same
   place it computes `winnerIds`/final standings today).
2. It calls `recordShowResult({game, gameName, players, teams, winners, meta})`
   from the vendored `js/leaderboard.js`.
3. The recorder stamps `v`, `id` (`<game>-<epochMs>-<rand4>`), `at`, appends
   to `partyGames.leaderboard.v1` on the game's own origin, trims to the cap
   (500 entries), and writes back. Every step is wrapped: any storage error
   logs a warning and returns — the game's own flow is never interrupted.
4. Only the Host runs this code path (it lives next to the host-only state
   transition, mirroring how `markQuestionsUsed` is host-only today).

### Aggregating (the board)

1. `bridge-client.js` walks the registry. For a same-origin entry it reads
   the key directly. Otherwise it appends a hidden iframe of
   `<origin>/leaderboard-bridge.html` and posts `{type:"lb:request"}`.
2. The bridge validates `event.origin` against an allow-list (the board's
   production origin plus localhost patterns for dev), reads its own key,
   and replies `{type:"lb:entries", game, entries}`.
3. Per-game timeout (3s) marks that game "unavailable" in the UI; the board
   renders whatever arrived.
4. `board.js` merges all arrays, drops malformed entries (wrong `v`, missing
   `id`/`game`/`at`/`winners`), dedupes by `id`, and hands the clean list to
   the filter/standings functions.

### Clearing and reset

Same channel: `{type:"lb:clear"}` to a bridge clears that origin's key and
replies with the new (empty) list. The board's storage panel shows per-game
counts from the latest fetch and refetches after a clear. The full "Reset
leaderboard" action fans `lb:clear` out to every registered origin and then
reports per-origin outcomes — an origin whose bridge did not answer within
the timeout is listed as NOT cleared, never silently assumed clean. Each
game's vendored recorder additionally exposes `resetShowResults()` so a
game's own Host settings can offer a local-history reset without the board.

## Pure board logic (`js/board.js`)

No DOM, no storage, no iframes — mirrors the `game.js` convention used by
every game in the portfolio so it can be tested with Node's test runner.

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

## Bridge protocol (v1)

| Message | Direction | Payload |
| --- | --- | --- |
| `lb:request` | board -> bridge | `{}` |
| `lb:entries` | bridge -> board | `{game, entries: [...]}` |
| `lb:clear` | board -> bridge | `{}` (replies with `lb:entries`, now empty) |

Rules: the bridge answers only allow-listed origins; the board accepts
replies only from origins in its registry; unknown message types are
ignored; both sides treat the payload as untrusted (the board re-validates
every entry regardless of source).

## Security and privacy notes

- The bridge exposes only leaderboard entries — never resume tokens,
  settings, or any other key on the game's origin.
- The origin allow-list is a hardcoded constant in the vendored bridge, not
  configurable at runtime, so a malicious page cannot request another
  origin's results.
- Display names are the only personal data stored; the spec's storage panel
  gives the Host inspection and deletion.

## Decisions taken

- **Vendored recorder over a shared CDN import**: each game copies
  `leaderboard-recorder.js` in, exactly like the PeerJS room wrapper is
  copied per game today. Cross-origin module imports would reintroduce a
  runtime coupling this portfolio deliberately avoids.
- **Winners by display name, not seat id**: seat ids are meaningless across
  shows; names are what a family leaderboard actually ranks.
- **Cap of 500 entries per game**: bounded storage with far more history
  than a party device realistically accumulates.
- **The board never writes entries**: it is a reader (plus explicit clear).
  Recording stays inside each game, at the one place a show authoritatively
  ends.
