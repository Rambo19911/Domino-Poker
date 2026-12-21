import {
  applyClassicCommand,
  CLASSIC_CONFIG,
  classicBotView,
  classicPlayerSnapshot,
  legalPlays,
  startClassicMatch,
  type BotLevel,
  type ClassicBotView,
  type ClassicCommand,
  type ClassicEvent,
  type ClassicState,
  type End,
  type PlayingPhase,
  type Play,
  type RoundResult,
  type Seat,
  type Tile
} from "@domino-poker/core/classic";
import { tileEquals } from "@domino-poker/core";

/**
 * A Classic Domino match against three bots in the browser (slice 4): no server,
 * no rewards. A pure step function over the engine (`C/classic`): the screen
 * sends what the player did and what time did, and draws what this returns.
 *
 * The engine passes for a seat that cannot play by itself (R7), so one command
 * can carry several passes and even the round's end. The match does not jump
 * there: it shows each pass in turn (`beat: pass`), then the round's result,
 * and at the target the last round before the places.
 */

/** The player sits at seat 0, at the bottom; the bots are seats 1–3, clockwise. */
export const HUMAN: Seat = 0;

/** What the player chose before the match. */
export interface SpSettings {
  readonly level: BotLevel;
  readonly target: number;
  readonly seed: string;
}

/** One finished round, for the side panel's list. */
export type RoundRecord =
  | { readonly round: number; readonly kind: "out" | "blocked"; readonly winner: Seat; readonly gain: number }
  | { readonly round: number; readonly kind: "blockedTie" };

/** What the table is showing now, and so what comes next. */
export type Beat =
  /** Someone is to play: the player (who may have `picked` a tile that fits both ends) or a bot. */
  | { readonly kind: "turn"; readonly picked: Tile | null }
  /** "Pass" over `seats[0]`; the others passed after it, in order. */
  | { readonly kind: "pass"; readonly seats: readonly [Seat, ...Seat[]] }
  /** The round's result, every hand open, until the next round. */
  | { readonly kind: "roundEnd" }
  /** The last round's result (`places: false`), then the places. */
  | { readonly kind: "matchEnd"; readonly places: boolean };

export interface SpMatch {
  readonly settings: SpSettings;
  readonly game: ClassicState;
  /**
   * The end each tile of this round went to, in the order they were played (the first
   * tile's is "left"). So the round's first tile is at index (lefts − 1) of the line,
   * and the last one played is at its left or its right end.
   */
  readonly roundPlays: readonly End[];
  readonly history: readonly RoundRecord[];
  readonly beat: Beat;
}

export type SpAction =
  /** The player tapped a tile of their hand. */
  | { readonly type: "tap"; readonly tile: Tile }
  /** The player chose an end for the picked tile. */
  | { readonly type: "end"; readonly end: End }
  /** A bot's move for the turn `turnId`, worked out away from the step. */
  | { readonly type: "bot"; readonly turnId: number; readonly play: Play }
  /** The pause on the current "Pass" is over. */
  | { readonly type: "passShown" }
  /** The round's result has been seen: on to the next round, or to the places. */
  | { readonly type: "next" };

export function startSpMatch(settings: SpSettings): SpMatch {
  const started = startClassicMatch({ seed: settings.seed, target: settings.target });
  if (!started.ok) {
    throw new Error(`A Classic match needs a seed and a target from 50 to 300 in steps of 50, not ${settings.target}.`);
  }
  return absorb({ settings, game: started.state, roundPlays: [], history: [], beat: { kind: "turn", picked: null } }, started.state, started.events);
}

export function spStep(match: SpMatch, action: SpAction): SpMatch {
  switch (action.type) {
    case "tap":
      return tap(match, action.tile);
    case "end":
      return chooseEnd(match, action.end);
    case "bot":
      return botMove(match, action.turnId, action.play);
    case "passShown":
      return passShown(match);
    case "next":
      return next(match);
  }
}

/** A bot to move, what it sees, and the seed of its dice for this turn; `null` when no bot is to move. */
export interface BotRequest {
  readonly seat: Seat;
  readonly level: BotLevel;
  readonly turnId: number;
  readonly view: ClassicBotView;
  readonly seed: string;
}

export function botTurn(match: SpMatch): BotRequest | null {
  const { game } = match;
  if (match.beat.kind !== "turn" || game.phase.kind !== "playing" || game.phase.turn === HUMAN) {
    return null;
  }
  const view = classicBotView(classicPlayerSnapshot(game, game.phase.turn));
  // The engine never hands the turn to a seat with nothing to play (it passes for it).
  return {
    seat: game.phase.turn,
    level: match.settings.level,
    turnId: game.turnId,
    view: view!,
    seed: `${game.seed}:bot:${game.turnId}`
  };
}

/**
 * What the table waits for before it goes on by itself: each "Pass" is shown for
 * `passPauseMs`, a round's result (the last one too, before the places) for
 * `roundPauseMs`. Nothing while someone is to play or once the places are shown.
 */
export function pauseOf(match: SpMatch): { readonly ms: number; readonly action: SpAction } | null {
  const { beat } = match;
  if (beat.kind === "pass") return { ms: CLASSIC_CONFIG.passPauseMs, action: { type: "passShown" } };
  if (beat.kind === "roundEnd" || (beat.kind === "matchEnd" && !beat.places)) {
    return { ms: CLASSIC_CONFIG.roundPauseMs, action: { type: "next" } };
  }
  return null;
}

/**
 * The round, when the player is to move: the turn is the player's and it is shown as
 * such (not while the seats before are still shown passing). Otherwise `null`.
 */
export function playersTurn(match: SpMatch): PlayingPhase | null {
  const { game, beat } = match;
  return beat.kind === "turn" && game.phase.kind === "playing" && game.phase.turn === HUMAN ? game.phase : null;
}

/** The player's plays of this tile now: none, one, or one at each end. */
function playsOf(match: SpMatch, tile: Tile): readonly Play[] {
  const phase = playersTurn(match);
  if (phase === null) return [];
  return legalPlays(phase.hands[HUMAN], phase.line).filter((p) => tileEquals(p.tile, tile));
}

function tap(match: SpMatch, tile: Tile): SpMatch {
  const plays = playsOf(match, tile);
  const [only, other] = plays;
  if (only === undefined) {
    return match;
  }
  if (other === undefined) {
    return command(match, { type: "PLAY", seat: HUMAN, turnId: match.game.turnId, ...only });
  }
  const picked = match.beat.kind === "turn" ? match.beat.picked : null;
  const again = picked !== null && tileEquals(picked, tile);
  return { ...match, beat: { kind: "turn", picked: again ? null : tile } };
}

function chooseEnd(match: SpMatch, end: End): SpMatch {
  const picked = match.beat.kind === "turn" ? match.beat.picked : null;
  if (picked === null) {
    return match;
  }
  return command(match, { type: "PLAY", seat: HUMAN, turnId: match.game.turnId, tile: picked, end });
}

function botMove(match: SpMatch, turnId: number, play: Play): SpMatch {
  const request = botTurn(match);
  if (request === null || request.turnId !== turnId) {
    return match;
  }
  const played = applyClassicCommand(match.game, { type: "PLAY", seat: request.seat, turnId, ...play });
  if (played.errors.length === 0) {
    return absorb(match, played.state, played.events);
  }
  // The engine is the judge: a move it refuses is played by the clock's bot instead (R13).
  return command(match, { type: "TIMEOUT", seat: request.seat, turnId });
}

function passShown(match: SpMatch): SpMatch {
  if (match.beat.kind !== "pass") {
    return match;
  }
  const [, ...rest] = match.beat.seats;
  const [seat, ...more] = rest;
  return { ...match, beat: seat === undefined ? phaseBeat(match.game) : { kind: "pass", seats: [seat, ...more] } };
}

function next(match: SpMatch): SpMatch {
  const { beat } = match;
  if (beat.kind === "roundEnd") {
    return command({ ...match, roundPlays: [] }, { type: "NEXT_ROUND" });
  }
  if (beat.kind === "matchEnd" && !beat.places) {
    return { ...match, beat: { kind: "matchEnd", places: true } };
  }
  return match;
}

/** A command the step has already checked: the engine takes it. */
function command(match: SpMatch, input: ClassicCommand): SpMatch {
  const result = applyClassicCommand(match.game, input);
  return absorb(match, result.state, result.events);
}

/** The match after the engine's events: this round's plays, finished rounds, and what to show first. */
function absorb(match: SpMatch, game: ClassicState, events: readonly ClassicEvent[]): SpMatch {
  let { roundPlays, history } = match;
  const passes: Seat[] = [];
  for (const event of events) {
    if (event.type === "PLAYED") roundPlays = [...roundPlays, event.end];
    if (event.type === "PASSED") passes.push(event.seat);
    if (event.type === "ROUND_ENDED") history = [...history, record(event.round, event.result)];
  }
  const [seat, ...more] = passes;
  const beat: Beat = seat === undefined ? phaseBeat(game) : { kind: "pass", seats: [seat, ...more] };
  return { ...match, game, roundPlays, history, beat };
}

function record(round: number, result: RoundResult): RoundRecord {
  return result.kind === "blockedTie"
    ? { round, kind: "blockedTie" }
    : { round, kind: result.kind, winner: result.winner, gain: result.gain };
}

/** What the engine's phase shows once no pass is left to show. */
function phaseBeat(game: ClassicState): Beat {
  if (game.phase.kind === "playing") return { kind: "turn", picked: null };
  return game.phase.kind === "roundOver" ? { kind: "roundEnd" } : { kind: "matchEnd", places: false };
}
