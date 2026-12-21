import { legalPlays, lineEnds, type ClassicPhase, type End, type Hands, type Line, type Seat, type Tile } from "@domino-poker/core/classic";

import { tileEquals } from "@domino-poker/core";

import { placesOf, verdictOf, type Four, type Person, type Place, type SeatLook, type TableScene, type TableView, type Verdict } from "./scene";
import { HUMAN, playersTurn, type SpMatch } from "./spMatch";

/**
 * What the table shows of a single-player match, derived and nothing else: the
 * screen draws this, the step function (`spMatch`) decides it.
 */

export function tableView(match: SpMatch): TableView {
  const { game, beat, roundPlays } = match;
  const passing = beat.kind === "pass" ? beat.seats[0] : null;
  const { line, hands, turn } = onTable(game.phase);
  const shownAsPlayed = game.phase.kind === "playing" || passing !== null;
  return {
    line: line.tiles,
    first: Math.max(0, roundPlays.filter((end) => end === "left").length - 1),
    last: shownAsPlayed ? lastIndex(roundPlays, line.tiles.length) : null,
    hands,
    open: !shownAsPlayed,
    turn: passing ?? turn,
    passing,
    ends: shownAsPlayed ? lineEnds(line) : null
  };
}

/** The line and the hands on the table, and whose turn it is: nobody's once the round is over. */
function onTable(phase: ClassicPhase): { readonly line: Line; readonly hands: Hands; readonly turn: Seat | null } {
  return phase.kind === "playing"
    ? { line: phase.line, hands: phase.hands, turn: phase.turn }
    : { line: phase.result.line, hands: phase.result.hands, turn: null };
}

/** Where the round's last tile lies: at the line's left end or at its right end. */
function lastIndex(roundPlays: readonly End[], count: number): number | null {
  const end = roundPlays[roundPlays.length - 1];
  if (end === undefined) return null;
  return end === "left" ? 0 : count - 1;
}

/** The player's tiles that can be played now: none unless it is the player's turn. */
export function playableTiles(match: SpMatch): readonly Tile[] {
  const phase = playersTurn(match);
  if (phase === null) return [];
  const plays = legalPlays(phase.hands[HUMAN], phase.line);
  return phase.hands[HUMAN].filter((tile) => plays.some((play) => tileEquals(play.tile, tile)));
}

export function verdict(match: SpMatch): Verdict | null {
  const { game, beat } = match;
  if (game.phase.kind === "playing" || beat.kind === "pass") {
    return null;
  }
  return verdictOf(game.phase.result);
}

/** The places once the match is over and they are shown; otherwise `null`. */
export function places(match: SpMatch): readonly Place[] | null {
  const { game, beat } = match;
  if (beat.kind !== "matchEnd" || !beat.places || game.phase.kind !== "matchOver") {
    return null;
  }
  return placesOf(game.phase.standings, game.totals);
}

/** The single-player seats: the player at the bottom, the bots AI 1–3 as Domino Poker names them. */
export function spSeats(me: Person): Four<SeatLook> {
  const bot = (seat: Seat): SeatLook => ({ person: { name: `AI ${seat}`, avatarUrl: null, title: null }, auto: false });
  return [{ person: me, auto: false }, bot(1), bot(2), bot(3)];
}

/** The whole table of a single-player match, for the table's components. */
export function spScene(match: SpMatch, me: Person): TableScene {
  const { game, beat } = match;
  const view = tableView(match);
  return {
    view,
    seats: spSeats(me),
    self: true,
    round: game.round,
    target: game.target,
    totals: game.totals,
    verdict: verdict(match),
    history: match.history,
    hand: {
      playable: playableTiles(match),
      myTurn: beat.kind === "turn" && view.turn === HUMAN && game.phase.kind === "playing",
      picked: beat.kind === "turn" ? beat.picked : null
    },
    lastRound: beat.kind === "matchEnd",
    onward: { kind: "button" },
    clock: null
  };
}
