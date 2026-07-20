# Tasks: Leader Board

**Specification**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

## Specification and design

- [x] Define the cross-game result entry schema (v1) and the shared storage
      key `partyGames.leaderboard.v1`.
- [x] Define the per-origin constraint and the bridge-iframe aggregation
      design (each game origin serves its own entries over postMessage).
- [x] Define filter semantics: game subset, date presets + custom range,
      player-name substring; all AND-combined.
- [x] Write the `setup-leaderboard` skill so wiring a game is a repeatable
      documented procedure (`.claude/skills/setup-leaderboard/`).

## Shared modules (canonical copies in `shared/`)

- [x] Build `shared/leaderboard-recorder.js`: `recordShowResult(entry)` —
      stamps `v`/`id`/`at`, appends under the shared key, trims to the
      500-entry cap, swallows all storage errors after a console warning —
      plus `resetShowResults()` so a game can offer "reset local
      leaderboard history" in its own Host settings.
- [x] Build `shared/leaderboard-bridge.html`: origin allow-list check,
      `lb:request` -> `lb:entries`, `lb:clear` -> cleared `lb:entries`,
      ignores unknown message types, exposes only the leaderboard key.
- [ ] Unit-test the recorder's stamping, capping, and malformed-existing-data
      recovery with Node's test runner (storage shimmed) — covered so far
      only via the live end-to-end Playwright check below, not a
      standalone unit test with a `localStorage` shim.

## Board site

- [x] Build `js/board.js` (pure): `mergeEntries`, `filterEntries`,
      `standings`, `gameSummary` per plan.md, with validation that drops
      malformed or wrong-version entries. 12/12 unit tests passing.
- [x] Build `js/games.js` registry. Only `partyof-two` is registered so
      far (the only game wired below); add game-house/trivia-time/
      one-percent here as each is wired.
- [x] Build `js/bridge-client.js`: same-origin direct read fast path, hidden
      iframe per registered origin, request/reply correlation, 3s per-game
      timeout -> "unavailable" status, clear support.
- [x] Build `index.html` + `js/main.js`: filter bar (game multi-select, date
      presets + custom from/to, player search), ranked standings table,
      recent-results list, per-game availability notes, storage panel with
      per-game counts, confirm-gated per-game clear, and a confirm-gated
      full "Reset leaderboard" that clears every reachable game origin and
      reports any origin it could NOT clear. The player-name filter narrows
      recent-results to shows that player was in, but narrows the
      *standings* table to that player's own row(s) rather than leaving
      every co-player visible (co-players are trivially "in" every entry a
      searched player is in for paired games, which made the naive
      entry-level-only filter useless for standings).
- [x] Give the board its own visual identity in `css/style.css` (distinct
      from the game sites, per portfolio convention) — dark slate/indigo
      dashboard aesthetic, unlike any game's playful palette.
- [x] Add `tests/board.test.mjs`: merge/dedupe by id, malformed-entry
      rejection, each filter alone and combined, standings ordering and
      case-insensitive name merge, empty-result behavior. 12/12 passing.
- [x] Run `node --test tests/*.test.mjs` and module syntax checks locally.

## Wiring the games (use the `setup-leaderboard` skill per game)

Wiring a game includes verifying its over screen gives players a full
post-show score review (ranked standings, winners marked) that agrees
exactly with the recorded entry — the skill builds a minimal one first if
the game lacks it.

- [x] Wire partyof-two (record at the `advance()` -> phase "over"
      transition on the Host, `js/main.js`'s `recordShow()`). Party of Two
      is scored by PAIR, so recorded player scores use the pair's shared
      score (matching what `renderOver()` already shows), not the engine's
      internal per-player fractional split -- caught by the live
      on-screen-agrees-with-recorded check below, which is why it's a hard
      assertion now rather than a warning.
- [x] Wire game-house (record at `advanceQuestion()` -> phase "over", in
      `hostEvent`'s `"advance"` branch). Simple individual-player scoring,
      no team concept — `players`/`winners` map directly from
      `room.players`/`room.winnerIds`. `renderOver()` already showed full
      standings, no UI change needed.
- [x] Wire trivia-time (same pattern, `handle()`'s `"advance"` branch
      calling `game.advanceRound()`). Also already had a proper standings
      list on its over screen.
- [x] Wire one-percent (both call sites that can end the show:
      `handleEvent()`'s `"advance"` case and the timer-driven
      `maybeAutoAdvance()`). This is a last-one-standing elimination
      format with no numeric score, so recorded player `score` is 1 if
      they reached the 1% (survived) and 0 if eliminated — matching
      `winnerIds`. **Its over screen had no per-player standings at all**
      (just a one-line winner/no-winner message), which the
      setup-leaderboard skill's own step 3 says to fix before wiring
      recording — added a minimal ranked list (`#over-results`, reusing
      the existing `.result-row`/`.result-player` styling already used on
      the reveal screen) showing every player's survive/eliminate outcome.
- [x] Live-verify end to end with Playwright: hosted two short Party of Two
      shows to completion (including a rematch) in one browser context,
      loaded the board from a genuinely different origin (a second local
      port simulating the production subdomain split) in the SAME context,
      and confirmed: both entries arrive via the cross-origin bridge, the
      on-screen final standings agree with what was recorded, standings/
      recent-results/player-filter/date-filter/empty-state all render
      correctly, and a board-triggered full reset actually clears the
      game origin's storage (verified by reading it back from the game's
      own page afterward). See "Cross-origin bridge and Playwright" below
      for a real pitfall this surfaced. Separately live-verified
      game-house, trivia-time, and one-percent each with a solo
      (`MIN_PLAYERS = 1`) Host-only show — recorded entry, on-screen
      agreement, and (for one-percent specifically) that the recorded
      win/loss outcome matches the on-screen survive/eliminate status —
      then confirmed the board aggregates all four games together in one
      pass (3 shows from 4 registered games, correct per-game counts).

## Deploy

- [x] Add CNAME (`leaderboard.gondoit.work`); all vendored bridges' origin
      allow-lists already point at it. Actual GitHub Pages deploy/DNS is
      outside this repo's scope (matches every other game's CNAME-only
      convention here).
- [x] Add a portfolio card to gondoit.work for the Leader Board, placed
      first, with the four wired games visually grouped as "tracked by
      the Leader Board."
- [ ] Update each wired game's README with a one-line note that finished
      shows are recorded locally for the leaderboard.

## Cross-origin bridge and Playwright: a real pitfall

Live-verifying the bridge initially looked broken -- the board loaded 0
entries from a game that definitely had recorded data. The cause was **not**
a browser privacy/storage-partitioning restriction (that was the first,
wrong hypothesis, since Chrome does have real third-party storage
partitioning for other cases): it was that `browser.newPage()` in Playwright
creates a brand-new, isolated browser *context* each call -- like opening a
separate incognito window every time -- so pages created via separate
`newPage()` calls never share `localStorage`, even for the identical origin.
The Host and the Leader Board are the same physical device/browser in
reality, so their pages must come from one shared `browser.newContext()`;
only a genuinely different device (a contestant's phone) should get its own
context. Confirmed with an isolated repro before touching any app code: a
plain top-level `localStorage` write in one `newPage()` was invisible to a
second `newPage()` at the same origin, but visible once both came from
`context.newPage()` instead -- and the third-party-iframe bridge worked
correctly once that was fixed, no architecture change needed.

## Known limitation: Safari blocks the bridge (2026-07-20)

An owner report ("played on Safari, points never showed up on the board")
confirmed a real gap: **Safari's Intelligent Tracking Prevention blocks the
hidden bridge iframes from reading a game's localStorage as a third-party
context.** Recording itself still works fine (that's first-party, same-
origin, on the game's own page) -- it's specifically the board's
cross-origin *read* that Safari refuses. Every browser on iOS is affected
too, since Apple requires all of them to use Safari's WebKit engine and its
ITP behavior, regardless of the app's name.

This was NOT caught by live-testing during implementation because
Playwright's own WebKit build does not reproduce Safari's ITP heuristics
(confirmed directly: the exact same production flow that fails on real
Safari passed cleanly under Playwright's WebKit). Chromium and Playwright's
WebKit are not sufficient proxies for this class of bug; only real Safari
(or a device lab) would have caught it.

- [x] Added a visible warning banner (`#browser-note` in `index.html`,
      shown/hidden via a UA-based `isSafariOrIOS()` check in `js/main.js`)
      telling Safari/iOS visitors their results may be incomplete and to
      use Chrome or Firefox on a computer for the full picture. This is a
      disclosure, not a fix -- there is no serverless way to give Safari's
      bridge iframe first-party storage access.
- [ ] No actual fix implemented yet. Possible real fixes, none attempted:
      the Storage Access API (`document.requestStorageAccess()`) can grant
      a cross-origin iframe first-party-equivalent access, but only after
      a direct user gesture on that iframe's own origin -- awkward for a
      dashboard that aggregates many origins at once. A small server-side
      relay would sidestep the whole problem but breaks the "no server"
      constraint this project was explicitly built around.

## Open decisions before implementation

- [ ] Confirm whether team-based games should ALSO rank teams on the board
      (a second standings tab) or whether player-level standings are enough
      for v1.
- [ ] Confirm whether the board should offer a JSON export/import so a Host
      can move their history to a new device.
- [ ] Confirm whether display-name merging should be configurable (e.g. an
      alias map) or stay strictly case-insensitive-exact for v1.
- [ ] Confirm the entry cap (500 assumed) and whether the board should warn
      when a game's store is near it.
