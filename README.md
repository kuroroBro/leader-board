# Leader Board

A cross-game, filterable results board for the PartyGames portfolio. Every
quiz game records finished shows locally on the Host's device; this site
aggregates those records across game origins — no server, no accounts, data
never leaves the Host's browser.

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
the recorder module, hooks the game's over-phase transition, adds the
cross-origin bridge page, and registers the game with the board.

Run the automated checks with:

```sh
node --test tests/*.test.mjs
```
