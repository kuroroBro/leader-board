// Registry of games wired to the Leader Board. Each origin must serve
// leaderboard-bridge.html (see the setup-leaderboard skill). Adding a game
// here is the last step of wiring it -- game-side work happens first.
export const GAMES = [
  { id: 'partyof-two', name: 'Party of Two', origin: 'https://partyof-two.gondoit.work' },
  { id: 'game-house', name: 'Game House', origin: 'https://game-house.gondoit.work' },
  { id: 'trivia-time', name: 'Trivia Time', origin: 'https://trivia-time.gondoit.work' },
  { id: 'one-percent', name: 'The One Percent Club', origin: 'https://one-percent.gondoit.work' },
];
