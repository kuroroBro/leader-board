// Registry of games wired to the Leader Board, used for the game filter
// chips and display names. No origin needed anymore -- every wired game
// writes to the same shared Firestore collection (js/firebase-config.js),
// so the board just reads it directly instead of pulling per-origin.
export const GAMES = [
  { id: 'partyof-two', name: 'Party of Two' },
  { id: 'game-house', name: 'Game House' },
  { id: 'trivia-time', name: 'Trivia Time' },
  { id: 'one-percent', name: 'The One Percent Club' },
];
