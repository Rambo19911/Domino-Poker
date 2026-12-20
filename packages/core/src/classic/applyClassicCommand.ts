import { tileEquals } from "../dominoTile";
import { shuffleMultiplayerDominoSet } from "../multiplayer/determinism";
import { CLASSIC_CONFIG } from "./config";
import { isTile, parseClassicCommand, parseClassicSetup } from "./parse";
import { legalPlays, placeTile } from "./rules";
import type {
  ClassicError,
  ClassicErrorCode,
  ClassicEvent,
  ClassicResult,
  ClassicStartResult,
  ClassicState,
  Hand,
  Hands,
  Play,
  PlaySource,
  PlayingPhase,
  Seat
} from "./types";

/**
 * Classic Domino kodols: `(state, command) → { state, events, errors }`. Tīrs un
 * deterministisks no sēklas; to pašu darbina serveris (istabas) un pārlūks (SP).
 * Izlaišanu (R7) un pirmā raunda 6-6 (R3) izdara pats kodols, tāpēc `PASS` komandas nav.
 */

const SEATS: readonly Seat[] = [0, 1, 2, 3];
/** Nākamā vieta pulksteņrādītāja virzienā (R5). */
const NEXT_SEAT = [1, 2, 3, 0] as const;
/** Nākamais `passesInRow`; `null` = ceturtā izlaišana pēc kārtas, raunds aizsprostots (R8b). */
const NEXT_PASSES = [1, 2, 3, null] as const;

/** Stāvoklis kopā ar notikumiem, kas līdz tam noveda. */
interface Step {
  readonly state: ClassicState;
  readonly events: readonly ClassicEvent[];
}

/** Spēles daļa, kas pāriet no raunda uz raundu. */
type Scores = Pick<ClassicState, "seed" | "target" | "totals" | "turnId" | "gains">;

export function startClassicMatch(setup: unknown): ClassicStartResult {
  const parsed = parseClassicSetup(setup);
  if (parsed === undefined) {
    return {
      ok: false,
      errors: [error("invalid_setup", "A match needs a non-empty seed and a target from 50 to 300 in steps of 50.")]
    };
  }
  const scores: Scores = { ...parsed, totals: [0, 0, 0, 0], turnId: 0, gains: [] };
  const opening = beginRound(scores, 1, holderOfOpening);
  const { state, events } = playOpening(opening);
  return { ok: true, state, events };
}

export function applyClassicCommand(state: ClassicState, input: unknown): ClassicResult {
  const command = parseClassicCommand(input);
  if (command === undefined) {
    return reject(state, "invalid_command", "The command is not a valid PLAY, TIMEOUT or NEXT_ROUND.");
  }
  if (command.type !== "PLAY" && command.type !== "TIMEOUT") {
    return reject(state, "wrong_phase", "Not implemented yet.");
  }
  if (state.phase.kind !== "playing") {
    return reject(state, "wrong_phase", "Nobody can play now: the round is over.");
  }
  if (command.seat !== state.phase.turn) {
    return reject(state, "not_your_turn", `It is seat ${state.phase.turn}'s turn.`);
  }
  return reject(state, "wrong_phase", "Not implemented yet.");
}

/** Jauna izdale no `seed:round` (R1, R2): katram 7 kauliņi pēc kārtas. */
function dealHands(seed: string, round: number): Hands {
  const deck = shuffleMultiplayerDominoSet(`${seed}:${round}`).filter(isTile);
  const size = CLASSIC_CONFIG.handSize;
  const hand = (seat: Seat): Hand => deck.slice(seat * size, (seat + 1) * size);
  return [hand(0), hand(1), hand(2), hand(3)];
}

function holderOfOpening(hands: Hands): Seat {
  return SEATS.reduce<Seat>(
    (found, seat) => (hands[seat].some((t) => tileEquals(t, CLASSIC_CONFIG.openingTile)) ? seat : found),
    0
  );
}

/** Raunda sākums: stāvoklis, tā `playing` fāze un notikums `ROUND_STARTED`. */
interface RoundStart extends Step {
  readonly phase: PlayingPhase;
}

function beginRound(scores: Scores, round: number, chooseLead: (hands: Hands) => Seat): RoundStart {
  const hands = dealHands(scores.seed, round);
  const lead = chooseLead(hands);
  const phase: PlayingPhase = { kind: "playing", hands, line: { tiles: [] }, turn: lead, passesInRow: 0, lead };
  return {
    state: { ...scores, round, turnId: scores.turnId + 1, phase },
    phase,
    events: [{ type: "ROUND_STARTED", round, lead }]
  };
}

/** R3: pirmajā raundā kodols pats noliek 6-6 sācēja vārdā. */
function playOpening(start: RoundStart): Step {
  const play: Play = { tile: { ...CLASSIC_CONFIG.openingTile }, end: "left" };
  return commitPlay(start.state, start.phase, play, "opening", start.events);
}

function commitPlay(
  state: ClassicState,
  phase: PlayingPhase,
  play: Play,
  source: PlaySource,
  earlier: readonly ClassicEvent[]
): Step {
  const seat = phase.turn;
  const hand = phase.hands[seat].filter((t) => !tileEquals(t, play.tile));
  const hands: [Hand, Hand, Hand, Hand] = [...phase.hands];
  hands[seat] = hand;
  const events: readonly ClassicEvent[] = [
    ...earlier,
    { type: "PLAYED", seat, tile: play.tile, end: play.end, source }
  ];
  const next: PlayingPhase = { ...phase, hands, line: placeTile(phase.line, play), passesInRow: 0 };
  if (hand.length === 0) {
    throw new Error("round end: unit 3");
  }
  return advance(state, next, events);
}

/** Kārta pāriet nākamajam (R5); ja viņam nav ko likt, kodols izlaiž viņa vietā (R7). */
function advance(state: ClassicState, phase: PlayingPhase, events: readonly ClassicEvent[]): Step {
  const turn = NEXT_SEAT[phase.turn];
  const next: PlayingPhase = { ...phase, turn };
  const moved: ClassicState = { ...state, turnId: state.turnId + 1, phase: next };
  return legalPlays(next.hands[turn], next.line).length > 0 ? { state: moved, events } : pass(moved, next, events);
}

function pass(state: ClassicState, phase: PlayingPhase, earlier: readonly ClassicEvent[]): Step {
  const passes = NEXT_PASSES[phase.passesInRow];
  const events: readonly ClassicEvent[] = [...earlier, { type: "PASSED", seat: phase.turn }];
  if (passes === null) {
    throw new Error("blocked: unit 4");
  }
  return advance(state, { ...phase, passesInRow: passes }, events);
}

function error(code: ClassicErrorCode, message: string): ClassicError {
  return { code, message };
}

function reject(state: ClassicState, code: ClassicErrorCode, message: string): ClassicResult {
  return { state, events: [], errors: [error(code, message)] };
}
