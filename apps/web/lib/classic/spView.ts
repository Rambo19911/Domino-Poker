import { lineEnds, type ClassicPhase, type ClassicState, type fives, type Hands, type Line, type MatchState, type Seat, type Tile } from "@domino-poker/core/classic";

import { chargedTile } from "@domino-poker/core";

import { fivesVerdictOf, type FivesScene, type FivesVerdict, type FivesView } from "../fives/scene";
import { PLAIN_BOTS, type BotLooks } from "../seatLooks";
import { lastPlayedAt, placesOf, roundRecords, verdictOf, type Four, type Person, type Place, type SeatLook, type SeatsView, type TableScene, type TableView, type Verdict } from "./scene";
import { HUMAN, playersTurn, type SpMatch } from "./spMatch";
import { playableOf } from "./tap";

/**
 * What the table shows of a single-player match, derived and nothing else: the
 * screen draws this, the step function (`spMatch`) decides it.
 */

export function tableView(match: SpMatch): TableView {
  const { line, hands, turn } = onTable(match.game.phase);
  const seats = seatsView(match, hands, turn);
  const shownAsPlayed = !seats.open;
  const newest = lastPlayedAt(match.lastEnd, line.tiles.length);
  return {
    line: line.tiles,
    first: line.first,
    last: shownAsPlayed ? newest : null,
    newest,
    ...seats,
    ends: shownAsPlayed ? lineEnds(line) : null
  };
}

/** What the table shows round the tiles of either game: a round's last passes are still a part of it. */
function seatsView({ game, beat }: SpMatch<MatchState>, hands: Hands, turn: Seat | null): SeatsView {
  const passing = beat.kind === "pass" ? beat.seats[0] : null;
  return { hands, open: game.phase.kind !== "playing" && passing === null, turn: passing ?? turn, passing };
}

function fivesView(match: SpMatch<fives.FivesState>): FivesView {
  const { phase } = match.game;
  const { laid, hands } = phase.kind === "playing" ? phase : phase.result;
  return { laid, ...seatsView(match, hands, phase.kind === "playing" ? phase.turn : null) };
}

/** The line and the hands on the table, and whose turn it is: nobody's once the round is over. */
function onTable(phase: ClassicPhase): { readonly line: Line; readonly hands: Hands; readonly turn: Seat | null } {
  return phase.kind === "playing"
    ? { line: phase.line, hands: phase.hands, turn: phase.turn }
    : { line: phase.result.line, hands: phase.result.hands, turn: null };
}

/** The player's tiles that can be played now: none unless it is the player's turn. */
export function playableTiles(match: SpMatch<MatchState>): readonly Tile[] {
  const phase = playersTurn(match);
  return phase === null ? [] : playableOf(phase, HUMAN);
}

export function verdict(match: SpMatch): Verdict | null {
  const { game, beat } = match;
  if (game.phase.kind === "playing" || beat.kind === "pass") {
    return null;
  }
  return verdictOf(game.phase.result);
}

function fivesVerdict({ game, beat }: SpMatch<fives.FivesState>): FivesVerdict | null {
  return game.phase.kind === "playing" || beat.kind === "pass" ? null : fivesVerdictOf(game.phase.result);
}

/** The places once the match is over and they are shown; otherwise `null`. */
export function places(match: SpMatch<MatchState>): readonly Place[] | null {
  const { game, beat } = match;
  if (beat.kind !== "matchEnd" || !beat.places || game.phase.kind !== "matchOver") {
    return null;
  }
  return placesOf(game.phase.standings, game.totals);
}

/** The single-player seats: the player at the bottom, the bots AI 1–3 as Domino Poker names them. */
export function spSeats(me: Person, bots: BotLooks): Four<SeatLook> {
  const bot = (seat: 1 | 2 | 3): SeatLook => ({ person: { name: `AI ${seat}`, avatarUrl: null, title: null, loadout: bots[seat - 1] }, auto: false, isBot: true });
  return [{ person: me, auto: false, isBot: false }, bot(1), bot(2), bot(3)];
}

/** The whole table of a single-player match, for the table's components. */
export function spScene(match: SpMatch, me: Person, bots?: BotLooks): TableScene;
export function spScene(match: SpMatch<fives.FivesState>, me: Person, bots?: BotLooks): FivesScene;
export function spScene(match: SpMatch<MatchState>, me: Person, bots?: BotLooks): TableScene | FivesScene;
export function spScene(match: SpMatch<MatchState>, me: Person, bots: BotLooks = PLAIN_BOTS): TableScene | FivesScene {
  const { game } = match;
  return game.rules === "fives" ? fivesScene({ ...match, game }, me, bots) : classicScene({ ...match, game }, me, bots);
}

function classicScene(match: SpMatch<ClassicState>, me: Person, bots: BotLooks): TableScene {
  return { ...seatedScene(match, me, bots), view: tableView(match), verdict: verdict(match), history: roundRecords(match.game.gains, (seat) => seat) };
}

function fivesScene(match: SpMatch<fives.FivesState>, me: Person, bots: BotLooks): FivesScene {
  return { ...seatedScene(match, me, bots), view: fivesView(match), verdict: fivesVerdict(match), history: match.game.gains };
}

/** What the table shows of either game alike. */
function seatedScene(match: SpMatch<MatchState>, me: Person, bots: BotLooks): Omit<TableScene, "view" | "verdict" | "history"> {
  const { game, beat } = match;
  return {
    seats: spSeats(me, bots),
    self: true,
    round: game.round,
    target: game.target,
    totals: game.totals,
    hand: {
      playable: playableTiles(match),
      myTurn: playersTurn(match) !== null,
      picked: beat.kind === "turn" ? beat.picked : null
    },
    lastRound: beat.kind === "matchEnd",
    onward: { kind: "button" },
    clock: null,
    lightning: { revealed: match.revealed, charged: game.lightning && chargedTile(game.lightning, HUMAN) }
  };
}
