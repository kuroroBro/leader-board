import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeEntries, filterEntries, standings, gameSummary } from '../js/board.js';

function entry(overrides = {}) {
  return {
    v: 1, id: 'g-1-abcd', game: 'g', gameName: 'G', at: 1000,
    players: [{ name: 'Alice', score: 4 }, { name: 'Bob', score: 2 }],
    winners: ['Alice'],
    ...overrides,
  };
}

test('mergeEntries flattens multiple game arrays, sorted newest first', () => {
  const a = [entry({ id: 'a-1', game: 'a', at: 100 }), entry({ id: 'a-2', game: 'a', at: 300 })];
  const b = [entry({ id: 'b-1', game: 'b', at: 200 })];
  const merged = mergeEntries([a, b]);
  assert.deepEqual(merged.map((e) => e.id), ['a-2', 'b-1', 'a-1']);
});

test('mergeEntries dedupes by id, first copy wins', () => {
  const a = [entry({ id: 'x', at: 100, gameName: 'First' })];
  const b = [entry({ id: 'x', at: 100, gameName: 'Second' })];
  const merged = mergeEntries([a, b]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].gameName, 'First');
});

test('mergeEntries drops malformed entries instead of throwing', () => {
  const bad = [
    { v: 2, id: 'wrong-version', game: 'a', at: 1, winners: [] },
    { v: 1, id: '', game: 'a', at: 1, winners: [] },
    { v: 1, game: 'a', at: 1, winners: [] }, // no id
    { v: 1, id: 'no-game', at: 1, winners: [] },
    { v: 1, id: 'no-at', game: 'a', winners: [] },
    { v: 1, id: 'no-winners', game: 'a', at: 1 },
    null,
    'garbage',
    entry({ id: 'good' }),
  ];
  const merged = mergeEntries([bad]);
  assert.deepEqual(merged.map((e) => e.id), ['good']);
});

test('mergeEntries tolerates non-array inputs (an unavailable game contributes nothing)', () => {
  const merged = mergeEntries([undefined, null, [entry({ id: 'ok' })], 'not-an-array']);
  assert.deepEqual(merged.map((e) => e.id), ['ok']);
});

test('filterEntries by game', () => {
  const entries = [entry({ id: '1', game: 'a' }), entry({ id: '2', game: 'b' })];
  assert.deepEqual(filterEntries(entries, { games: ['a'] }).map((e) => e.id), ['1']);
  assert.equal(filterEntries(entries, { games: [] }).length, 2, 'empty games set means no game filter');
});

test('filterEntries by date range (inclusive)', () => {
  const entries = [entry({ id: '1', at: 100 }), entry({ id: '2', at: 200 }), entry({ id: '3', at: 300 })];
  assert.deepEqual(filterEntries(entries, { from: 150, to: 250 }).map((e) => e.id), ['2']);
  assert.deepEqual(filterEntries(entries, { from: 100 }).map((e) => e.id), ['1', '2', '3']);
  assert.deepEqual(filterEntries(entries, { to: 100 }).map((e) => e.id), ['1']);
});

test('filterEntries by player name, case-insensitive substring, matches players and team members', () => {
  const entries = [
    entry({ id: '1', players: [{ name: 'Alice', score: 1 }] }),
    entry({ id: '2', players: [{ name: 'Carol', score: 1 }], teams: [{ name: 'C+D', members: ['Carol', 'Dan'], score: 1 }] }),
    entry({ id: '3', players: [{ name: 'Eve', score: 1 }] }),
  ];
  assert.deepEqual(filterEntries(entries, { player: 'ali' }).map((e) => e.id), ['1']);
  assert.deepEqual(filterEntries(entries, { player: 'DAN' }).map((e) => e.id), ['2']);
});

test('filterEntries combines all provided filters with AND', () => {
  const entries = [
    entry({ id: '1', game: 'a', at: 100, players: [{ name: 'Alice', score: 1 }] }),
    entry({ id: '2', game: 'a', at: 500, players: [{ name: 'Alice', score: 1 }] }),
    entry({ id: '3', game: 'b', at: 100, players: [{ name: 'Alice', score: 1 }] }),
  ];
  const result = filterEntries(entries, { games: ['a'], from: 50, to: 200, player: 'alice' });
  assert.deepEqual(result.map((e) => e.id), ['1']);
});

test('standings ranks by wins desc, then win rate desc, then name asc, with {sortBy: "wins"}', () => {
  const entries = [
    entry({ id: '1', players: [{ name: 'Alice', score: 4 }, { name: 'Bob', score: 2 }], winners: ['Alice'] }),
    entry({ id: '2', players: [{ name: 'Alice', score: 1 }, { name: 'Bob', score: 4 }], winners: ['Bob'] }),
    entry({ id: '3', players: [{ name: 'Carol', score: 4 }, { name: 'Bob', score: 1 }], winners: ['Carol'] }),
  ];
  const rows = standings(entries, { sortBy: 'wins' });
  // Alice: 1 win / 2 played = 0.5. Bob: 1 win / 3 played = 0.33. Carol: 1/1 = 1.
  assert.deepEqual(rows.map((r) => r.name), ['Carol', 'Alice', 'Bob']);
  assert.equal(rows.find((r) => r.name === 'Bob').played, 3);
});

test('standings ranks by total points desc by default, then wins desc, then name asc', () => {
  const entries = [
    entry({ id: '1', players: [{ name: 'Alice', score: 4 }, { name: 'Bob', score: 2 }], winners: ['Alice'] }),
    entry({ id: '2', players: [{ name: 'Alice', score: 1 }, { name: 'Bob', score: 4 }], winners: ['Bob'] }),
    entry({ id: '3', players: [{ name: 'Carol', score: 4 }, { name: 'Bob', score: 1 }], winners: ['Carol'] }),
  ];
  const rows = standings(entries);
  // Alice: 4+1=5 points. Bob: 2+4+1=7 points. Carol: 4 points.
  assert.deepEqual(rows.map((r) => r.name), ['Bob', 'Alice', 'Carol']);
  assert.equal(rows.find((r) => r.name === 'Bob').points, 7);
  assert.equal(rows.find((r) => r.name === 'Alice').points, 5);
  assert.equal(rows.find((r) => r.name === 'Carol').points, 4);
  // Same ranking whether the default is implicit or requested explicitly.
  assert.deepEqual(standings(entries, { sortBy: 'points' }).map((r) => r.name), ['Bob', 'Alice', 'Carol']);
});

test('standings breaks a points tie by wins desc, then name asc', () => {
  const entries = [
    entry({ id: '1', players: [{ name: 'Zed', score: 5 }], winners: ['Zed'] }),
    entry({ id: '2', players: [{ name: 'Amy', score: 5 }], winners: [] }),
  ];
  const rows = standings(entries, { sortBy: 'points' });
  assert.deepEqual(rows.map((r) => r.name), ['Zed', 'Amy']);
});

test('standings merges player names case-insensitively, keeping first-seen display casing', () => {
  const entries = [
    entry({ id: '1', players: [{ name: 'alice', score: 4 }], winners: ['alice'] }),
    entry({ id: '2', players: [{ name: 'Alice', score: 4 }], winners: ['Alice'] }),
  ];
  const rows = standings(entries);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].name, 'alice');
  assert.equal(rows[0].wins, 2);
  assert.equal(rows[0].played, 2);
});

test('standings on an empty list returns an empty array', () => {
  assert.deepEqual(standings([]), []);
});

test('gameSummary counts entries and tracks the most recent finish per game', () => {
  const entries = [
    entry({ id: '1', game: 'a', gameName: 'A Game', at: 100 }),
    entry({ id: '2', game: 'a', gameName: 'A Game', at: 300 }),
    entry({ id: '3', game: 'b', gameName: 'B Game', at: 200 }),
  ];
  const rows = gameSummary(entries);
  assert.deepEqual(rows.map((r) => ({ game: r.game, count: r.count, lastAt: r.lastAt })), [
    { game: 'a', count: 2, lastAt: 300 },
    { game: 'b', count: 1, lastAt: 200 },
  ]);
});
