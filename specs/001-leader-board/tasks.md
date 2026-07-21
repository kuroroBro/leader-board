# Tasks: Leader Board

**Specification**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)

## Specification and design

- [x] Define the cross-game result entry schema (v1).
- [x] Define filter semantics: game subset, date presets + custom range,
      player-name substring; all AND-combined.
- [x] Write the `setup-leaderboard` skill so wiring a game is a repeatable
      documented procedure (`.claude/skills/setup-leaderboard/`).

## Migration: localStorage/bridge-iframes → Firestore (2026-07-20)

The original design had every game write to its own browser's
`localStorage`, aggregated by the board via a hidden cross-origin
`<iframe>` + `postMessage` bridge per game. That had a real,
unfixable-without-a-server flaw (see "Known limitation: Safari blocks the
bridge" below, kept for the record) — Safari's Intelligent Tracking
Prevention silently blocked the bridge iframes from reading a game's
storage as a third-party context, so results just never showed up for
Safari/iOS visitors.

Replaced with a shared **Firestore** database: every game writes directly
to a `leaderboardShows` collection, the board reads directly from the same
collection. This removes the cross-origin problem at the root (no more
per-device storage, no more bridge, no more browser-engine-specific
blocking) and, as a side effect, drops a lot of accumulated complexity
(per-origin timeouts, "unavailable" status per game, the Safari/iOS warning
banner, the whole bridge protocol, `js/bridge-client.js`, every game's
vendored `leaderboard-bridge.html`).

- [x] Reuses **narabu's existing Firebase project** (`narabu-500814`,
      confirmed via `firebase projects:list` — not `narabu-reborn`, which
      appears in narabu's own `.env.production` but doesn't match any
      project the portfolio's authenticated Firebase CLI session can see;
      `.env.local` and `.firebaserc` both agree on `narabu-500814`, and
      it's what was actually used here), not a dedicated project — owner's
      explicit choice.
- [x] New top-level collection `leaderboardShows`, alongside narabu's own
      `events`/`responses`/`games` collections in the same database. See
      `js/firebase-config.js` for the public client config (safe to
      commit — Firebase security is enforced by Security Rules, not by
      hiding this object) and the collection name.
- [x] Firestore SDK loaded via official CDN ES modules
      (`https://www.gstatic.com/firebasejs/12.15.0/...`), matching this
      whole portfolio's zero-build-step convention — no bundler, no
      `package.json`, same as every other game here.
- [x] Rewrote `shared/leaderboard-recorder.js`: `recordShowResult()` now
      calls Firestore's `addDoc()` instead of `localStorage.setItem()`,
      same never-throw philosophy (a write failure — offline, network,
      quota — must never break the game's own final screen). Dropped
      `resetShowResults()` entirely — no client-side deletes in the new
      model (owner's explicit choice, see "No reset" below).
- [x] Rewrote `js/main.js`: reads via `getDocs(collection(db,
      "leaderboardShows"))` instead of `js/bridge-client.js`'s per-origin
      iframe fetch. `js/board.js`'s pure `mergeEntries`/`filterEntries`/
      `standings`/`gameSummary` functions needed **zero changes** — they
      only ever operated on a plain array of entries regardless of source,
      and their 12 unit tests still pass unchanged.
- [x] Simplified `js/games.js` registry to `{id, name}` — no `origin`
      field needed anymore.
- [x] Deleted `js/bridge-client.js`, `shared/leaderboard-bridge.html`,
      every wired game's vendored `leaderboard-bridge.html`, and the
      Safari/iOS warning banner (`#browser-note` / `isSafariOrIOS()` in
      `js/main.js`) — the reason it existed goes away with the bridge.
- [x] Re-vendored `js/leaderboard.js` (the new Firestore recorder) and the
      new `js/firebase-config.js` into all four wired games
      (partyof-two, game-house, trivia-time, one-percent). Each game's own
      `recordShow()` call site needed **zero changes** — only the
      recorder's internal implementation changed, the public
      `recordShowResult(...)` signature is identical.
- [x] Updated the `setup-leaderboard` skill's templates and steps to match
      (vendor recorder + config, no bridge step, registry entry has no
      `origin`).
- [x] **The Firestore Security Rule is documented, not deployed by this
      session** — see README.md's "Firestore setup" section for the exact
      rule text. Owner is adding it to narabu's `firestore.rules` and
      deploying it manually (owner's explicit choice — this session never
      touched narabu's repo or ran a rules deploy).
- [x] Verified locally against the Firebase Local Emulator Suite (Java 21
      via Homebrew's `openjdk@21`, since firebase-tools now requires it —
      the system's default Java 8 could not run the emulator): a real
      write using the recorder's exact entry shape succeeds, a malformed
      write (missing required fields) is correctly rejected by the
      documented rule with `permission-denied`, a real read via the
      board's exact `getDocs()` call returns the right documents, and
      those real Firestore documents flow correctly through `board.js`'s
      unchanged `mergeEntries`/`standings`/`gameSummary`. Browser-based
      (Playwright/Chromium) emulator testing hit Chrome's Private Network
      Access blocking (loopback page → loopback emulator, headless
      context) and was abandoned in favor of a direct Node script using
      the same `firebase` SDK version against the emulator — this tests
      the real data contract and real rule behavior, just not literally
      the browser-loaded code path.
- [ ] **Follow-up, once the owner adds the rule live**: one live check
      against the real `narabu-500814` project to confirm a real game
      write is readable by the real board. Can't succeed until the rule
      exists live — not done in this session.
- [ ] No data migration from the old localStorage-era entries — there was
      no meaningful history to preserve (this session's live-testing
      entries only).

### No reset (owner decision, 2026-07-20)

Firestore Security Rules deny client-side delete entirely (`allow delete:
if false`, matching narabu's own `responses` subcollection convention) —
the board's earlier per-game/full "Reset leaderboard" buttons don't carry
over to a shared database without either a real backend or a much weaker
"client sends a shared passphrase" scheme. Owner chose to drop reset
entirely rather than build either. If entries ever need clearing, do it
directly in the Firebase console.

### Abuse protection: assessed, not implemented (owner decision, 2026-07-20)

The documented Security Rule only validates *shape* (right fields, right
types), not *origin* or *rate*. Since the Firebase client config is
necessarily public, anyone can call `addDoc()` directly against
`leaderboardShows` from dev tools or a five-line script, bypassing the
actual games entirely — nothing currently distinguishes a real finished
show from hand-crafted junk. Assessed as **not a launch blocker** for this
project (casual, no-accounts, personal/friends party-game leaderboard —
worst case is cluttered standings, not real harm), but flagged here for
if/when actual abuse is ever observed:

- [ ] **Cheap, worth doing regardless of whether abuse ever happens**: add
      size caps to the documented rule (max string length on `game`/
      `gameName`, max array length on `players`/`winners`). A few extra
      `&&` clauses, no new infrastructure. Not done yet — revisit next
      time the rule text is touched.
- [ ] **API key HTTP referrer restriction** (Google Cloud Console → APIs &
      Services → Credentials → the key → "Application restrictions" →
      "HTTP referrers", e.g. `https://*.gondoit.work/*`): free, one-time
      console setting, no code change. Confirmed via Google's own docs
      that this is explicitly a defense-in-depth measure, not real
      security — trivially bypassed by any non-browser HTTP client
      setting a fake `Referer` header (`curl -e <spoofed-url>` works).
      Blocks the laziest abuse (other websites/scripts piggybacking on the
      key); does nothing against a deliberate abuser or anyone using dev
      tools on an actual allowed page.
- [ ] **Firebase App Check** (reCAPTCHA v3 attestation token, verified
      cryptographically by Firestore itself before rules even run — real
      protection, not a spoofable header): meaningfully stronger, but real
      setup cost (register a reCAPTCHA site key, add the App Check SDK
      client-side, enable enforcement). **Important complication specific
      to this project**: App Check's "Enforce" toggle is confirmed
      per-database, not per-collection — turning it on would also start
      rejecting narabu's own existing `events`/`responses`/`games` traffic
      unless narabu's own client is *also* updated with App Check, since
      this reuses narabu's shared project rather than a dedicated one. A
      collection-scoped alternative (a `request.app != null` check inside
      just the `leaderboardShows` match block, without flipping global
      enforcement) may exist in Firestore's rules language but was not
      confirmed against the official reference during this session —
      verify that directly before attempting it. Not worth the setup cost
      or narabu blast-radius for this project's actual stakes today;
      revisit only if real abuse is observed.

### Read optimization: assessed, not implemented (owner decision, 2026-07-21)

`js/main.js`'s `load()` does a single unfiltered
`getDocs(collection(db, LEADERBOARD_COLLECTION))` — a full collection scan
on every page load and every "Refresh" click, no `limit()`, no `orderBy`
pushed to Firestore, no pagination, no persistent local cache. Every
visitor downloads every game ever recorded, even when only the 3-entry
recent-results list or one filtered game is actually shown. Assessed as
**not worth optimizing today**: Firestore's free tier is 50k reads/day, and
this is a casual, low-volume leaderboard (realistically dozens to a few
hundred entries over its life, occasional visits) — well within that
budget. Flagged here for if/when the collection or traffic actually grows:

- [ ] A `limit()` + `orderBy('at', 'desc')` query would cheaply bound reads
      for the recent-results view specifically. Does **not** help
      standings, which needs the full history to compute correct lifetime
      wins/points per player — a limited query would silently under-count
      anyone whose games fall outside the window.
- [ ] To actually reduce standings' read cost would need either paginated
      merging (more round trips, more complexity, same total reads) or a
      separate pre-aggregated per-player stats collection kept in sync via
      Cloud Functions or client-side read-modify-write on each recorded
      show (the latter has real race-condition risk under concurrent
      writes, though unlikely at this project's scale). Not attempted.
- [ ] Firestore's SDK-level persistent local cache (`persistentLocalCache`,
      already used by narabu's own client) was not enabled here — would
      let repeat visits on the same device serve from IndexedDB instead of
      always hitting the network. Cheap to add later if it matters.

Revisit only if the collection grows into the thousands of entries or
traffic increases meaningfully; not a launch blocker at today's scale.

## Board site (Firestore-era)

- [x] `js/board.js` (pure): `mergeEntries`, `filterEntries`, `standings`,
      `gameSummary`. 14/14 unit tests passing.
- [x] Standings ranking toggle (2026-07-21, owner request): `standings()`
      takes a `{sortBy}` option — `'points'` (total score summed across
      every recorded show, default) or `'wins'` — and always computes both
      metrics regardless of which is active, so the UI can switch without
      re-deriving from entries. Two chips above the standings table
      ("By Total Points" / "By Wins") toggle `js/main.js`'s local
      `standingsSortBy` and re-render; a new Points column shows the
      total either way. Live-verified with Playwright (mocked Firestore
      responses, since the real collection is still empty pending the
      security rule): default view and column values correct, toggling
      re-sorts and updates the active chip, switching back restores the
      original order — including a case where the "By Wins" tiebreak
      (win rate, since raw win counts were tied) correctly produced a
      non-alphabetical order, which the test initially got wrong before
      the assertion was fixed to match the actual (correct) tiebreak rule.
- [x] `js/games.js` registry: all four wired games registered.
- [x] `index.html` + `js/main.js`: filter bar (game multi-select, date
      presets + custom from/to, player search), ranked standings table,
      recent-results list, read-only per-game count summary. The
      player-name filter narrows recent-results to shows that player was
      in, but narrows the *standings* table to that player's own row(s)
      rather than leaving every co-player visible (co-players are
      trivially "in" every entry a searched player is in for paired
      games, which made the naive entry-level-only filter useless for
      standings).
- [x] Board's own visual identity in `css/style.css` (distinct from the
      game sites, per portfolio convention) — dark slate/indigo dashboard
      aesthetic, unlike any game's playful palette.
- [x] `tests/board.test.mjs`: merge/dedupe by id, malformed-entry
      rejection, each filter alone and combined, standings ordering and
      case-insensitive name merge, empty-result behavior. 12/12 passing.
- [x] Recent-results capped at 3 (2026-07-21, owner request): `js/main.js`
      renders only the 3 newest matching entries instead of up to 100; the
      panel's count label switches to "last 3 of N games" once more than 3
      entries match, or a plain "N games" at or below the cap. `load()`
      itself is unchanged — it still fetches the whole collection so
      standings stay accurate — this only trims what's *rendered* in the
      recent-results list. Live-verified with Playwright (5 mocked entries,
      confirmed exactly 3 render newest-first and the label reads
      "last 3 of 5 games").

## Wiring the games (use the `setup-leaderboard` skill per game)

Wiring a game includes verifying its over screen gives players a full
post-show score review (ranked standings, winners marked) that agrees
exactly with the recorded entry — the skill builds a minimal one first if
the game lacks it.

- [x] partyof-two — scored by PAIR, so recorded player scores use the
      pair's shared score (matching what `renderOver()` shows), not the
      engine's internal per-player fractional split.
- [x] game-house — simple individual scoring, no team concept.
- [x] trivia-time — same pattern.
- [x] one-percent — last-one-standing elimination, no numeric score, so
      recorded player `score` is 1 if they reached the 1% (survived) and 0
      if eliminated. Its over screen had **no per-player standings at
      all** before this (just a one-line winner/no-winner message) — the
      skill's own step 3 says to fix that before wiring recording, so a
      minimal ranked list (`#over-results`, reusing the existing
      `.result-row`/`.result-player` styling from the reveal screen) was
      added first.
- [x] Live-verified all four end-to-end pre-migration (real cross-origin
      bridge, real PeerJS shows, on-screen-agrees-with-recorded checks) —
      see the "Cross-origin bridge and Playwright" pitfall below. Post-
      migration verification is the emulator-based check described above.

## Deploy

- [x] `leader-board`'s own `CNAME` (`leaderboard.gondoit.work`).
- [x] Portfolio card on gondoit.work for the Leader Board, in its own
      "Leaderboard Games" group (owner-directed: initially placed first
      and named "Party Games tracked by the Leader Board", then renamed
      and moved to the end of the page per follow-up owner direction).
- [ ] Update each wired game's README with a one-line note that finished
      shows are recorded to the shared leaderboard.
- [ ] Nothing in this migration has been pushed or deployed anywhere —
      per explicit owner instruction, this was implementation + local
      verification only. Awaiting go-ahead to commit/push.

## Historical: cross-origin bridge and Playwright, a real pitfall

*(Kept for the record — this was about the now-removed bridge design, not
Firestore.)* Live-verifying the bridge initially looked broken — the board
loaded 0 entries from a game that definitely had recorded data. The cause
was **not** a browser privacy/storage-partitioning restriction (that was
the first, wrong hypothesis): it was that `browser.newPage()` in Playwright
creates a brand-new, isolated browser *context* each call — like opening a
separate incognito window every time — so pages created via separate
`newPage()` calls never share `localStorage`, even for the identical
origin. The Host and the Leader Board are the same physical device/browser
in reality, so their pages must come from one shared
`browser.newContext()`. Confirmed with an isolated repro before touching
any app code.

## Historical: Safari blocked the bridge — resolved by the Firestore migration

An owner report ("played on Safari, points never showed up on the board")
confirmed a real gap in the old design: Safari's Intelligent Tracking
Prevention blocked the hidden bridge iframes from reading a game's
localStorage as a third-party context, and every browser on iOS was
affected too (Apple requires them all to use Safari's engine). Playwright's
own WebKit build did not reproduce this — confirmed directly, the exact
same flow that failed on real Safari passed cleanly under Playwright's
WebKit — so it wasn't caught by this project's usual live-testing during
initial implementation. The disclosure banner shipped as an interim
mitigation is now removed: the Firestore migration eliminates the bridge
(and therefore this whole class of bug) entirely, since every device now
talks to the same real database instead of another device's browser
storage.

## Open decisions

- [ ] Confirm whether team-based games should ALSO rank teams on the board
      (a second standings tab) or whether player-level standings are enough
      for v1.
- [ ] Confirm whether the board should offer a JSON export/import so a Host
      can move their history to a new device (less relevant now that data
      is shared/centralized rather than per-device, but still useful for
      e.g. an offline archive).
- [ ] Confirm whether display-name merging should be configurable (e.g. an
      alias map) or stay strictly case-insensitive-exact for v1.
- [x] ~~Confirm the entry cap~~ — no longer applicable; Firestore has no
      per-collection document cap the way the old localStorage design
      needed one (`CAP = 500`).
- [x] ~~Which Firebase project~~ — narabu's existing project, owner's
      explicit choice.
- [x] ~~How reset should work~~ — removed entirely, owner's explicit
      choice.
