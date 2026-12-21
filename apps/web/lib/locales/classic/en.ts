/**
 * Classic Domino texts, English. This file defines the keys: every other language
 * must have the same keys, with the same placeholders.
 *
 * The game's name, "Classic Domino", is the same in every language and is not
 * here. The bots are "AI 1"–"AI 3" in every language, as in Domino Poker.
 *
 * - `{name}` and the like are filled by the code. A number is written in the
 *   app's language.
 * - `{names}` is a list already joined in the app's language ("AI 1 and AI 3").
 * - `{sum}` is the hands' pips already written as an addition ("12 + 9 + 13").
 */
export const en = {
  subtitle: "Four players, each for themselves. Practice against bots: no coins, no statistics.",
  difficulty: "Difficulty",
  easy: "Easy",
  normal: "Normal",
  hard: "Hard",
  target: "Points",
  targetHint: "The first to {target} points wins.",
  play: "Play",
  backToLobby: "Back to lobby",
  tableLabel: "Classic Domino table",
  yourTurn: "Your turn",
  chooseEnd: "Choose an end",
  pass: "Pass",
  playTile: "Play {tile}",
  placeLeft: "Place at the left end",
  placeRight: "Place at the right end",
  round: "Round {round}",
  firstTo: "first to {target}",
  scoreLabel: "Points so far",
  openEnds: "Open ends",
  playEnds: "Play a {left} or a {right}",
  bothEnds: "Both ends are {end}",
  anyTile: "Any tile starts the line",
  roundsSoFar: "Rounds so far",
  youWentOut: "You went out",
  wentOut: "{name} went out",
  youLowest: "Blocked: your hand was lowest",
  lowest: "Blocked: {name}'s hand was lowest",
  noWinner: "Blocked: no winner",
  blocked: "Blocked",
  blockedReason: "Nobody can play. Lowest hand wins: {name} with {pips}.",
  blockedReasonYou: "Nobody can play. Lowest hand wins: you, with {pips}.",
  tieReason: "Nobody can play. Lowest hand is shared: {names} with {pips}. No points this round.",
  addition: "{sum} = {gain}",
  handPips: "{pips} in hand",
  wonRound: "{name} won the round",
  youWonRound: "You won the round",
  secondsLeft: "Seconds left: {seconds}",
  nextRoundIn: "Next round in {seconds}",
  nextRound: "Next round",
  seeResult: "See the result",
  youWin: "You win!",
  wins: "{name} wins",
  gameOver: "Game over",
  playAgain: "Play again"
} as const;
